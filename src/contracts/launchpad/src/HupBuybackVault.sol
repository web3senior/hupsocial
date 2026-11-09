// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {IPositionManager} from "v4-periphery/src/interfaces/IPositionManager.sol";
import {PositionInfo} from "v4-periphery/src/libraries/PositionInfoLibrary.sol";

import "./IHupBuybackVault.sol";
import "./IHupLaunchpad.sol";

/// @dev What the vault reads from the HupLaunchpad factory, which is every launch pool's hook.
interface IHupLaunchpadLookup {
  function getLaunch(address _token) external view returns (IHupLaunchpad.Launch memory);
  function positionManager() external view returns (address);
  function protocolShareBps() external view returns (uint16);
}

/**
 * @title Hup Buyback Vault
 * @author Hup Labs
 * @notice Turns what it receives into buying pressure for one coin: the pool's other currency waits
 *         here until anyone runs `execute`, which buys the coin on its Uniswap v4 pool and burns it;
 *         coins it receives directly burn too. A Hup launchpad coin's creator points their fee share
 *         here, and the coin's trading fees buy it back.
 * @dev Uses IHupBuybackVault for its events and errors. Made by HupBuybackVaultFactory, one per pool, coin
 *      and impact limit, all fixed at creation. "Burned" means sent to the dead address, the only
 *      burn a plain ERC20 offers everyone. A run is permissionless, runs once every RUN_INTERVAL,
 *      never moves the price by more than maxImpactBps past the
 *      spot or the curve's edge, whichever is further along, and never
 *      spends more than the coin's locked launch curve alone absorbs inside that move. The second cap
 *      is what makes a run safe to leave open: a price limit alone bounds the move, not the spend, so
 *      a bot could push the price up, add its own liquidity just under it and sell the vault's whole
 *      balance into that at the inflated price. Measured against the locked curve, whose liquidity
 *      nobody can change, extra liquidity cannot make a run spend more.
 *
 *      What a pushed price costs and pays: pushing the price up and selling back costs the pool fee
 *      on the push, and one run made at the pushed price hands the pusher half of maxImpactBps on
 *      the same amount. The factory keeps maxImpactBps at or under the pool fee times the
 *      protocol's fee share, so one run never pays for a push, not even for the creator, to whom
 *      everything but the protocol's share of those fees comes back. A push only pays when held
 *      across many runs (ten or more at Hup's settings, a fifth of the fee), and runs are
 *      RUN_INTERVAL apart, so the pusher's whole stake sits at an inflated price for that long,
 *      where any holder can sell into it (2026-11-10 audit: one run a block let a push held for
 *      three blocks pay). Whatever a run cannot spend waits for
 *      the next. While the price still sits short of the curve (the launch leaves up to one tick
 *      spacing of empty range before it, and a sell can return there), both limits are measured
 *      from the curve's edge instead: the run crosses the empty range, which holds none of the
 *      curve, and moves at most maxImpactBps into the curve, so it never stalls short of it. Only
 *      Hup launch pools qualify: the pool's hook must be the HupLaunchpad factory that
 *      recorded the coin. No admin, no fee, no pause.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔥
 */
