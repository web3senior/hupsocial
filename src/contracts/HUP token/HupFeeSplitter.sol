// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";

import "./IHupFeeSplitter.sol";

/// @dev The parts of the Hup launchpad locker the splitter uses.
interface IHupLaunchpadLockerFees {
  function launchpad() external view returns (address);
  function positionManager() external view returns (address);
  function lockedPositions(uint256 tokenId)
    external
    view
    returns (address creator, address feeRecipient, bool quoteIsCurrency0, bool registered);
  function claimable(address account, address currency) external view returns (uint256);
  function claim(address currency, address receiver) external;
  function claimAsNative(uint256 tokenId, address receiver, uint256 minOut) external returns (uint256 received);
}

/// @dev Uniswap v4's PositionManager lookup; PositionInfo is a uint256 underneath.
interface IPositionInfoReader {
  function getPoolAndPositionInfo(uint256 tokenId) external view returns (PoolKey memory poolKey, uint256 info);
}

/// @dev The parts of a Hup buyback vault, and of the factory that makes them, the splitter checks.
interface IHupBuybackVaultView {
  function coin() external view returns (address);
  function quote() external view returns (Currency);
}

interface IHupBuybackVaultFactoryView {
  function isVault(address vault) external view returns (bool);
}

/**
 * @title Hup Fee Splitter
 * @author Hup Labs
 * @notice Splits the Hup launchpad's protocol fees by a rule nobody can change: a fixed share to the
 *         treasury at once, the rest held for buying $HUP back. The held share can only ever leave
 *         to a Hup buyback vault, so the team cannot spend it.
 * @dev Uses IHupFeeSplitter for its events and errors. One per chain, set as the launchpad locker's
 *      protocol recipient. The locker credits the protocol in two kinds of currency: the pair asset
 *      (ETH or a stock token) from buys, and each launch's coin from sells.
 *
 *        - Pair asset: `claim` is permissionless. It pulls the splitter's balance from the locker
 *          and splits everything the splitter holds beyond the buyback share already held, so a
 *          plain transfer here is split too, never stranded.
 *        - Launch coins: only the keeper may `convert`, which sells them for the pair asset in the
 *          coin's own pool through the locker's claimAsNative, with a minimum the keeper names, and
 *          splits the proceeds. A permissionless sale could be sandwiched; the keeper's worst case is
 *          a bad price, never a withdrawal. `claim` refuses a launch coin, so none is ever split
 *          as coins nobody can spend.
 *
 *      The buyback vault is unknown until $HUP exists, so the treasury (a Safe, never the keeper's hot
 *      key) names it once, and it must be a vault made by the Hup buyback vault factory fixed at
 *      deployment. Until then the buyback share waits here. `fund` (permissionless) sends a
 *      currency's held share to the vault when the vault buys with it (its quote) or burns it (its
 *      coin); anything else keeps waiting. The treasury may replace the keeper, so a lost or leaked
 *      keeper key never strands the launch-coin fees. Treasury, shares and the vault factory are
 *      immutable; there is no pause and no rescue. Native payouts forward all gas, so a Safe or a
 *      Universal Profile receives them.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji ⚖️
 */
