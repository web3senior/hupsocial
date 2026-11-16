// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title Hup Stock Router
 * @author Hup Labs
 * @notice Buys and sells tokenized stocks straight from Aerodrome concentrated-liquidity pools,
 *         taking Hup's disclosed fee in the stablecoin, with no aggregator in between.
 * @dev One Aerodrome CL factory per deployment (Base, Robinhood Chain). A path is a list of tokens
 *      and the tick spacing of each hop's pool; every pool is looked up from that factory, never
 *      taken from the caller, so a swap can only ever touch genuine pools.
 *
 *      Wallet compatibility (MetaMask EOAs and LUKSO Universal Profiles alike): the trader is
 *      `msg.sender`, whatever kind of account it is. Nothing reads `tx.origin`, and the output goes
 *      to a recipient the caller names (normally itself). Only ERC20s move, so no native value is
 *      ever sent back.
 *
 *      Fee: taken from the input when the input is a fee token (a stablecoin: a buy), otherwise from
 *      the output (a sell into the stablecoin), so Hup is paid in stablecoin both ways and never in
 *      stock. Capped at 1% in code.
 *
 *      Quotes run the same swaps and revert with the result (the QuoterV2 pattern), so a price
 *      shown to the trader comes from the code that will execute it. Call them with eth_call.
 *
 *      The router holds nothing between transactions: every token it receives in a swap leaves in
 *      the same call. `sweep` exists only for tokens someone sends here by mistake.
 * @custom:version 1.0.0
 * @custom:chain base, robinhood
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 📈
 */
interface ICLFactory {
  function getPool(address tokenA, address tokenB, int24 tickSpacing) external view returns (address pool);
}

interface ICLPool {
  function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
    external
    returns (int256 amount0, int256 amount1);
}

