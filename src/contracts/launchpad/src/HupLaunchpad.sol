// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {IPositionManager} from "v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import "./IHupLaunchpad.sol";
import "./HupLaunchpadCcip.sol";
import "./HupLaunchpadCell.sol";
import "./HupLaunchpadLocker.sol";

/**
 * @title Hup Launchpad
 * @author Hup Labs
 * @notice One coin, one address, a market on every chain. A creator signs the same launch on each
 *         chain the factory runs on; each signature mints that chain's market supply into a
 *         single-sided Uniswap v4 curve priced in that chain's pair asset (its native coin or an ERC20
 *         such as a tokenized stock), locks the position forever, and connects Chainlink CCIP 2.0
 *         so the coin moves between chains by burn and mint. The curves start at the same price
 *         and drift apart with trading; arbitrage across the lane pulls them back together.
 * @dev Uses IHupLaunchpad for shared structs, events and errors. Built from audited parts wherever
 *      they exist: Chainlink's CrossChainToken and BurnMintTokenPool 2.0.0 (published creation
 *      code, unchanged, pinned by code hash), Chainlink's registry, Uniswap v4's PoolManager,
 *      PositionManager, Permit2 and LiquidityAmounts, and OpenZeppelin's math.
 *
 *      Same addresses everywhere, by construction:
 *        - this factory is placed through CreateX's CREATE3 under one salt, so it shares an address
 *          on every chain while its constructor takes that chain's Uniswap and Chainlink addresses;
 *        - each launch CREATE2s a HupLaunchpadCell under a salt hashing the creator and every launch
 *          parameter, then the cell CREATEs the token (nonce 1) and the pool (nonce 2).
 *      So the token and pool on a remote chain are this chain's own addresses, and the lane can be
 *      opened in the launch transaction, before the remote launch exists. The salt binds the
 *      creator, name, symbol, every chain's pair and opening value, and the whole share table: a
 *      launch on another chain with any different parameter lands elsewhere and is not a lane
 *      peer. Tokens sent before the remote launch exists wait at the destination for manual
 *      execution.
 *
 *      The pair asset is chosen per chain, since most tokenized stocks exist on one chain only.
 *      Opening values are in each pair's own base units; the factory cannot compare a share with a
 *      wei, so equal opening prices across ERC20 pairs are the launcher's job. Every native-paired
 *      chain of a coin whose native coin is this chain's own (ETH on Base, Arbitrum and Ethereum)
 *      must carry the same opening value, which each chain checks against the native coin the
 *      factory records for every chain (nativeAssetOf). Native coins that differ (BNB, AVAX, MON)
 *      cannot be compared here. Any ERC20 may be a pair: a bad one can only harm the launch that
 *      chose it.
 *
 *      Supply: SUPPLY_SPLIT divides the supply unit by the share table; SUPPLY_PER_CHAIN puts the
 *      whole unit on every chain's market. Each chain mints only its own market supply, all of it
 *      onto the curve, and a transfer burns on the source and mints the same amount at the
 *      destination, so the sum over every chain stays at the worldwide supply. Each chain's token
 *      is capped at that worldwide supply, which bounds even a dishonest lane.
 *
 *      No presale: the only buy inside a launch is the creator's opening buy, capped per chain. A
 *      pot that bought first at the floor price would let a creator commit from many wallets and
 *      take far more than that cap.
 *
 *      Only this factory can open a launch's pool. Uniswap v4 lets anyone initialize a pool, even
 *      for a token that does not exist yet, and a coin's address is public as soon as one chain
 *      is live; a pool opened first would make the launch revert on that chain forever. So every
 *      launch pool names this factory as its hook, and its one hook function, beforeInitialize,
 *      admits nobody else. Swaps and liquidity never call it. The factory is placed through
 *      CreateX at an address whose low bits carry Uniswap's beforeInitialize flag, and checks so.
 *
 *      Fees: the creator's share of every trading fee goes to a recipient they choose, any wallet
 *      or contract (a staking vault, a buyback vault, a split), which they can lock for good in
 *      the locker so holders can count on it.
 *
 *      Launch window: each coin names a launchBy time, and every chain launches in the
 *      launchWindowSeconds before it or never. Chain clocks agree to within seconds, so a coin's
 *      chains all open within one window, near the same price; a chain left out stays out.
 *
 *      Settings (supply unit, fee tier, protocol share, opening-buy cap, launch window, rate
 *      limits, fast finality) are chosen per deployment and fixed for good. The opening-buy cap is
 *      a share of each chain's own market, so a chain holding a small slice of the supply keeps a
 *      market. There is
 *      no pause and no fee setter; nothing a launch sets can change afterwards. Each coin lists the
 *      chains it launches on, any of the factory's. The admin's only power is to add chains for new
 *      coins (addChain): a coin keeps the chains it launched with, since its pool has no owner. The
 *      protocol recipient's only power is to claim the protocol share in the locker, and to hand
 *      that claim on.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🚀
 */