contract HupFeeSplitter is IHupFeeSplitter, ReentrancyGuard {
  using CurrencyLibrary for Currency;

  // --- Storage ---

  uint256 public constant BPS = 10_000;

  IHupLaunchpadLockerFees public immutable locker;

  /// @notice Receives its share of every split at once: a Safe on a mainnet.
  address public immutable treasury;

  /// @notice May convert launch-coin fees, with a minimum it names. Moves no funds anywhere else.
  ///         The treasury may replace it.
  address public keeper;

  /// @notice The only factory whose vaults may receive the buyback share.
  IHupBuybackVaultFactoryView public immutable buybackVaultFactory;

  /// @notice The share of every split held for buybacks, in bps; the treasury gets the rest.
  uint16 public immutable buybackBps;

  /// @notice Where held buyback funds go; zero until the keeper names it.
  address public buybackVault;

  /// @notice Buyback funds waiting here, per currency (address(0) for native).
  mapping(address => uint256) public buybackHeld;

  // --- Events ---
  // Declared in IHupFeeSplitter, with the errors.

  // --- Modifiers ---

  modifier onlyKeeper() {
    if (msg.sender != keeper) revert Unauthorized();
    _;
  }

  modifier onlyTreasury() {
    if (msg.sender != treasury) revert Unauthorized();
    _;
  }

  constructor(address _locker, address _treasury, address _keeper, address _buybackVaultFactory, uint16 _buybackBps) {
    if (
      _locker == address(0) || _treasury == address(0) || _keeper == address(0) || _buybackVaultFactory == address(0)
        || _buybackBps > BPS
    ) revert InvalidConfig();
    locker = IHupLaunchpadLockerFees(_locker);
    treasury = _treasury;
    keeper = _keeper;
    buybackVaultFactory = IHupBuybackVaultFactoryView(_buybackVaultFactory);
    buybackBps = _buybackBps;
  }

  /// @notice Native fees arrive from the locker and the PoolManager as plain transfers.
  receive() external payable {}

  // --- Logic ---

  /**
   * @notice Pulls the splitter's pair-asset fees from the locker, if any, and splits everything it
   *         holds in that currency beyond the buyback share already held.
   * @dev Collect the positions first (HupLaunchpadLocker.collect, permissionless) so the locker
   *      has credited the protocol. Counted by balance, so a fee-taking token splits what arrived
   *      and a plain transfer here is split rather than stranded.
   * @param _currency The pair asset; address(0) for native.
   */
  function claim(address _currency) external nonReentrant {
    if (_isLaunchCoin(_currency)) revert LaunchCoin();
    if (locker.claimable(address(this), _currency) > 0) locker.claim(_currency, address(this));
    _split(_currency);
  }

  /**
   * @notice Sells one launch's coin fees for its pair asset in the coin's own pool, then splits the
   *         proceeds. Keeper-only, so the sale cannot be sandwiched below `_minOut`.
   * @param _tokenId The launch's locked position.
   * @param _minOut The least pair asset accepted for the whole sale.
   */
  function convert(uint256 _tokenId, uint256 _minOut) external onlyKeeper nonReentrant {
    (,, bool quoteIsCurrency0,) = locker.lockedPositions(_tokenId);
    (PoolKey memory key,) = IPositionInfoReader(locker.positionManager()).getPoolAndPositionInfo(_tokenId);
    address currency = Currency.unwrap(quoteIsCurrency0 ? key.currency0 : key.currency1);

    uint256 received = locker.claimAsNative(_tokenId, address(this), _minOut);
    emit Converted(_tokenId, currency, received);
    _split(currency);
  }

  /**
   * @notice Names the buyback vault, once. Treasury-only, and only a vault the fixed factory made.
   * @dev On the home chain this is the $HUP vault; elsewhere, a vault for the bridged $HUP. The
   *      factory makes vaults for any coin, so this choice decides what the held share buys: it
   *      rests with the treasury's Safe, never the keeper's hot key.
   */
  function setBuybackVault(address _vault) external onlyTreasury {
    if (buybackVault != address(0)) revert VaultAlreadySet();
    if (!buybackVaultFactory.isVault(_vault)) revert NotAVault();
    buybackVault = _vault;
    emit BuybackVaultSet(_vault);
  }

  /// @notice Replaces the keeper. Treasury-only.
  function setKeeper(address _keeper) external onlyTreasury {
    if (_keeper == address(0)) revert InvalidConfig();
    emit KeeperSet(keeper, _keeper);
    keeper = _keeper;
  }

  /**
   * @notice Sends a currency's held buyback funds to the buyback vault. Permissionless.
   * @param _currency What the vault buys with (its quote) or burns (its coin).
   */
  function fund(address _currency) external nonReentrant {
    address vault = buybackVault;
    if (vault == address(0)) revert VaultNotSet();
    IHupBuybackVaultView view_ = IHupBuybackVaultView(vault);
    if (_currency != Currency.unwrap(view_.quote()) && _currency != view_.coin()) revert WrongCurrency();

    uint256 amount = buybackHeld[_currency];
    if (amount == 0) revert NothingToFund();
    buybackHeld[_currency] = 0;
    Currency.wrap(_currency).transfer(vault, amount);

    emit Funded(vault, _currency, amount);
  }

  /// @dev Splits everything held in a currency beyond the buyback share already held: the treasury
  ///      is paid its share at once, the rest is held for buybacks. After a split the splitter holds
  ///      exactly the buyback share, so nothing is ever counted twice.
  function _split(address _currency) internal {
    uint256 amount = Currency.wrap(_currency).balanceOfSelf() - buybackHeld[_currency];
    if (amount == 0) revert NothingToClaim();
    uint256 toBuyback = (amount * buybackBps) / BPS;
    uint256 toTreasury = amount - toBuyback;
    buybackHeld[_currency] += toBuyback;
    if (toTreasury > 0) Currency.wrap(_currency).transfer(treasury, toTreasury);

    emit Split(_currency, toTreasury, toBuyback);
  }

  /// @dev True when `_currency` is a coin the launchpad launched: the factory knows it.
  function _isLaunchCoin(address _currency) internal view returns (bool) {
    if (_currency == address(0)) return false;
    (bool ok,) = locker.launchpad().staticcall(abi.encodeWithSignature("getLaunch(address)", _currency));
    return ok;
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }
}