contract HupStockRouter {
  using SafeERC20 for IERC20;

  // --- Storage ---

  /// @notice The Aerodrome CL factory every pool on a path must come from.
  ICLFactory public immutable factory;

  /// @notice The most the fee can ever be: 1%, in basis points.
  uint16 public constant MAX_FEE_BPS = 100;

  /// @notice Longest path accepted: four hops is past any real stock route.
  uint256 public constant MAX_HOPS = 4;

  // Price limits one step inside the pool's bounds: a swap may run as far as liquidity allows
  uint160 internal constant MIN_SQRT_RATIO = 4295128739;
  uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;

  address public owner;
  address public feeRecipient;
  uint16 public feeBps;

  /// @notice Stablecoins the fee is taken in (USDC, USDG...).
  mapping(address => bool) public isFeeToken;

  // The pool a swap is waiting on: its callback is the only one accepted, then cleared
  address private _expectedPool;
  // Set while a quote runs, so the callback reports the amount instead of paying
  bool private _quoting;
  uint256 private _locked = 1;

  // --- Events ---

  event Swapped(
    address indexed trader,
    address indexed tokenIn,
    address indexed tokenOut,
    address recipient,
    uint256 amountIn,
    uint256 amountOut,
    uint256 fee,
    bool feeOnInput
  );
  event FeeUpdated(uint16 feeBps, address feeRecipient);
  event FeeTokenUpdated(address indexed token, bool enabled);
  event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
  event Swept(address indexed token, address indexed to, uint256 amount);

  // --- Errors ---

  error NotOwner();
  error Reentrant();
  error Expired();
  error BadPath();
  error ZeroAmount();
  error ZeroAddress();
  error FeeTooHigh();
  error PoolNotFound(address tokenA, address tokenB, int24 tickSpacing);
  error UnexpectedCallback();
  error InsufficientOutput(uint256 amountOut, uint256 minAmountOut);
  error QuoteFailed();
  error PartialFill(uint256 used, uint256 amountIn);
  error AmountTooLarge();

  // --- Modifiers ---

  modifier onlyOwner() {
    if (msg.sender != owner) revert NotOwner();
    _;
  }

  modifier nonReentrant() {
    if (_locked != 1) revert Reentrant();
    _locked = 2;
    _;
    _locked = 1;
  }

  // --- Logic ---

  /**
   * @param factory_ The chain's Aerodrome CL factory.
   * @param owner_ Who may change the fee and fee tokens.
   * @param feeRecipient_ Where the fee goes.
   * @param feeBps_ The fee, in basis points (at most MAX_FEE_BPS).
   * @param feeTokens The stablecoins the fee is taken in.
   */
  constructor(address factory_, address owner_, address feeRecipient_, uint16 feeBps_, address[] memory feeTokens) {
    if (factory_ == address(0) || owner_ == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
    if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
    factory = ICLFactory(factory_);
    owner = owner_;
    feeRecipient = feeRecipient_;
    feeBps = feeBps_;
    for (uint256 i = 0; i < feeTokens.length; i++) {
      isFeeToken[feeTokens[i]] = true;
      emit FeeTokenUpdated(feeTokens[i], true);
    }
    emit OwnershipTransferred(address(0), owner_);
    emit FeeUpdated(feeBps_, feeRecipient_);
  }

  /**
   * @notice Swaps an exact amount of `tokens[0]` along the path, sending at least `minAmountOut` of
   *         the last token to `recipient`. The caller approves this contract for `amountIn` first.
   * @param tokens The path's tokens, input first.
   * @param tickSpacings Each hop's pool tick spacing (one fewer than tokens).
   * @param amountIn How much of `tokens[0]` to spend, fee included.
   * @param minAmountOut The least of the last token the recipient accepts, after any fee.
   * @param recipient Who receives the output (normally the caller).
   * @param deadline The latest block timestamp the swap may land in.
   * @return amountOut What the recipient received.
   */
  function swapExactIn(
    address[] calldata tokens,
    int24[] calldata tickSpacings,
    uint256 amountIn,
    uint256 minAmountOut,
    address recipient,
    uint256 deadline
  ) external nonReentrant returns (uint256 amountOut) {
    if (block.timestamp > deadline) revert Expired();
    if (recipient == address(0)) revert ZeroAddress();
    _checkPath(tokens, tickSpacings);
    _checkAmount(amountIn);

    address tokenIn = tokens[0];
    address tokenOut = tokens[tokens.length - 1];
    IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);

    bool feeOnInput = isFeeToken[tokenIn];
    uint256 fee;
    uint256 amount = amountIn;
    if (feeOnInput) {
      fee = (amountIn * feeBps) / 10_000;
      amount = amountIn - fee;
      if (fee > 0) IERC20(tokenIn).safeTransfer(feeRecipient, fee);
    }

    for (uint256 i = 0; i < tickSpacings.length; i++) {
      amount = _swapHop(tokens[i], tokens[i + 1], tickSpacings[i], amount);
    }

    if (!feeOnInput) {
      fee = (amount * feeBps) / 10_000;
      amount -= fee;
      if (fee > 0) IERC20(tokenOut).safeTransfer(feeRecipient, fee);
    }

    if (amount < minAmountOut) revert InsufficientOutput(amount, minAmountOut);
    amountOut = amount;
    IERC20(tokenOut).safeTransfer(recipient, amountOut);
    emit Swapped(msg.sender, tokenIn, tokenOut, recipient, amountIn, amountOut, fee, feeOnInput);
  }

  /**
   * @notice What `swapExactIn` would send the recipient right now, and the fee it would take.
   *         Not a view: it runs the swaps and reverts each one. Call it with eth_call.
   */
  function quoteExactIn(address[] calldata tokens, int24[] calldata tickSpacings, uint256 amountIn)
    external
    nonReentrant
    returns (uint256 amountOut, uint256 fee)
  {
    _checkPath(tokens, tickSpacings);
    _checkAmount(amountIn);

    bool feeOnInput = isFeeToken[tokens[0]];
    uint256 amount = amountIn;
    if (feeOnInput) {
      fee = (amountIn * feeBps) / 10_000;
      amount -= fee;
    }
    for (uint256 i = 0; i < tickSpacings.length; i++) {
      amount = _quoteHop(tokens[i], tokens[i + 1], tickSpacings[i], amount);
    }
    if (!feeOnInput) {
      fee = (amount * feeBps) / 10_000;
      amount -= fee;
    }
    amountOut = amount;
  }

  /**
   * @dev Aerodrome CL pools call this mid-swap for the input they are owed. Only the pool this
   *      router is waiting on is accepted. During a quote it reverts with the output instead.
   */
  function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata data) external {
    if (msg.sender != _expectedPool || _expectedPool == address(0)) revert UnexpectedCallback();
    (address tokenIn, bool zeroForOne) = abi.decode(data, (address, bool));

    if (_quoting) {
      uint256 received = uint256(-(zeroForOne ? amount1Delta : amount0Delta));
      assembly {
        let ptr := mload(0x40)
        mstore(ptr, received)
        revert(ptr, 32)
      }
    }

    uint256 owed = uint256(zeroForOne ? amount0Delta : amount1Delta);
    IERC20(tokenIn).safeTransfer(msg.sender, owed);
  }

  // --- Owner ---

  function setFee(uint16 feeBps_, address feeRecipient_) external onlyOwner {
    if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
    if (feeRecipient_ == address(0)) revert ZeroAddress();
    feeBps = feeBps_;
    feeRecipient = feeRecipient_;
    emit FeeUpdated(feeBps_, feeRecipient_);
  }

  function setFeeToken(address token, bool enabled) external onlyOwner {
    isFeeToken[token] = enabled;
    emit FeeTokenUpdated(token, enabled);
  }

  function transferOwnership(address newOwner) external onlyOwner {
    if (newOwner == address(0)) revert ZeroAddress();
    emit OwnershipTransferred(owner, newOwner);
    owner = newOwner;
  }

  /// @notice Returns tokens sent here by mistake; the router never holds tokens between swaps.
  function sweep(address token, address to) external onlyOwner {
    if (to == address(0)) revert ZeroAddress();
    uint256 amount = IERC20(token).balanceOf(address(this));
    IERC20(token).safeTransfer(to, amount);
    emit Swept(token, to, amount);
  }

  // --- Internal ---

  function _checkPath(address[] calldata tokens, int24[] calldata tickSpacings) internal pure {
    uint256 hops = tickSpacings.length;
    if (hops == 0 || hops > MAX_HOPS || tokens.length != hops + 1) revert BadPath();
    for (uint256 i = 0; i < hops; i++) {
      if (tokens[i] == tokens[i + 1] || tokens[i] == address(0)) revert BadPath();
    }
  }

  // A pool's amountSpecified is an int256: anything past its range would wrap, so it is refused
  function _checkAmount(uint256 amountIn) internal pure {
    if (amountIn == 0) revert ZeroAmount();
    if (amountIn > uint256(type(int256).max)) revert AmountTooLarge();
  }

  function _pool(address tokenA, address tokenB, int24 tickSpacing) internal view returns (address pool) {
    pool = factory.getPool(tokenA, tokenB, tickSpacing);
    if (pool == address(0)) revert PoolNotFound(tokenA, tokenB, tickSpacing);
  }

  /**
   * @dev One hop: this router pays the pool from what it holds and receives the output. The pool
   *      must take the whole input: a pool that ran out of liquidity would leave the rest here,
   *      where no one but `sweep` could reach it, so a partial fill reverts the trade instead.
   */
  function _swapHop(address tokenIn, address tokenOut, int24 tickSpacing, uint256 amountIn) internal returns (uint256 amountOut) {
    address pool = _pool(tokenIn, tokenOut, tickSpacing);
    bool zeroForOne = tokenIn < tokenOut;
    _expectedPool = pool;
    (int256 amount0, int256 amount1) = ICLPool(pool).swap(
      address(this),
      zeroForOne,
      int256(amountIn),
      zeroForOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
      abi.encode(tokenIn, zeroForOne)
    );
    _expectedPool = address(0);
    uint256 used = uint256(zeroForOne ? amount0 : amount1);
    if (used != amountIn) revert PartialFill(used, amountIn);
    amountOut = uint256(-(zeroForOne ? amount1 : amount0));
  }

  /// @dev One hop of a quote: the pool's callback reverts with the output, which is read back here.
  function _quoteHop(address tokenIn, address tokenOut, int24 tickSpacing, uint256 amountIn) internal returns (uint256 amountOut) {
    address pool = _pool(tokenIn, tokenOut, tickSpacing);
    bool zeroForOne = tokenIn < tokenOut;
    _expectedPool = pool;
    _quoting = true;
    try
      ICLPool(pool).swap(
        address(this),
        zeroForOne,
        int256(amountIn),
        zeroForOne ? MIN_SQRT_RATIO + 1 : MAX_SQRT_RATIO - 1,
        abi.encode(tokenIn, zeroForOne)
      )
    {
      revert QuoteFailed();
    } catch (bytes memory reason) {
      _quoting = false;
      _expectedPool = address(0);
      if (reason.length != 32) {
        assembly {
          revert(add(reason, 32), mload(reason))
        }
      }
      amountOut = abi.decode(reason, (uint256));
    }
  }
}