contract HupLaunchpad is IHupLaunchpad, IUnlockCallback, ReentrancyGuard {
  using SafeERC20 for IERC20;
  using CurrencyLibrary for Currency;

  // --- Storage ---

  uint256 public constant BPS = 10_000;

  /// @notice Supply modes, as LaunchParams.supplyMode.
  uint8 public constant SUPPLY_SPLIT = 0;
  uint8 public constant SUPPLY_PER_CHAIN = 1;

  uint256 public constant MAX_NAME_BYTES = 64;
  uint256 public constant MAX_SYMBOL_BYTES = 16;

  /// @notice Code hash of the token store: a zero byte followed by Chainlink's published
  ///         contracts-ccip 2.0.0 CrossChainToken creation code. Pinned so a deployment can only
  ///         use that audited build.
  bytes32 public constant TOKEN_CODE_CODEHASH = 0x8e217d27c96769680a376a4c9a878cabe6bfd2b45a725686b6ee9a80bfd63bf8;

  /// @notice Code hash of the pool store: a zero byte followed by Chainlink's published
  ///         contracts-ccip 2.0.0 BurnMintTokenPool creation code.
  bytes32 public constant POOL_CODE_CODEHASH = 0x4aed4fd52c74831dbd52b2294579b984921b8e33e10a72b4e0edf5ba50d546d1;

  IPoolManager public immutable poolManager;
  IPositionManager public immutable positionManager;
  IAllowanceTransfer public immutable permit2;
  HupLaunchpadLocker public immutable locker;

  address public immutable ccipRouter;
  address public immutable rmnProxy;
  address public immutable tokenAdminRegistry;
  address public immutable registryModule;
  address public immutable tokenCode;
  address public immutable poolCode;

  /// @notice This chain's CCIP selector.
  uint64 public immutable localSelector;

  /// @notice This chain's native coin, as its symbol in bytes32 ("ETH", "BNB"): native-paired
  ///         chains open at one value only when they share it.
  bytes32 public immutable localNativeAsset;

  uint256 public immutable supplyUnit;
  uint24 public immutable launchFee;
  int24 public immutable tickSpacing;
  uint16 public immutable protocolShareBps;
  uint16 public immutable maxOpeningBuyBps;
  uint32 public immutable launchWindowSeconds;
  uint16 public immutable rateLimitBps;
  uint16 public immutable fastRateLimitBps;
  uint32 public immutable rateLimitRefillSeconds;
  bytes4 public immutable allowedFinality;

  int24 private immutable _maxUsableTick;

  uint64[] private _remoteSelectors;
  mapping(uint64 => bool) public isRemoteSelector;

  /// @notice Each remote chain's native coin, in localNativeAsset's encoding.
  mapping(uint64 => bytes32) public nativeAssetOf;

  /// @notice May add chains for new coins (addChain), and nothing else; zero once renounced.
  address public admin;
  address public pendingAdmin;

  mapping(address => Launch) private _launches;
  address[] public tokens;

  // --- Events ---
  // Declared in IHupLaunchpad, with the structs and errors.

  // --- Modifiers ---

  modifier onlyAdmin() {
    if (msg.sender != admin) revert Unauthorized();
    _;
  }

  constructor(Config memory _config) {
    if (
      _config.protocolRecipient == address(0) || _config.poolManager == address(0)
        || _config.positionManager == address(0) || _config.permit2 == address(0) || _config.ccipRouter == address(0)
        || _config.rmnProxy == address(0) || _config.tokenAdminRegistry == address(0)
        || _config.registryModule == address(0)
    ) revert InvalidAddress();
    if (_config.tokenCode.codehash != TOKEN_CODE_CODEHASH || _config.poolCode.codehash != POOL_CODE_CODEHASH) {
      revert InvalidCode();
    }
    if (_config.localSelector == 0 || _config.localNativeAsset == bytes32(0)) revert InvalidConfig();
    if (_config.remoteNativeAssets.length != _config.remoteSelectors.length) revert InvalidConfig();

    Settings memory settings = _config.settings;
    if (
      // Bounded so every supply, summed over any chain table, fits the uint128 amounts Uniswap and
      // CCIP's rate limits take, with no silent truncation
      settings.supplyUnit == 0 || settings.supplyUnit > type(uint96).max
        // A static fee tier: the dynamic-fee flag would leave the curves trading at 0% for good,
        // since the factory never sets a fee as their hook
        || settings.launchFee > LPFeeLibrary.MAX_LP_FEE || settings.tickSpacing < TickMath.MIN_TICK_SPACING
        || settings.tickSpacing > TickMath.MAX_TICK_SPACING
        // The opening buy stays short of the whole curve, so it can never run out of curve and
        // strand unspent input in the factory
        || settings.maxOpeningBuyBps >= BPS
        || settings.launchWindowSeconds == 0
        || settings.rateLimitBps == 0 || settings.rateLimitBps > BPS || settings.fastRateLimitBps == 0
        || settings.fastRateLimitBps > BPS || settings.rateLimitRefillSeconds == 0
        // Both CCIP buckets refill: a zero rate would let a lane drain once and never reopen
        || (settings.supplyUnit * Math.min(settings.rateLimitBps, settings.fastRateLimitBps)) / BPS
            < settings.rateLimitRefillSeconds
    ) revert InvalidConfig();

    localSelector = _config.localSelector;
    localNativeAsset = _config.localNativeAsset;
    for (uint256 i = 0; i < _config.remoteSelectors.length; i++) {
      _listChain(_config.remoteSelectors[i], _config.remoteNativeAssets[i]);
    }
    admin = _config.admin;

    poolManager = IPoolManager(_config.poolManager);
    positionManager = IPositionManager(_config.positionManager);
    permit2 = IAllowanceTransfer(_config.permit2);
    ccipRouter = _config.ccipRouter;
    rmnProxy = _config.rmnProxy;
    tokenAdminRegistry = _config.tokenAdminRegistry;
    registryModule = _config.registryModule;
    tokenCode = _config.tokenCode;
    poolCode = _config.poolCode;

    supplyUnit = settings.supplyUnit;
    launchFee = settings.launchFee;
    tickSpacing = settings.tickSpacing;
    protocolShareBps = settings.protocolShareBps;
    maxOpeningBuyBps = settings.maxOpeningBuyBps;
    launchWindowSeconds = settings.launchWindowSeconds;
    rateLimitBps = settings.rateLimitBps;
    fastRateLimitBps = settings.fastRateLimitBps;
    rateLimitRefillSeconds = settings.rateLimitRefillSeconds;
    allowedFinality = settings.allowedFinality;
    _maxUsableTick = (TickMath.MAX_TICK / settings.tickSpacing) * settings.tickSpacing;

    locker = new HupLaunchpadLocker(
      _config.positionManager, _config.poolManager, _config.protocolRecipient, settings.protocolShareBps
    );

    // The pools name this factory as their hook: its address must carry exactly the beforeInitialize flag
    if (uint160(address(this)) & Hooks.ALL_HOOK_MASK != Hooks.BEFORE_INITIALIZE_FLAG) revert NotAHookAddress();
  }

  // --- Logic ---

  /**
   * @notice Launches this chain's side of a coin. Sign the same params on every chain.
   * @param _params Identical on every chain; they decide the addresses.
   * @param _feeRecipient Where the creator's fee share is paid on this chain (zero: the creator).
   * @param _openingBuy Pair asset swapped into the new curve for the creator in this transaction:
   *        sent as value on an ETH pair, pulled from the creator (after approval) on an ERC20 pair.
   */
  function launch(LaunchParams calldata _params, address _feeRecipient, uint256 _openingBuy)
    external
    payable
    nonReentrant
    returns (address token)
  {
    (uint256 localSupply, uint256 totalSupply, address quote, uint128 openingValue) = _validate(_params);
    // ETH is sent as value; an ERC20 opening buy carries none and is pulled during the swap
    uint256 value = quote == address(0) ? _openingBuy : 0;
    if (msg.value != value) revert InvalidPayment(msg.value, value);

    bytes32 salt = launchSalt(msg.sender, _params);
    HupLaunchpadCell cell = new HupLaunchpadCell{salt: salt}();
    address pool;
    (token, pool) = HupLaunchpadCcip.deploy(
      cell, _wiring(), _remotesOf(_params), _params.name, _params.symbol, localSupply, totalSupply
    );

    bool tokenIsCurrency0 = token < quote;
    (bytes32 poolId, uint256 positionTokenId, PoolKey memory key) =
      _openMarket(token, quote, tokenIsCurrency0, localSupply, totalSupply, openingValue);

    locker.register(
      positionTokenId,
      msg.sender,
      _feeRecipient == address(0) ? msg.sender : _feeRecipient,
      !tokenIsCurrency0
    );

    // Liquidity rounding can leave a few base units undeposited; they go to the dead address so
    // this chain's supply is entirely on the curve or burned
    uint256 dust = IERC20(token).balanceOf(address(this));
    if (dust > 0) IERC20(token).safeTransfer(address(0xdEaD), dust);

    _launches[token] = Launch({
      creator: msg.sender,
      cell: address(cell),
      pool: pool,
      poolId: poolId,
      positionTokenId: positionTokenId,
      localSupply: localSupply,
      totalSupply: totalSupply,
      quote: quote,
      openingValue: openingValue,
      createdAt: uint64(block.timestamp),
      salt: salt
    });
    tokens.push(token);

    emit Launched(
      token,
      msg.sender,
      pool,
      address(cell),
      poolId,
      positionTokenId,
      localSupply,
      totalSupply,
      quote,
      openingValue,
      salt,
      _params.name,
      _params.symbol
    );

    // Bundled into the launch: no block exists where the curve is live and the creator has not
    // bought. The tokens pass through this factory.
    if (_openingBuy > 0) {
      uint256 bought =
        abi.decode(poolManager.unlock(abi.encode(key, !tokenIsCurrency0, _openingBuy, msg.sender)), (uint256));
      uint256 cap = (localSupply * maxOpeningBuyBps) / BPS;
      if (bought > cap) revert OpeningBuyTooLarge(bought, cap);
      IERC20(token).safeTransfer(msg.sender, bought);
    }
  }

  /// @notice Uniswap v4 unlock callback: the opening buy, pair asset in, tokens out to this factory.
  /// @dev `zeroForOne` is true when the pair asset is currency0: buying the token spends it. Only
  ///      reachable through launch's own unlock, so `payer` is always that launch's creator, whose
  ///      ERC20 owed is pulled straight into the PoolManager: the factory never holds any.
  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    if (msg.sender != address(poolManager)) revert Unauthorized();

    (PoolKey memory key, bool zeroForOne, uint256 amountIn, address payer) =
      abi.decode(_data, (PoolKey, bool, uint256, address));

    BalanceDelta delta = poolManager.swap(
      key,
      SwapParams({
        zeroForOne: zeroForOne,
        amountSpecified: -int256(amountIn),
        sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
      }),
      ""
    );

    (int128 quoteDelta, int128 tokenDelta) =
      zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
    (Currency quote, Currency token) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);

    if (quoteDelta < 0) {
      uint256 owed = uint256(uint128(-quoteDelta));
      if (quote.isAddressZero()) {
        poolManager.settle{value: owed}();
      } else {
        poolManager.sync(quote);
        IERC20(Currency.unwrap(quote)).safeTransferFrom(payer, address(poolManager), owed);
        poolManager.settle();
      }
    }
    uint256 bought = tokenDelta > 0 ? uint256(uint128(tokenDelta)) : 0;
    if (bought > 0) poolManager.take(token, address(this), bought);

    return abi.encode(bought);
  }

  /**
   * @notice Uniswap v4 hook: lets only this factory initialize a pool that names it as hook.
   * @dev The only hook function the pools call (the address carries only the beforeInitialize flag).
   */
  function beforeInitialize(address _sender, PoolKey calldata, uint160) external view returns (bytes4) {
    if (msg.sender != address(poolManager) || _sender != address(this)) revert Unauthorized();
    return IHooks.beforeInitialize.selector;
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /**
   * @notice Lets new coins list another chain. Coins already launched keep the chains they launched
   *         with: their pools have no owner, so nothing here reaches them.
   * @dev Add-only: a listed chain is never removed. Call it on every chain of the factory, and place
   *      the factory on the new chain with all the others as its remotes.
   * @param _nativeAsset The new chain's native coin, as its symbol in bytes32 ("ETH", "AVAX").
   */
  function addChain(uint64 _selector, bytes32 _nativeAsset) external onlyAdmin {
    _listChain(_selector, _nativeAsset);
  }

  /// @notice Proposes a new admin, who must accept; zero cancels a proposal.
  function transferAdmin(address _pendingAdmin) external onlyAdmin {
    pendingAdmin = _pendingAdmin;
    emit AdminTransferStarted(admin, _pendingAdmin);
  }

  function acceptAdmin() external {
    if (msg.sender != pendingAdmin) revert Unauthorized();
    emit AdminTransferred(admin, msg.sender);
    admin = msg.sender;
    pendingAdmin = address(0);
  }

  /// @notice Fixes the chain list for good.
  function renounceAdmin() external onlyAdmin {
    emit AdminTransferred(admin, address(0));
    admin = address(0);
    pendingAdmin = address(0);
  }

  /// @notice A launch's worldwide supply: the unit split, or the unit for every chain of its table.
  function totalSupplyOf(LaunchParams calldata _params) public view returns (uint256) {
    return _params.supplyMode == SUPPLY_PER_CHAIN ? supplyUnit * _params.chainSelectors.length : supplyUnit;
  }

  function remoteSelectors() external view returns (uint64[] memory) {
    return _remoteSelectors;
  }

  function launchCount() external view returns (uint256) {
    return tokens.length;
  }

  function getLaunch(address _token) external view returns (Launch memory launch_) {
    launch_ = _launches[_token];
    if (launch_.creator == address(0)) revert LaunchNotFound();
  }

  function launchSalt(address _creator, LaunchParams calldata _params) public pure returns (bytes32) {
    return keccak256(abi.encode(_creator, _params));
  }

  /// @notice Where a creator's launch lands. The same on every chain of this factory.
  function predict(address _creator, LaunchParams calldata _params)
    external
    view
    returns (address cell, address token, address pool)
  {
    bytes32 initHash = keccak256(type(HupLaunchpadCell).creationCode);
    cell = address(
      uint160(uint256(keccak256(abi.encodePacked(hex"ff", address(this), launchSalt(_creator, _params), initHash))))
    );
    token = _createAddress(cell, 1);
    pool = _createAddress(cell, 2);
  }

  function _listChain(uint64 _selector, bytes32 _nativeAsset) internal {
    if (_selector == 0 || _selector == localSelector || _nativeAsset == bytes32(0)) revert InvalidConfig();
    if (isRemoteSelector[_selector]) revert ChainAlreadyListed(_selector);
    isRemoteSelector[_selector] = true;
    nativeAssetOf[_selector] = _nativeAsset;
    _remoteSelectors.push(_selector);
    emit ChainAdded(_selector, _nativeAsset);
  }

  /// @dev A coin's chains other than this one: the remotes its pool is connected to.
  function _remotesOf(LaunchParams calldata _params) internal view returns (uint64[] memory remotes) {
    uint256 count = _params.chainSelectors.length;
    remotes = new uint64[](count - 1);
    uint256 n;
    for (uint256 i = 0; i < count; i++) {
      if (_params.chainSelectors[i] != localSelector) remotes[n++] = _params.chainSelectors[i];
    }
  }

  /// @dev The CCIP settings HupLaunchpadCcip wires a launch with.
  function _wiring() internal view returns (HupLaunchpadCcip.Wiring memory) {
    return HupLaunchpadCcip.Wiring({
      tokenCode: tokenCode,
      poolCode: poolCode,
      rmnProxy: rmnProxy,
      ccipRouter: ccipRouter,
      registryModule: registryModule,
      tokenAdminRegistry: tokenAdminRegistry,
      rateLimitBps: rateLimitBps,
      fastRateLimitBps: fastRateLimitBps,
      rateLimitRefillSeconds: rateLimitRefillSeconds,
      allowedFinality: allowedFinality
    });
  }

  /// @dev The pool key a token gets against a pair asset, sorted as Uniswap requires. Native ETH is
  ///      address(0), so it is always currency0. The hook is this factory, so only it can open the
  ///      pool. A launch's key follows from getLaunch(token).quote (lib/launchpad/protocol.js poolKey).
  function _poolKeyFor(address _token, address _quote) internal view returns (PoolKey memory) {
    bool tokenIsCurrency0 = _token < _quote;
    return PoolKey({
      currency0: Currency.wrap(tokenIsCurrency0 ? _token : _quote),
      currency1: Currency.wrap(tokenIsCurrency0 ? _quote : _token),
      fee: launchFee,
      tickSpacing: tickSpacing,
      hooks: IHooks(address(this))
    });
  }

  /// @dev Checks the params and answers with this chain's market supply, the worldwide supply, and
  ///      this chain's pair and opening value. The chain table names the coin's chains: this one
  ///      and any of this factory's others, in ascending order, so every chain derives the same salt
  ///      from the same table. A split launch carries one positive share per chain summing to 100%;
  ///      a per-chain launch carries none. Every chain carries a pair and an opening value; only
  ///      this chain's are checked here, since a remote pair cannot be read and each chain checks
  ///      its own.
  function _validate(LaunchParams calldata _params)
    internal
    view
    returns (uint256 localSupply, uint256 totalSupply, address quote, uint128 openingValue)
  {
    uint256 nameLength = bytes(_params.name).length;
    uint256 symbolLength = bytes(_params.symbol).length;
    if (nameLength == 0 || symbolLength == 0 || nameLength > MAX_NAME_BYTES || symbolLength > MAX_SYMBOL_BYTES) {
      revert TokenInfoRequired();
    }

    // One window for every chain: launchBy is in the salt, so each chain checks the same span,
    // and a chain still missing when it closes can never launch at this coin's address
    uint64 opensAt = _params.launchBy > launchWindowSeconds ? _params.launchBy - launchWindowSeconds : 0;
    if (block.timestamp < opensAt) revert LaunchNotOpen(opensAt);
    if (block.timestamp > _params.launchBy) revert LaunchClosed(_params.launchBy);

    uint256 count = _params.chainSelectors.length;
    if (count == 0) revert InvalidChainTable();
    if (_params.quotes.length != count || _params.openingValues.length != count) revert InvalidChainTable();

    bool split = _params.supplyMode == SUPPLY_SPLIT;
    if (!split && _params.supplyMode != SUPPLY_PER_CHAIN) revert InvalidSupplyMode();
    if (_params.shareBps.length != (split ? count : 0)) revert InvalidShareBps();
    totalSupply = totalSupplyOf(_params);

    uint256 total;
    bool sawLocal;
    for (uint256 i = 0; i < count; i++) {
      uint64 selector = _params.chainSelectors[i];
      if (i > 0 && selector <= _params.chainSelectors[i - 1]) revert InvalidChainTable();
      if (split) {
        if (_params.shareBps[i] == 0) revert InvalidShareBps();
        total += _params.shareBps[i];
      }

      if (selector == localSelector) {
        sawLocal = true;
        localSupply = split ? (supplyUnit * _params.shareBps[i]) / BPS : supplyUnit;
        quote = _params.quotes[i];
        openingValue = _params.openingValues[i];
      } else if (!isRemoteSelector[selector]) {
        revert InvalidChainTable();
      }
    }
    if (!sawLocal) revert InvalidChainTable();
    if (split && total != BPS) revert InvalidShareBps();

    // An ERC20 pair must exist here; ETH needs no check. The opening price is checked where the
    // market opens (_openingSqrtPriceX96), once the currency order is known.
    if (quote != address(0) && quote.code.length == 0) revert InvalidQuote();

    // Chains paired with the same native coin (ETH on Base and Arbitrum) open at one value:
    // otherwise a creator could open a minor chain far cheaper, buy it up and bridge into the rest.
    // A different native coin (BNB, AVAX) and ERC20 pairs differ per chain and cannot be compared
    // here; the local entry matches itself.
    if (quote == address(0)) {
      for (uint256 i = 0; i < count; i++) {
        uint64 selector = _params.chainSelectors[i];
        if (
          _params.quotes[i] == address(0) && selector != localSelector
            && nativeAssetOf[selector] == localNativeAsset && _params.openingValues[i] != openingValue
        ) revert InvalidOpeningValue();
      }
    }
  }

  /// @dev Initializes the pair/token pool at the opening price and deposits this chain's share as one
  ///      single-sided range into the locker: the bonding curve. The range starts one aligned tick
  ///      past the opening tick on the token's side and runs to the edge of the tick space, so the
  ///      position is pure token at the opening price and buyers walk the price through it.
  function _openMarket(
    address _token,
    address _quote,
    bool _tokenIsCurrency0,
    uint256 _localSupply,
    uint256 _totalSupply,
    uint128 _openingValue
  )
    internal
    returns (bytes32 poolId, uint256 positionTokenId, PoolKey memory key)
  {
    key = _poolKeyFor(_token, _quote);
    uint160 sqrtPriceX96 = _openingSqrtPriceX96(_tokenIsCurrency0, _totalSupply, _openingValue);
    poolManager.initialize(key, sqrtPriceX96);
    poolId = PoolId.unwrap(key.toId());

    (int24 tickLower, int24 tickUpper) = _curveRange(TickMath.getTickAtSqrtPrice(sqrtPriceX96), _tokenIsCurrency0);
    uint160 sqrtLower = TickMath.getSqrtPriceAtTick(tickLower);
    uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(tickUpper);
    uint128 liquidity = _tokenIsCurrency0
      ? LiquidityAmounts.getLiquidityForAmount0(sqrtLower, sqrtUpper, _localSupply)
      : LiquidityAmounts.getLiquidityForAmount1(sqrtLower, sqrtUpper, _localSupply);

    IERC20(_token).forceApprove(address(permit2), _localSupply);
    permit2.approve(_token, address(positionManager), uint160(_localSupply), uint48(block.timestamp));

    bytes memory actions = abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR));
    bytes[] memory params = new bytes[](2);
    params[0] = abi.encode(
      key,
      tickLower,
      tickUpper,
      liquidity,
      _tokenIsCurrency0 ? uint128(_localSupply) : uint128(0),
      _tokenIsCurrency0 ? uint128(0) : uint128(_localSupply),
      address(locker),
      bytes("")
    );
    params[1] = abi.encode(key.currency0, key.currency1);

    positionTokenId = positionManager.nextTokenId();
    positionManager.modifyLiquidities(abi.encode(actions, params), block.timestamp);
  }

  /// @dev The single-sided range, aligned to the pool's spacing. A position is pure token exactly
  ///      when the current tick sits outside the range on the token's side: strictly below
  ///      tickLower when the token is currency0, at or above tickUpper when it is currency1.
  function _curveRange(int24 _currentTick, bool _tokenIsCurrency0)
    internal
    view
    returns (int24 tickLower, int24 tickUpper)
  {
    int24 spacing = tickSpacing;
    if (_tokenIsCurrency0) {
      // Buys push the tick up through a range strictly above it
      tickLower = (_currentTick / spacing) * spacing;
      if (tickLower <= _currentTick) tickLower += spacing;
      return (tickLower, _maxUsableTick);
    }
    // Buys push the tick down through a range at or below it, which is the token's price rising
    tickUpper = (_currentTick / spacing) * spacing;
    if (tickUpper > _currentTick) tickUpper -= spacing;
    return (-_maxUsableTick, tickUpper);
  }

  /// @dev The opening sqrt price in the pool's currency order. Price is currency1 per currency0 in
  ///      raw units, and the token's own price is openingValue / totalSupply pair units, so:
  ///        token as currency0 -> sqrtPriceX96 = sqrt(openingValue * 2^192 / totalSupply)
  ///        token as currency1 -> sqrtPriceX96 = sqrt(totalSupply * 2^192 / openingValue)
  function _openingSqrtPriceX96(bool _tokenIsCurrency0, uint256 _totalSupply, uint128 _openingValue)
    internal
    pure
    returns (uint160)
  {
    if (_openingValue == 0) revert InvalidOpeningValue();
    (uint256 numerator, uint256 denominator) =
      _tokenIsCurrency0 ? (uint256(_openingValue), _totalSupply) : (_totalSupply, uint256(_openingValue));
    uint256 sqrtPrice = Math.sqrt(Math.mulDiv(numerator, 1 << 192, denominator));
    if (sqrtPrice <= TickMath.MIN_SQRT_PRICE || sqrtPrice >= TickMath.MAX_SQRT_PRICE) revert InvalidOpeningValue();
    return uint160(sqrtPrice);
  }

  /// @dev CREATE address for a deployer with a nonce below 128.
  function _createAddress(address _deployer, uint8 _nonce) internal pure returns (address) {
    return address(uint160(uint256(keccak256(abi.encodePacked(hex"d694", _deployer, bytes1(_nonce))))));
  }
}