contract HupBuybackVault is IHupBuybackVault, IUnlockCallback, ReentrancyGuard {
  using SafeERC20 for IERC20;
  using CurrencyLibrary for Currency;
  using StateLibrary for IPoolManager;

  // --- Storage ---

  uint256 private constant BPS = 10_000;
  address private constant DEAD = 0x000000000000000000000000000000000000dEaD;

  IPoolManager public immutable poolManager;

  /// @notice The coin bought back, and the pool it is bought on.
  address public immutable coin;
  Currency internal immutable _currency0;
  Currency internal immutable _currency1;
  uint24 internal immutable _fee;
  int24 internal immutable _tickSpacing;
  address internal immutable _hooks;

  /// @notice The most one run may move the coin's price, in bps.
  uint16 public immutable maxImpactBps;

  /// @notice Coins burned so far, bought or received.
  uint256 public burned;

  /// @notice The least time between two runs: a pushed price has to be held this long for every
  ///         further run it is meant to catch.
  uint256 public constant RUN_INTERVAL = 2 minutes;

  /// @notice When the last run happened.
  uint256 public lastRunTime;

  // --- Events ---
  // Declared in IHupBuybackVault, with the errors.

  // --- Modifiers ---
  // None beyond ReentrancyGuard's nonReentrant: there is no admin to guard.

  constructor(address _poolManager, PoolKey memory _key, address _coin, uint16 _maxImpactBps) {
    poolManager = IPoolManager(_poolManager);
    coin = _coin;
    _currency0 = _key.currency0;
    _currency1 = _key.currency1;
    _fee = _key.fee;
    _tickSpacing = _key.tickSpacing;
    _hooks = address(_key.hooks);
    maxImpactBps = _maxImpactBps;
  }

  /// @notice The pool's native currency arrives as plain transfers.
  receive() external payable {}

  // --- Logic ---

  /// @notice The coin's pool.
  function poolKey() public view returns (PoolKey memory) {
    return PoolKey({currency0: _currency0, currency1: _currency1, fee: _fee, tickSpacing: _tickSpacing, hooks: IHooks(_hooks)});
  }

  /// @notice The pool's other currency: what the vault buys with.
  function quote() public view returns (Currency) {
    return Currency.unwrap(_currency0) == coin ? _currency1 : _currency0;
  }

  /// @notice What waits to be spent, and coins waiting to burn.
  function pending() external view returns (uint256 toSpend, uint256 toBurn) {
    toSpend = quote().balanceOfSelf();
    toBurn = IERC20(coin).balanceOf(address(this));
  }

  /**
   * @notice Burns any coins the vault holds, then buys the coin with what it holds of the other
   *         currency, up to the impact limit, and burns that too. Anyone may call.
   * @return spent Other currency spent; the rest waits for the next run.
   * @return bought Coins bought and burned.
   */
  function execute() external nonReentrant returns (uint256 spent, uint256 bought) {
    if (block.timestamp < lastRunTime + RUN_INTERVAL) revert AlreadyRan();
    lastRunTime = block.timestamp;

    uint256 held = IERC20(coin).balanceOf(address(this));
    if (held > 0) {
      IERC20(coin).safeTransfer(DEAD, held);
      burned += held;
      emit Burned(held);
    }

    uint256 amount = quote().balanceOfSelf();
    if (amount == 0) {
      if (held == 0) revert NothingToDo();
      return (0, 0);
    }

    // Buying the coin spends the other currency: zeroForOne when that is currency0, which pushes
    // the price (currency1 per currency0) down; otherwise up. A price move of x is a sqrt move of
    // sqrt(1 ± x).
    PoolKey memory key = poolKey();
    bool zeroForOne = Currency.unwrap(_currency1) == coin;
    (uint160 sqrtPrice,,,) = poolManager.getSlot0(key.toId());
    (uint160 start, uint128 liquidity) = _curveFrom(key, sqrtPrice, zeroForOne);
    uint256 factor = Math.sqrt(((zeroForOne ? BPS - maxImpactBps : BPS + maxImpactBps) * 1e36) / BPS);
    // Clamped inside Uniswap's bounds: near the edge of the price range the raw limit would leave
    // them (or overflow uint160), and every run would revert until the price moved back
    uint256 limit = Math.mulDiv(start, factor, 1e18);
    if (limit <= TickMath.MIN_SQRT_PRICE) limit = TickMath.MIN_SQRT_PRICE + 1;
    if (limit >= TickMath.MAX_SQRT_PRICE) limit = TickMath.MAX_SQRT_PRICE - 1;

    // The most one run may spend: what the locked curve alone takes to move the price from `start`
    // to the limit. Liquidity anyone else adds never raises it.
    uint256 cap = zeroForOne
      ? SqrtPriceMath.getAmount0Delta(uint160(limit), start, liquidity, false)
      : SqrtPriceMath.getAmount1Delta(start, uint160(limit), liquidity, false);
    if (amount > cap) amount = cap;
    if (amount == 0) {
      if (held == 0) revert NothingToDo();
      return (0, 0);
    }

    (spent, bought) = abi.decode(poolManager.unlock(abi.encode(key, zeroForOne, amount, uint160(limit))), (uint256, uint256));
    if (spent == 0 && held == 0) revert NothingToDo();
    burned += bought;

    emit BoughtBack(msg.sender, spent, bought);
  }

  /// @notice Uniswap v4 unlock callback: the other currency in, the coin out straight to the dead address.
  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    if (msg.sender != address(poolManager)) revert Unauthorized();

    (PoolKey memory key, bool zeroForOne, uint256 amountIn, uint160 limit) =
      abi.decode(_data, (PoolKey, bool, uint256, uint160));

    BalanceDelta delta = poolManager.swap(
      key, SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amountIn), sqrtPriceLimitX96: limit}), ""
    );

    (int128 paidDelta, int128 coinDelta) =
      zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
    (Currency paidIn, Currency coinOut) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);

    uint256 spent = paidDelta < 0 ? uint256(uint128(-paidDelta)) : 0;
    if (spent > 0) {
      if (paidIn.isAddressZero()) {
        poolManager.settle{value: spent}();
      } else {
        poolManager.sync(paidIn);
        IERC20(Currency.unwrap(paidIn)).safeTransfer(address(poolManager), spent);
        poolManager.settle();
      }
    }
    uint256 bought = coinDelta > 0 ? uint256(uint128(coinDelta)) : 0;
    if (bought > 0) poolManager.take(coinOut, DEAD, bought);

    return abi.encode(spent, bought);
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /// @dev Where a run's limits are measured from, and the locked curve's liquidity. Read from the
  ///      locker's position, which nobody can add to or remove from. The start is the spot price,
  ///      or the curve's edge while the spot sits short of it: the curve covers [tickLower, max]
  ///      and buys push the price up when the coin is currency0, [-max, tickUpper] and down when
  ///      it is currency1.
  function _curveFrom(PoolKey memory _key, uint160 _sqrtPrice, bool _zeroForOne)
    internal
    view
    returns (uint160 start, uint128 liquidity)
  {
    IHupLaunchpadLookup launchpad = IHupLaunchpadLookup(_hooks);
    IHupLaunchpad.Launch memory launch = launchpad.getLaunch(coin);
    if (launch.poolId != PoolId.unwrap(_key.toId())) revert NotALaunchPool();
    IPositionManager positions = IPositionManager(launchpad.positionManager());
    liquidity = positions.getPositionLiquidity(launch.positionTokenId);
    (, PositionInfo info) = positions.getPoolAndPositionInfo(launch.positionTokenId);

    start = _sqrtPrice;
    if (_zeroForOne) {
      uint160 edge = TickMath.getSqrtPriceAtTick(info.tickUpper());
      if (start > edge) start = edge;
    } else {
      uint160 edge = TickMath.getSqrtPriceAtTick(info.tickLower());
      if (start < edge) start = edge;
    }
  }
}
