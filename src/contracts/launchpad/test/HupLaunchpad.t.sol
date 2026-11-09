// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "forge-std/Test.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

import {BurnMintTokenPool} from "@chainlink/contracts-ccip/contracts/pools/BurnMintTokenPool.sol";
import {CrossChainToken} from "@chainlink/contracts-ccip/contracts/tokens/CrossChainToken.sol";
import {IBurnMintERC20} from "@chainlink/contracts-ccip/contracts/interfaces/IBurnMintERC20.sol";
import {TokenAdminRegistry} from "@chainlink/contracts-ccip/contracts/tokenAdminRegistry/TokenAdminRegistry.sol";
import {IAccessControl} from "@openzeppelin/contracts@5.3.0/access/IAccessControl.sol";

import "../src/HupLaunchpad.sol";
import "./mocks/TestStock.sol";

/// @dev CreateX, the audited deployer live at one address on every chain the launchpad targets.
interface ICreateX {
  function deployCreate3(bytes32 salt, bytes memory initCode) external payable returns (address newContract);
}

interface ICcipRouter {
  struct EVMTokenAmount {
    address token;
    uint256 amount;
  }

  struct EVM2AnyMessage {
    bytes receiver;
    bytes data;
    EVMTokenAmount[] tokenAmounts;
    address feeToken;
    bytes extraArgs;
  }

  struct OffRamp {
    uint64 sourceChainSelector;
    address offRamp;
  }

  function getFee(uint64 destinationChainSelector, EVM2AnyMessage memory message) external view returns (uint256);

  function ccipSend(uint64 destinationChainSelector, EVM2AnyMessage calldata message)
    external
    payable
    returns (bytes32);

  function getOffRamps() external view returns (OffRamp[] memory);
}

interface IReleasePool {
  struct ReleaseOrMintInV1 {
    bytes originalSender;
    uint64 remoteChainSelector;
    address receiver;
    uint256 sourceDenominatedAmount;
    address localToken;
    bytes sourcePoolAddress;
    bytes sourcePoolData;
    bytes offchainTokenData;
  }

  function releaseOrMint(ReleaseOrMintInV1 calldata releaseOrMintIn) external returns (uint256 destinationAmount);

  function releaseOrMint(ReleaseOrMintInV1 calldata releaseOrMintIn, bytes4 requestedFinality)
    external
    returns (uint256 destinationAmount);
}

/// @dev The IPoolV2 side of BurnMintTokenPool 2.0.0 that carries the requested finality.
interface IFastPool {
  struct LockOrBurnInV1 {
    bytes receiver;
    uint64 remoteChainSelector;
    address originalSender;
    uint256 amount;
    address localToken;
  }

  struct LockOrBurnOutV1 {
    bytes destTokenAddress;
    bytes destPoolData;
  }

  struct TokenBucket {
    uint128 tokens;
    uint32 lastUpdated;
    bool isEnabled;
    uint128 capacity;
    uint128 rate;
  }

  function lockOrBurn(LockOrBurnInV1 calldata lockOrBurnIn, bytes4 requestedFinality, bytes calldata tokenArgs)
    external
    returns (LockOrBurnOutV1 memory, uint256 destTokenAmount);

  function getCurrentRateLimiterState(uint64 remoteChainSelector, bool fastFinality)
    external
    view
    returns (TokenBucket memory outbound, TokenBucket memory inbound);

  function getAllowedFinalityConfig() external view returns (bytes4);
}

interface ICcipRouterRamps {
  function getOnRamp(uint64 destChainSelector) external view returns (address);
}

/// @dev Exact-input swaps against a launch pool: ETH for tokens, or tokens for ETH.
contract Swapper is IUnlockCallback {
  IPoolManager public immutable poolManager;

  constructor(IPoolManager _poolManager) {
    poolManager = _poolManager;
  }

  function buy(PoolKey memory _key) external payable returns (uint256) {
    return abi.decode(poolManager.unlock(abi.encode(_key, true, msg.value, msg.sender)), (uint256));
  }

  function sell(PoolKey memory _key, uint256 _amount) external returns (uint256) {
    return abi.decode(poolManager.unlock(abi.encode(_key, false, _amount, msg.sender)), (uint256));
  }

  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    require(msg.sender == address(poolManager), "pm");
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
    uint256 out;
    if (zeroForOne) {
      poolManager.settle{value: uint256(uint128(-delta.amount0()))}();
      out = uint256(uint128(delta.amount1()));
      poolManager.take(key.currency1, payer, out);
    } else {
      poolManager.sync(key.currency1);
      IERC20(Currency.unwrap(key.currency1)).transferFrom(payer, address(poolManager), uint256(uint128(-delta.amount1())));
      poolManager.settle();
      out = uint256(uint128(delta.amount0()));
      poolManager.take(key.currency0, payer, out);
    }
    return abi.encode(out);
  }
}

/// @dev Exact-input swaps against an ERC20-paired launch pool, in either currency order: the pair
///      asset for tokens, or tokens for the pair asset. The payer approves this contract.
contract PairSwapper is IUnlockCallback {
  IPoolManager public immutable poolManager;

  constructor(IPoolManager _poolManager) {
    poolManager = _poolManager;
  }

  function buy(PoolKey memory _key, address _token, uint256 _amount) external returns (uint256) {
    // Spending the pair asset: zeroForOne when the pair is currency0
    bool zeroForOne = Currency.unwrap(_key.currency1) == _token;
    return abi.decode(poolManager.unlock(abi.encode(_key, zeroForOne, _amount, msg.sender)), (uint256));
  }

  function sell(PoolKey memory _key, address _token, uint256 _amount) external returns (uint256) {
    bool zeroForOne = Currency.unwrap(_key.currency0) == _token;
    return abi.decode(poolManager.unlock(abi.encode(_key, zeroForOne, _amount, msg.sender)), (uint256));
  }

  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    require(msg.sender == address(poolManager), "pm");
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
    (Currency input, Currency output) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
    (int128 paid, int128 got) = zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
    poolManager.sync(input);
    IERC20(Currency.unwrap(input)).transferFrom(payer, address(poolManager), uint256(uint128(-paid)));
    poolManager.settle();
    uint256 out = uint256(uint128(got));
    poolManager.take(output, payer, out);
    return abi.encode(out);
  }
}

/// @dev Stands in for a smart contract account (a Universal Profile with an LSP1 delegate): its
///      receive hook writes storage, which a 2300-gas stipend could never pay for.
contract GasHungryReceiver {
  uint256 public received;

  receive() external payable {
    received += msg.value;
  }
}

/// @dev The two forks, the stack placed on each, and the helpers every launchpad and vault test uses.
abstract contract LaunchpadFixture is Test {
  using StateLibrary for IPoolManager;

  address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
  address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
  ICreateX constant CREATEX = ICreateX(0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed);

  uint64 constant BASE_SELECTOR = 10344971235874465080;
  uint64 constant ARB_SELECTOR = 3478487238524512106;

  address constant DEPLOYER = address(0xD1);
  address constant CREATOR = address(0xC1);
  address constant ALICE = address(0xA1);

  struct Net {
    uint256 fork;
    uint64 selector;
    uint64 remote;
    address poolManager;
    address positionManager;
    address router;
    address registry;
    address module;
    address rmn;
    HupLaunchpad factory;
  }

  Net base;
  Net arb;

  function setUp() public virtual {
    base = Net({
      fork: vm.createFork(vm.envString("BASE_RPC")),
      selector: BASE_SELECTOR,
      remote: ARB_SELECTOR,
      poolManager: 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408,
      positionManager: 0x4B2C77d209D3405F41a037Ec6c77F7F5b8e2ca80,
      router: 0xD3b06cEbF099CE7DA4AcCf578aaebFDBd6e88a93,
      registry: 0x736D0bBb318c1B27Ff686cd19804094E66250e17,
      module: 0x176ae8C6C11DD2c031B924CE1A0A43188035f3f6,
      rmn: 0x99360767a4705f68CcCb9533195B761648d6d807,
      factory: HupLaunchpad(address(0))
    });
    arb = Net({
      fork: vm.createFork(vm.envString("ARB_RPC")),
      selector: ARB_SELECTOR,
      remote: BASE_SELECTOR,
      poolManager: 0xFB3e0C6F74eB1a21CC1Da29aeC80D2Dfe6C9a317,
      positionManager: 0xAc631556d3d4019C95769033B5E719dD77124BAc,
      router: 0x2a9C5afB0d0e4BAb2BCdaE109EC4b0c4Be15a165,
      registry: 0x8126bE56454B628a88C17849B9ED99dd5a11Bd2f,
      module: 0xaD417c0611dBD225471D31F056b8B6beC1CBC153,
      rmn: 0x9527E2d01A3064ef6b50c1Da1C0cC523803BCFF2,
      factory: HupLaunchpad(address(0))
    });
    base.factory = _deployStack(base);
    arb.factory = _deployStack(arb);
  }

  // --- deployment ---

  function _create2(bytes32 _salt, bytes memory _initCode) internal returns (address deployed) {
    require(CREATE2_DEPLOYER.code.length > 0, "no CREATE2 deployer");
    // Already placed on the live testnet (by the console): reuse it, as the console does
    address predicted = address(
      uint160(uint256(keccak256(abi.encodePacked(hex"ff", CREATE2_DEPLOYER, _salt, keccak256(_initCode)))))
    );
    if (predicted.code.length > 0) return predicted;
    (bool ok, bytes memory ret) = CREATE2_DEPLOYER.call(abi.encodePacked(_salt, _initCode));
    require(ok && ret.length == 20, "create2");
    deployed = address(bytes20(ret));
  }

  /// @dev The same steps /admin/launchpad runs: Chainlink's token and pool code stores through the
  ///      canonical CREATE2 deployer, the factory through CreateX. Forge links HupLaunchpadCcip; it is
  ///      placed on each fork at its linked address, as the deploy page places it by CREATE2.
  function _deployStack(Net memory _chain) internal returns (HupLaunchpad) {
    uint64[] memory remotes = new uint64[](1);
    remotes[0] = _chain.remote;
    return _deployStack(_chain, remotes);
  }

  function _deployStack(Net memory _chain, uint64[] memory _remotes) internal returns (HupLaunchpad) {
    return _deployStack(_chain, _remotes, "ETH", _ethAssets(_remotes.length));
  }

  /// @dev Every chain native ETH, as Base and Arbitrum are.
  function _ethAssets(uint256 _count) internal pure returns (bytes32[] memory assets) {
    assets = new bytes32[](_count);
    for (uint256 i = 0; i < _count; i++) assets[i] = "ETH";
  }

  function _deployStack(Net memory _chain, uint64[] memory _remotes, bytes32 _localAsset, bytes32[] memory _remoteAssets)
    internal
    returns (HupLaunchpad)
  {
    vm.selectFork(_chain.fork);
    deployCodeTo("HupLaunchpadCcip.sol:HupLaunchpadCcip", address(HupLaunchpadCcip));

    address tokenStore = _store(vm.parseBytes(vm.trim(vm.readFile("vendor/ccip-2.0.0/cross_chain_token.bin"))));
    address poolStore = _store(vm.parseBytes(vm.trim(vm.readFile("vendor/ccip-2.0.0/burn_mint_token_pool.bin"))));

    bytes32 salt = _factorySalt();

    IHupLaunchpad.Config memory config = IHupLaunchpad.Config({
      protocolRecipient: DEPLOYER,
      poolManager: _chain.poolManager,
      positionManager: _chain.positionManager,
      permit2: PERMIT2,
      ccipRouter: _chain.router,
      rmnProxy: _chain.rmn,
      tokenAdminRegistry: _chain.registry,
      registryModule: _chain.module,
      tokenCode: tokenStore,
      poolCode: poolStore,
      localSelector: _chain.selector,
      localNativeAsset: _localAsset,
      remoteSelectors: _remotes,
      remoteNativeAssets: _remoteAssets,
      admin: DEPLOYER,
      settings: _settings()
    });

    vm.prank(DEPLOYER);
    return HupLaunchpad(CREATEX.deployCreate3(salt, abi.encodePacked(type(HupLaunchpad).creationCode, abi.encode(config))));
  }

  /// @dev The factory's CreateX salt, as lib/launchpad/protocol.js finds it: permissioned and the
  ///      same on every chain (the deployer, 0x00, seven bytes of the label's hash), then the first
  ///      counter whose CREATE3 address carries exactly Uniswap's beforeInitialize flag, since the
  ///      factory is its launch pools' hook.
  function _factorySalt() internal pure returns (bytes32 salt) {
    bytes32 proxyHash = keccak256(hex"67363d3d37363d34f03d5260086018f3");
    bytes7 label = bytes7(keccak256("hup-launchpad-5"));
    // Each try's scratch memory is handed back, or the search runs out of memory long before a match
    uint256 scratch;
    assembly ("memory-safe") {
      scratch := mload(0x40)
    }
    for (uint32 n = 0; n < 1_000_000; n++) {
      salt = bytes32(abi.encodePacked(DEPLOYER, bytes1(0x00), label, n));
      bytes32 guarded = keccak256(abi.encodePacked(bytes32(uint256(uint160(DEPLOYER))), salt));
      address proxy = address(uint160(uint256(keccak256(abi.encodePacked(hex"ff", address(CREATEX), guarded, proxyHash)))));
      address factory = address(uint160(uint256(keccak256(abi.encodePacked(hex"d694", proxy, hex"01")))));
      if (uint160(factory) & Hooks.ALL_HOOK_MASK == Hooks.BEFORE_INITIALIZE_FLAG) return salt;
      assembly ("memory-safe") {
        mstore(0x40, scratch)
      }
    }
    revert("no hook-flagged salt");
  }

  /// @dev Hup's settings: 1B supply, the 1% tier, 20% to the protocol, an opening-buy cap of 1% of
  ///      each chain's market, 5% and 1% hourly CCIP buckets, and as fast finality
  ///      either CCIP 2.0's `safe` head or at least 10 blocks.
  function _settings() internal pure returns (IHupLaunchpad.Settings memory) {
    return IHupLaunchpad.Settings({
      supplyUnit: 1_000_000_000 ether,
      launchFee: 10_000,
      tickSpacing: 200,
      protocolShareBps: 2_000,
      maxOpeningBuyBps: 100,
      launchWindowSeconds: 1 days,
      rateLimitBps: 1_000,
      fastRateLimitBps: 300,
      rateLimitRefillSeconds: 3_600,
      allowedFinality: 0x0001000a
    });
  }

  /// @dev A code store: init code returning a zero byte followed by the data.
  function _store(bytes memory _data) internal returns (address) {
    bytes memory stored = abi.encodePacked(hex"00", _data);
    return _create2(bytes32(0), abi.encodePacked(hex"61", uint16(stored.length), hex"3d81600a3d39f3", stored));
  }

  function _inUse(Net memory _chain, address _token) internal returns (uint256) {
    vm.selectFork(_chain.fork);
    return IERC20(_token).totalSupply();
  }

  function _params(uint16 _baseBps, bytes32 _nonce) internal view returns (IHupLaunchpad.LaunchParams memory p) {
    p.name = "Launch Test";
    p.symbol = "RLY";
    // Ascending selectors: Arbitrum Sepolia's is the smaller
    p.chainSelectors = new uint64[](2);
    p.chainSelectors[0] = ARB_SELECTOR;
    p.chainSelectors[1] = BASE_SELECTOR;
    // ETH on both chains, 1 ETH for the whole supply
    p.quotes = new address[](2);
    p.openingValues = new uint128[](2);
    p.openingValues[0] = 1 ether;
    p.openingValues[1] = 1 ether;
    p.shareBps = new uint16[](2);
    p.shareBps[0] = 10_000 - _baseBps;
    p.shareBps[1] = _baseBps;
    p.supplyMode = 0; // SUPPLY_SPLIT
    // Half a day left in the window: open now, on either fork
    p.launchBy = uint64(block.timestamp + 12 hours);
    p.nonce = _nonce;
  }

  /// @dev 1B on every chain's market: no share table, 2B worldwide on these two chains.
  function _perChainParams(bytes32 _nonce) internal view returns (IHupLaunchpad.LaunchParams memory p) {
    p = _params(5_000, _nonce);
    p.shareBps = new uint16[](0);
    p.supplyMode = 1; // SUPPLY_PER_CHAIN
  }

  function _launch(Net memory _chain, IHupLaunchpad.LaunchParams memory _p, uint256 _openingBuy)
    internal
    returns (address token)
  {
    vm.selectFork(_chain.fork);
    vm.deal(CREATOR, 10 ether);
    vm.prank(CREATOR);
    token = _chain.factory.launch{value: _openingBuy}(_p, address(0), _openingBuy);
  }

  /// @dev A launch's pool key on one chain, from the pair the factory recorded for it.
  function _poolKey(Net memory _chain, address _token) internal view returns (PoolKey memory) {
    address quote = _chain.factory.getLaunch(_token).quote;
    bool tokenFirst = _token < quote;
    return PoolKey({
      currency0: Currency.wrap(tokenFirst ? _token : quote),
      currency1: Currency.wrap(tokenFirst ? quote : _token),
      fee: _chain.factory.launchFee(),
      tickSpacing: _chain.factory.tickSpacing(),
      hooks: IHooks(address(_chain.factory))
    });
  }

  function _sqrtPrice(Net memory _chain, address _token) internal view returns (uint160 sqrtPriceX96) {
    PoolKey memory key = _poolKey(_chain, _token);
    (sqrtPriceX96,,,) = IPoolManager(_chain.poolManager).getSlot0(key.toId());
  }

  function _buy(Net memory _chain, address _token, address _buyer, uint256 _value) internal returns (uint256 out) {
    vm.selectFork(_chain.fork);
    Swapper swapper = new Swapper(IPoolManager(_chain.poolManager));
    // Read before the prank, which the next external call would otherwise consume
    PoolKey memory key = _poolKey(_chain, _token);
    vm.deal(_buyer, _value);
    vm.prank(_buyer);
    out = swapper.buy{value: _value}(key);
  }
}

contract HupLaunchpadTest is LaunchpadFixture {
  // --- tests ---

  function test_SettingsAreTheDeployments() public {
    vm.selectFork(base.fork);
    HupLaunchpad f = base.factory;
    assertEq(f.supplyUnit(), 1_000_000_000 ether);
    assertEq(f.launchFee(), 10_000);
    assertEq(f.tickSpacing(), 200);
    assertEq(f.protocolShareBps(), 2_000);
    assertEq(f.locker().protocolShareBps(), 2_000, "the locker's share");
    assertEq(f.maxOpeningBuyBps(), 100);
    assertEq(f.rateLimitBps(), 1_000);
    assertEq(f.fastRateLimitBps(), 300);
    assertEq(f.rateLimitRefillSeconds(), 3_600);
    assertEq(f.allowedFinality(), bytes4(0x0001000a));
    assertEq(f.launchWindowSeconds(), 1 days);
  }

  function test_RejectsBadSettingsAndUnpinnedCode() public {
    vm.selectFork(base.fork);
    uint64[] memory remotes = new uint64[](1);
    remotes[0] = ARB_SELECTOR;
    IHupLaunchpad.Config memory config = IHupLaunchpad.Config({
      protocolRecipient: DEPLOYER,
      poolManager: base.poolManager,
      positionManager: base.positionManager,
      permit2: PERMIT2,
      ccipRouter: base.router,
      rmnProxy: base.rmn,
      tokenAdminRegistry: base.registry,
      registryModule: base.module,
      tokenCode: base.factory.tokenCode(),
      poolCode: base.factory.poolCode(),
      localSelector: BASE_SELECTOR,
      localNativeAsset: "ETH",
      remoteSelectors: remotes,
      remoteNativeAssets: _ethAssets(1),
      admin: DEPLOYER,
      settings: _settings()
    });

    // Any code store but Chainlink's published builds is refused
    config.tokenCode = base.factory.poolCode();
    vm.expectRevert(IHupLaunchpad.InvalidCode.selector);
    new HupLaunchpad(config);
    config.tokenCode = base.factory.tokenCode();

    // Each case its own copy: memory structs share one reference
    IHupLaunchpad.Settings[10] memory bad = [
      _settings(), _settings(), _settings(), _settings(), _settings(), _settings(), _settings(), _settings(), _settings(),
      _settings()
    ];
    bad[0].supplyUnit = 0;
    bad[1].tickSpacing = 0;
    // The opening buy must leave some curve, or it could strand unspent input
    bad[2].maxOpeningBuyBps = 10_000;
    bad[3].rateLimitBps = 0;
    bad[4].rateLimitRefillSeconds = 0;
    bad[5].launchWindowSeconds = 0;
    // A supply past uint96 could truncate in the uint128 amounts Uniswap and CCIP take
    bad[6].supplyUnit = uint256(type(uint96).max) + 1;
    // Past Uniswap's highest static fee, and the dynamic-fee flag the factory would never set
    bad[7].launchFee = 1_000_001;
    bad[8].launchFee = 0x800000;
    // A bucket too small to refill each second would never reopen once drained
    bad[9].supplyUnit = 100_000;
    for (uint256 i = 0; i < bad.length; i++) {
      config.settings = bad[i];
      vm.expectRevert(IHupLaunchpad.InvalidConfig.selector);
      new HupLaunchpad(config);
    }
  }

  function test_FactoryAndLockerShareAddresses() public {
    vm.selectFork(base.fork);
    address baseFactory = address(base.factory);
    address baseLocker = address(base.factory.locker());
    vm.selectFork(arb.fork);
    assertEq(address(arb.factory), baseFactory, "factory");
    assertEq(address(arb.factory.locker()), baseLocker, "locker");
  }

  function test_LaunchLandsAtSameAddressesOnBothChains() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(1)));

    vm.selectFork(base.fork);
    (address cell, address predictedToken, address predictedPool) = base.factory.predict(CREATOR, p);

    address baseToken = _launch(base, p, 0);
    address arbToken = _launch(arb, p, 0);

    assertEq(baseToken, predictedToken, "predicted token");
    assertEq(arbToken, baseToken, "token address");

    vm.selectFork(base.fork);
    IHupLaunchpad.Launch memory baseLaunch = base.factory.getLaunch(baseToken);
    vm.selectFork(arb.fork);
    IHupLaunchpad.Launch memory arbLaunch = arb.factory.getLaunch(arbToken);
    assertEq(baseLaunch.pool, predictedPool, "predicted pool");
    assertEq(arbLaunch.pool, baseLaunch.pool, "pool address");
    assertEq(arbLaunch.cell, cell, "cell");
  }

  function test_LaunchWiresCcipAndLocksTheCurve() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(2))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);

    // CCIP: factory is administrator, pool registered, lane to Arbitrum open, cell owns the pool
    TokenAdminRegistry.TokenConfig memory cfg = TokenAdminRegistry(base.registry).getTokenConfig(token);
    assertEq(cfg.administrator, address(base.factory), "administrator");
    assertEq(cfg.tokenPool, l.pool, "registered pool");
    assertTrue(BurnMintTokenPool(l.pool).isSupportedChain(ARB_SELECTOR), "lane");
    assertEq(BurnMintTokenPool(l.pool).owner(), l.cell, "pool owner");
    assertEq(BurnMintTokenPool(l.pool).typeAndVersion(), "BurnMintTokenPool 2.0.0");

    // The coin is Chainlink's CrossChainToken: the pool is its only minter and burner, the factory
    // its CCIP admin, nobody holds a role that could change that, and it is capped worldwide
    CrossChainToken t = CrossChainToken(token);
    assertEq(t.typeAndVersion(), "CrossChainToken 2.0.0");
    assertTrue(t.hasRole(t.MINTER_ROLE(), l.pool) && t.hasRole(t.BURNER_ROLE(), l.pool), "the pool mints and burns");
    assertFalse(t.hasRole(t.BURN_MINT_ADMIN_ROLE(), address(base.factory)), "role admin renounced");
    assertEq(t.defaultAdmin(), address(0xdEaD), "no usable admin");
    assertEq(t.getCCIPAdmin(), address(base.factory), "CCIP admin");
    assertEq(t.maxSupply(), l.totalSupply, "capped at the worldwide supply");

    // Supply: only this chain's half is minted, all of it for the curve
    assertEq(IERC20(token).totalSupply(), 500_000_000 ether, "this chain's share");
    assertEq(IERC20(token).balanceOf(address(base.factory)), 0, "factory holds nothing");
    assertGt(IERC20(token).balanceOf(base.poolManager), 499_999_999 ether, "in the pool");
    assertEq(IERC721(base.positionManager).ownerOf(l.positionTokenId), address(base.factory.locker()), "locked");
  }

  function test_OnlyThePoolMintsAndBurns() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(3))), 0.004 ether);
    address pool = base.factory.getLaunch(token).pool;
    CrossChainToken t = CrossChainToken(token);
    assertTrue(t.supportsInterface(type(IBurnMintERC20).interfaceId), "IBurnMintERC20");

    // Nobody else: not the creator, the factory or the cell
    address[3] memory others = [CREATOR, address(base.factory), base.factory.getLaunch(token).cell];
    for (uint256 i = 0; i < others.length; i++) {
      vm.startPrank(others[i]);
      vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, others[i], t.MINTER_ROLE()));
      t.mint(others[i], 1);
      vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, others[i], t.BURNER_ROLE()));
      t.burn(1);
      vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, others[i], t.BURNER_ROLE()));
      t.burnFrom(CREATOR, 1);
      // And nobody can hand the roles to anyone
      vm.expectRevert();
      t.grantMintAndBurnRoles(others[i]);
      vm.stopPrank();
    }

    uint256 supply = t.totalSupply();
    vm.startPrank(pool);
    t.mint(pool, 5);
    t.burn(3);
    vm.stopPrank();
    assertEq(t.totalSupply(), supply + 2, "the pool mints and burns");

    // burnFrom still needs the holder's allowance to the pool
    vm.prank(pool);
    vm.expectRevert();
    t.burnFrom(CREATOR, 1);

    // Never past the worldwide supply, even for the pool
    uint256 cap = t.maxSupply();
    vm.prank(pool);
    vm.expectRevert();
    t.mint(pool, cap);
  }

  function test_AdvancedSplitKeepsAddressesAndOpeningPrice() public {
    IHupLaunchpad.LaunchParams memory p = _params(7_000, bytes32(uint256(4)));
    address baseToken = _launch(base, p, 0);
    address arbToken = _launch(arb, p, 0);
    assertEq(arbToken, baseToken, "token address");

    vm.selectFork(base.fork);
    assertEq(IERC20(baseToken).totalSupply(), 700_000_000 ether, "base minted 70%");
    uint160 basePrice = _sqrtPrice(base, baseToken);
    vm.selectFork(arb.fork);
    assertEq(IERC20(arbToken).totalSupply(), 300_000_000 ether, "arb minted 30%");
    assertEq(_sqrtPrice(arb, arbToken), basePrice, "opening price");
    assertEq(_inUse(base, baseToken) + _inUse(arb, arbToken), 1_000_000_000 ether, "1B worldwide");
  }

  function test_DifferentParamsOrCreatorLandElsewhere() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(5)));
    vm.selectFork(base.fork);
    (, address token,) = base.factory.predict(CREATOR, p);
    (, address otherCreator,) = base.factory.predict(ALICE, p);
    p.shareBps[0] = 4_000;
    p.shareBps[1] = 6_000;
    (, address otherSplit,) = base.factory.predict(CREATOR, p);
    assertTrue(token != otherCreator, "creator binds the address");
    assertTrue(token != otherSplit, "split binds the address");
  }

  function test_RejectsBadChainTables() public {
    vm.selectFork(base.fork);
    vm.deal(CREATOR, 1 ether);

    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(6)));
    p.shareBps[1] = 4_000;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidShareBps.selector);
    base.factory.launch(p, address(0), 0);

    p = _params(5_000, bytes32(uint256(6)));
    (p.chainSelectors[0], p.chainSelectors[1]) = (p.chainSelectors[1], p.chainSelectors[0]);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    p = _params(5_000, bytes32(uint256(6)));
    p.chainSelectors[0] = 16015286601757825753; // Ethereum Sepolia, not a chain of this factory
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    p = _params(5_000, bytes32(uint256(6)));
    vm.prank(CREATOR);
    vm.expectRevert(abi.encodeWithSelector(IHupLaunchpad.InvalidPayment.selector, 1, 0));
    base.factory.launch{value: 1}(p, address(0), 0);
  }

  function test_RelaunchingTheSameParamsReverts() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(7)));
    _launch(base, p, 0);
    vm.prank(CREATOR);
    vm.expectRevert();
    base.factory.launch(p, address(0), 0);
  }

  function test_EveryChainLaunchesInsideOneWindow() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(12)));

    // Not before the window opens
    vm.selectFork(base.fork);
    IHupLaunchpad.LaunchParams memory early = _params(5_000, bytes32(uint256(13)));
    early.launchBy = uint64(block.timestamp + 1 days + 1);
    vm.prank(CREATOR);
    vm.expectRevert(abi.encodeWithSelector(IHupLaunchpad.LaunchNotOpen.selector, uint64(block.timestamp + 1)));
    base.factory.launch(early, address(0), 0);

    // One chain inside it, then the other a day later: the window has closed, and the coin
    // stays on the one chain for good
    _launch(base, p, 0);
    vm.selectFork(arb.fork);
    vm.warp(p.launchBy + 1);
    vm.deal(CREATOR, 1 ether);
    vm.prank(CREATOR);
    vm.expectRevert(abi.encodeWithSelector(IHupLaunchpad.LaunchClosed.selector, p.launchBy));
    arb.factory.launch(p, address(0), 0);
  }

  function test_OpeningBuyGoesToTheCreator() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(8))), 0.004 ether);
    assertGt(IERC20(token).balanceOf(CREATOR), 0, "creator bought");
  }

  // --- untaxed trading ---


  function test_OpeningBlockBuyIsUntaxed() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(41))), 0);

    uint256 supply = IERC20(token).totalSupply();
    uint256 out = _buy(base, token, ALICE, 0.01 ether);
    assertGt(out, 0, "bought");
    assertEq(IERC20(token).balanceOf(ALICE), out, "alice keeps the whole buy");
    assertEq(IERC20(token).totalSupply(), supply, "nothing burned");
  }

  function test_SellsAndTransfersAreUntaxed() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(43))), 0);
    uint256 held = _buy(base, token, ALICE, 0.01 ether) / 2;

    // A wallet transfer at launch is untaxed
    address bob = address(0xB0B);
    vm.prank(ALICE);
    IERC20(token).transfer(bob, held / 2);
    assertEq(IERC20(token).balanceOf(bob), held / 2, "transfer untaxed");

    // So is a sell: the PoolManager receives every token sent
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    uint256 managerBefore = IERC20(token).balanceOf(base.poolManager);
    uint256 selling = IERC20(token).balanceOf(ALICE);
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), selling);
    swapper.sell(_poolKey(base, token), selling);
    vm.stopPrank();
    assertEq(IERC20(token).balanceOf(base.poolManager), managerBefore + selling, "sell untaxed");
  }

  function test_LockerCollectsFeesUntaxed() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(44))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    HupLaunchpadLocker locker = base.factory.locker();

    // Sell into the curve so the position earns token-side fees, then collect
    uint256 held = _buy(base, token, ALICE, 0.1 ether) / 2;
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), held);
    swapper.sell(_poolKey(base, token), held);
    vm.stopPrank();

    uint256 supply = IERC20(token).totalSupply();
    locker.collect(l.positionTokenId);
    // Sell fees are credited, never burned
    assertEq(IERC20(token).totalSupply(), supply, "collect untaxed");
  }

  function test_OpeningBuyIsCapped() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(45))), 0.0045 ether);
    // About 0.9% of this chain's 500M market at the opening price, under its 1% cap
    assertGt(IERC20(token).balanceOf(CREATOR), 4_200_000 ether, "bought");

    vm.selectFork(base.fork);
    vm.deal(CREATOR, 1 ether);
    vm.prank(CREATOR);
    vm.expectPartialRevert(IHupLaunchpad.OpeningBuyTooLarge.selector);
    base.factory.launch{value: 0.05 ether}(_params(5_000, bytes32(uint256(46))), address(0), 0.05 ether);
  }

  function test_BuyingMovesOnlyThatChainsPrice() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(9)));
    address token = _launch(base, p, 0);
    _launch(arb, p, 0);

    vm.selectFork(arb.fork);
    uint160 arbPrice = _sqrtPrice(arb, token);

    vm.selectFork(base.fork);
    uint160 before = _sqrtPrice(base, token);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, token);
    vm.deal(ALICE, 1 ether);
    vm.prank(ALICE);
    uint256 bought = swapper.buy{value: 0.1 ether}(key);
    assertGt(bought, 0, "bought");
    assertEq(IERC20(token).balanceOf(ALICE), bought, "alice holds");
    // Token is currency1, so tokens per ETH falls as the token gets dearer
    assertLt(_sqrtPrice(base, token), before, "base price rose");

    vm.selectFork(arb.fork);
    assertEq(_sqrtPrice(arb, token), arbPrice, "arb untouched");

    // And sells back for less than was paid: two 1% fees and the curve
    vm.selectFork(base.fork);
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), bought);
    uint256 ethBack = swapper.sell(key, bought);
    vm.stopPrank();
    assertLt(ethBack, 0.1 ether, "round trip costs fees");
    assertGt(ethBack, 0.097 ether, "about two percent");
  }

  function test_LockerSplitsBuyFees() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(10))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    HupLaunchpadLocker locker = base.factory.locker();

    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, token);
    vm.deal(ALICE, 2 ether);
    vm.prank(ALICE);
    swapper.buy{value: 1 ether}(key);

    locker.collect(l.positionTokenId);
    // 1% of 1 ETH in fees: 80% creator, 20% protocol
    assertApproxEqRel(locker.claimable(CREATOR, address(0)), 0.008 ether, 0.01e18, "creator share");
    assertApproxEqRel(locker.claimable(DEPLOYER, address(0)), 0.002 ether, 0.01e18, "protocol share");
  }

  /// @dev Buys 0.1 ETH of the coin as ALICE and sells it all back, so the position holds fees on
  ///      both sides. Returns the tokens sold.
  function _roundTrip(address _token) internal returns (uint256 sold) {
    sold = _buy(base, _token, ALICE, 0.1 ether);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, _token);
    vm.startPrank(ALICE);
    IERC20(_token).approve(address(swapper), sold);
    swapper.sell(key, sold);
    vm.stopPrank();
  }

  function test_LockerSplitsSellFees() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(47))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    HupLaunchpadLocker locker = base.factory.locker();

    uint256 sold = _roundTrip(token);
    locker.collect(l.positionTokenId);

    // Sells pay 1% in the token: the creator earns 80% of it, the protocol 20%
    uint256 fee = sold / 100;
    assertApproxEqRel(locker.claimable(CREATOR, token), (fee * 8) / 10, 0.01e18, "creator token share");
    assertApproxEqRel(locker.claimable(DEPLOYER, token), (fee * 2) / 10, 0.01e18, "protocol token share");
    assertEq(IERC20(token).balanceOf(address(locker)), locker.claimable(CREATOR, token) + locker.claimable(DEPLOYER, token), "all credited");
  }

  function test_ClaimAsNativeSellsTokenFeesToASmartAccount() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(48))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    HupLaunchpadLocker locker = base.factory.locker();
    _roundTrip(token);

    GasHungryReceiver account = new GasHungryReceiver();
    locker.collect(l.positionTokenId);
    uint256 ethOwed = locker.claimable(CREATOR, address(0));
    assertGt(locker.claimable(CREATOR, token), 0, "token fees owed");

    vm.prank(CREATOR);
    uint256 received = locker.claimAsNative(l.positionTokenId, address(account), 1);

    assertGt(received, 0, "sold for ETH");
    assertEq(account.received(), received, "paid with full gas");
    assertEq(locker.claimable(CREATOR, token), 0, "token fees spent");
    assertEq(locker.claimable(CREATOR, address(0)), ethOwed, "ETH fees untouched");
    assertGt(locker.claimable(DEPLOYER, token), 0, "protocol keeps its own");
  }

  function test_ClaimAsNativeHonoursTheMinimum() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(49))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    HupLaunchpadLocker locker = base.factory.locker();
    _roundTrip(token);

    vm.prank(CREATOR);
    vm.expectPartialRevert(IHupLaunchpadLocker.InsufficientOutput.selector);
    locker.claimAsNative(l.positionTokenId, CREATOR, 1 ether);

    vm.prank(ALICE);
    vm.expectRevert(IHupLaunchpadLocker.NothingToClaim.selector);
    locker.claimAsNative(l.positionTokenId, ALICE, 0);
  }

  function test_LockerCallbackIsPoolManagerOnly() public {
    vm.selectFork(base.fork);
    HupLaunchpadLocker locker = base.factory.locker();
    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.unlockCallback("");
  }

  function test_CcipSendBurnsOnSourceAndMintsOnDestination() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(11)));
    address token = _launch(base, p, 0.004 ether);
    _launch(arb, p, 0);

    // Source: a real ccipSend through Base Sepolia's router, OnRamp and the published pool
    vm.selectFork(base.fork);
    address pool = base.factory.getLaunch(token).pool;
    uint256 amount = IERC20(token).balanceOf(CREATOR);
    uint256 baseBefore = _inUse(base, token);
    uint256 arbBefore = _inUse(arb, token);
    uint256 inUseBefore = _inUse(base, token) + _inUse(arb, token);
    vm.selectFork(base.fork);

    ICcipRouter.EVMTokenAmount[] memory amounts = new ICcipRouter.EVMTokenAmount[](1);
    amounts[0] = ICcipRouter.EVMTokenAmount({token: token, amount: amount});
    ICcipRouter.EVM2AnyMessage memory message = ICcipRouter.EVM2AnyMessage({
      receiver: abi.encode(CREATOR),
      data: "",
      tokenAmounts: amounts,
      feeToken: address(0),
      extraArgs: ""
    });
    uint256 fee = ICcipRouter(base.router).getFee(ARB_SELECTOR, message);
    vm.startPrank(CREATOR);
    IERC20(token).approve(base.router, amount);
    ICcipRouter(base.router).ccipSend{value: fee}(ARB_SELECTOR, message);
    vm.stopPrank();
    assertEq(IERC20(token).totalSupply(), baseBefore - amount, "burned at source");
    assertEq(IERC20(token).balanceOf(pool), 0, "nothing held by the pool");

    // Destination: Arbitrum Sepolia's own OffRamp for Base calls the pool, which must accept the
    // same-address source pool. Delivery itself is simulated; only a real testnet run proves it.
    vm.selectFork(arb.fork);
    address offRamp;
    ICcipRouter.OffRamp[] memory ramps = ICcipRouter(arb.router).getOffRamps();
    for (uint256 i = 0; i < ramps.length; i++) {
      if (ramps[i].sourceChainSelector == BASE_SELECTOR) offRamp = ramps[i].offRamp;
    }
    require(offRamp != address(0), "no Base OffRamp on Arbitrum Sepolia");

    vm.prank(offRamp);
    IReleasePool(pool).releaseOrMint(
      IReleasePool.ReleaseOrMintInV1({
        originalSender: abi.encode(CREATOR),
        remoteChainSelector: BASE_SELECTOR,
        receiver: CREATOR,
        sourceDenominatedAmount: amount,
        localToken: token,
        sourcePoolAddress: abi.encode(pool),
        sourcePoolData: abi.encode(uint256(18)),
        offchainTokenData: ""
      })
    );
    assertEq(IERC20(token).balanceOf(CREATOR), amount, "minted at destination");
    assertEq(IERC20(token).totalSupply(), arbBefore + amount, "arb supply grew by the transfer");
    assertEq(_inUse(base, token) + _inUse(arb, token), inUseBefore, "in use worldwide unchanged");
    vm.selectFork(arb.fork);

    // A pool at any other address is refused
    vm.prank(offRamp);
    vm.expectRevert();
    IReleasePool(pool).releaseOrMint(
      IReleasePool.ReleaseOrMintInV1({
        originalSender: abi.encode(CREATOR),
        remoteChainSelector: BASE_SELECTOR,
        receiver: CREATOR,
        sourceDenominatedAmount: amount,
        localToken: token,
        sourcePoolAddress: abi.encode(address(0xBAD)),
        sourcePoolData: abi.encode(uint256(18)),
        offchainTokenData: ""
      })
    );
  }

  // --- chains: each coin lists its own, the admin adds more ---

  uint64 constant ETH_SELECTOR = 5009297550715157269;

  /// @dev A coin on this chain alone: one row, the whole supply here, a pool with no remotes.
  function _soloParams(bytes32 _nonce) internal view returns (IHupLaunchpad.LaunchParams memory p) {
    p = _params(5_000, _nonce);
    p.chainSelectors = new uint64[](1);
    p.chainSelectors[0] = BASE_SELECTOR;
    p.quotes = new address[](1);
    p.openingValues = new uint128[](1);
    p.openingValues[0] = 1 ether;
    p.shareBps = new uint16[](1);
    p.shareBps[0] = 10_000;
  }

  function test_ACoinListsOnlyTheChainsItPicks() public {
    address token = _launch(base, _soloParams(bytes32(uint256(90))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    assertEq(l.localSupply, 1_000_000_000 ether, "the whole supply on its one chain");
    assertEq(BurnMintTokenPool(l.pool).getSupportedChains().length, 0, "connected to no other chain");

    // A two-chain coin is connected to its other chain
    address both = _launch(base, _params(5_000, bytes32(uint256(91))), 0);
    uint64[] memory remotes = BurnMintTokenPool(base.factory.getLaunch(both).pool).getSupportedChains();
    assertEq(remotes.length, 1);
    assertEq(remotes[0], ARB_SELECTOR, "its other chain");
  }

  function test_TheChainTableMustNameThisChainAndListedChainsInOrder() public {
    vm.selectFork(base.fork);
    vm.deal(CREATOR, 1 ether);

    // Not this chain
    IHupLaunchpad.LaunchParams memory p = _soloParams(bytes32(uint256(92)));
    p.chainSelectors[0] = ARB_SELECTOR;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    // A chain the factory does not list
    p = _params(5_000, bytes32(uint256(93)));
    p.chainSelectors[0] = ETH_SELECTOR;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    // Out of order
    p = _params(5_000, bytes32(uint256(94)));
    (p.chainSelectors[0], p.chainSelectors[1]) = (BASE_SELECTOR, ARB_SELECTOR);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);
  }

  function test_TheAdminAddsChainsForNewCoinsOnly() public {
    address before = _launch(base, _params(5_000, bytes32(uint256(95))), 0);
    address beforePool = base.factory.getLaunch(before).pool;

    vm.selectFork(base.fork);
    vm.prank(ALICE);
    vm.expectRevert(IHupLaunchpad.Unauthorized.selector);
    base.factory.addChain(ETH_SELECTOR, "ETH");

    vm.prank(DEPLOYER);
    vm.expectEmit(true, false, false, true, address(base.factory));
    emit IHupLaunchpad.ChainAdded(ETH_SELECTOR, "ETH");
    base.factory.addChain(ETH_SELECTOR, "ETH");
    assertTrue(base.factory.isRemoteSelector(ETH_SELECTOR));
    assertEq(base.factory.nativeAssetOf(ETH_SELECTOR), bytes32("ETH"));
    assertEq(base.factory.remoteSelectors().length, 2);

    // Add-only, and never this chain
    vm.startPrank(DEPLOYER);
    vm.expectRevert(abi.encodeWithSelector(IHupLaunchpad.ChainAlreadyListed.selector, ETH_SELECTOR));
    base.factory.addChain(ETH_SELECTOR, "ETH");
    vm.expectRevert(IHupLaunchpad.InvalidConfig.selector);
    base.factory.addChain(BASE_SELECTOR, "ETH");
    // Every chain names its native coin
    vm.expectRevert(IHupLaunchpad.InvalidConfig.selector);
    base.factory.addChain(AVAX_SELECTOR, bytes32(0));
    vm.stopPrank();

    // A new coin may list the added chain; its pool connects to it
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(96)));
    (p.chainSelectors[0], p.chainSelectors[1]) = (ETH_SELECTOR, BASE_SELECTOR);
    address added = _launch(base, p, 0);
    uint64[] memory remotes = BurnMintTokenPool(base.factory.getLaunch(added).pool).getSupportedChains();
    assertEq(remotes.length, 1);
    assertEq(remotes[0], ETH_SELECTOR, "connected to the added chain");

    // The coin launched before keeps exactly its own chains
    remotes = BurnMintTokenPool(beforePool).getSupportedChains();
    assertEq(remotes.length, 1);
    assertEq(remotes[0], ARB_SELECTOR, "unchanged");
  }

  function test_TheAdminHandsOverInTwoStepsAndCanRenounce() public {
    vm.selectFork(base.fork);
    HupLaunchpad f = base.factory;
    assertEq(f.admin(), DEPLOYER);

    vm.prank(DEPLOYER);
    f.transferAdmin(ALICE);
    assertEq(f.admin(), DEPLOYER, "unchanged until accepted");
    vm.prank(BOB_ADMIN);
    vm.expectRevert(IHupLaunchpad.Unauthorized.selector);
    f.acceptAdmin();
    vm.prank(ALICE);
    f.acceptAdmin();
    assertEq(f.admin(), ALICE);
    assertEq(f.pendingAdmin(), address(0));

    vm.prank(ALICE);
    f.renounceAdmin();
    assertEq(f.admin(), address(0));
    vm.prank(ALICE);
    vm.expectRevert(IHupLaunchpad.Unauthorized.selector);
    f.addChain(ETH_SELECTOR, "ETH");
  }

  address constant BOB_ADMIN = address(0xB0B0);

  // --- supply modes: 1B divided, or 1B on every chain ---

  function test_SplitLaunchStillHasOneBillionWorldwide() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(31))), 0);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    assertEq(l.totalSupply, 1_000_000_000 ether, "recorded worldwide supply");
    assertEq(l.localSupply, 500_000_000 ether, "half on this market");
    assertEq(IERC20(token).totalSupply(), 500_000_000 ether, "minted here");
  }

  function test_PerChainPutsOneBillionOnEveryMarket() public {
    IHupLaunchpad.LaunchParams memory p = _perChainParams(bytes32(uint256(32)));
    vm.selectFork(base.fork);
    (, address predicted,) = base.factory.predict(CREATOR, p);
    assertEq(base.factory.totalSupplyOf(p), 2_000_000_000 ether, "2B on two chains");

    address baseToken = _launch(base, p, 0);
    address arbToken = _launch(arb, p, 0);
    assertEq(baseToken, predicted, "predicted token");
    assertEq(arbToken, baseToken, "same address on both chains");

    vm.selectFork(base.fork);
    IHupLaunchpad.Launch memory bl = base.factory.getLaunch(baseToken);
    uint160 basePrice = _sqrtPrice(base, baseToken);
    assertEq(bl.localSupply, 1_000_000_000 ether, "base market 1B");
    assertEq(bl.totalSupply, 2_000_000_000 ether, "base records 2B");
    assertEq(IERC20(baseToken).totalSupply(), 1_000_000_000 ether, "base minted 1B");
    assertGt(IERC20(baseToken).balanceOf(base.poolManager), 999_999_999 ether, "base curve");

    vm.selectFork(arb.fork);
    IHupLaunchpad.Launch memory al = arb.factory.getLaunch(arbToken);
    assertEq(al.localSupply, 1_000_000_000 ether, "arb market 1B");
    assertEq(IERC20(arbToken).totalSupply(), 1_000_000_000 ether, "arb minted 1B");
    assertEq(_sqrtPrice(arb, arbToken), basePrice, "same opening price");
    assertEq(_inUse(base, baseToken) + _inUse(arb, arbToken), 2_000_000_000 ether, "2B in use");
  }

  function test_PerChainOpensAtHalfTheSplitPriceForTheSameValue() public {
    // The opening value prices the whole worldwide supply, so twice the supply is half the price
    address split = _launch(base, _params(5_000, bytes32(uint256(33))), 0);
    address perChain = _launch(base, _perChainParams(bytes32(uint256(33))), 0);
    vm.selectFork(base.fork);
    uint256 splitSqrt = _sqrtPrice(base, split);
    uint256 perChainSqrt = _sqrtPrice(base, perChain);
    // sqrtPrice is sqrt(tokens per wei): twice the tokens per wei is sqrt(2) times the sqrt price
    assertApproxEqRel(perChainSqrt * 1e18 / splitSqrt, 1_414213562373095048, 1e12, "twice the tokens per wei");
  }

  function test_PerChainRateLimitsScaleWithItsSupply() public {
    address token = _launch(base, _perChainParams(bytes32(uint256(34))), 0);
    address pool = base.factory.getLaunch(token).pool;
    (IFastPool.TokenBucket memory slowOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, false);
    (IFastPool.TokenBucket memory fastOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, true);
    assertEq(slowOut.capacity, 200_000_000 ether, "10% of 2B");
    assertEq(fastOut.capacity, 60_000_000 ether, "3% of 2B");
  }

  function test_PerChainArrivalMints() public {
    IHupLaunchpad.LaunchParams memory p = _perChainParams(bytes32(uint256(35)));
    address token = _launch(base, p, 0);
    _launch(arb, p, 0);

    vm.selectFork(arb.fork);
    address pool = arb.factory.getLaunch(token).pool;
    address offRamp;
    ICcipRouter.OffRamp[] memory ramps = ICcipRouter(arb.router).getOffRamps();
    for (uint256 i = 0; i < ramps.length; i++) {
      if (ramps[i].sourceChainSelector == BASE_SELECTOR) offRamp = ramps[i].offRamp;
    }
    require(offRamp != address(0), "no Base OffRamp on Arbitrum Sepolia");

    uint256 amount = 50_000_000 ether;
    vm.prank(offRamp);
    IReleasePool(pool).releaseOrMint(
      IReleasePool.ReleaseOrMintInV1({
        originalSender: abi.encode(CREATOR),
        remoteChainSelector: BASE_SELECTOR,
        receiver: ALICE,
        sourceDenominatedAmount: amount,
        localToken: token,
        sourcePoolAddress: abi.encode(pool),
        sourcePoolData: abi.encode(uint256(18)),
        offchainTokenData: ""
      })
    );
    assertEq(IERC20(token).balanceOf(ALICE), amount, "minted");
    assertEq(IERC20(token).totalSupply(), 1_000_000_000 ether + amount, "arb supply grew by the transfer");
  }

  function test_SupplyModeBindsTheAddress() public {
    vm.selectFork(base.fork);
    (, address split,) = base.factory.predict(CREATOR, _params(5_000, bytes32(uint256(36))));
    (, address perChain,) = base.factory.predict(CREATOR, _perChainParams(bytes32(uint256(36))));
    assertTrue(split != perChain, "mode binds the address");
  }

  function test_RejectsMismatchedSupplyTables() public {
    vm.selectFork(base.fork);

    // Per chain with a share table
    IHupLaunchpad.LaunchParams memory p = _perChainParams(bytes32(uint256(37)));
    p.shareBps = new uint16[](2);
    p.shareBps[0] = 5_000;
    p.shareBps[1] = 5_000;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidShareBps.selector);
    base.factory.launch(p, address(0), 0);

    // Split without one
    p = _params(5_000, bytes32(uint256(37)));
    p.shareBps = new uint16[](0);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidShareBps.selector);
    base.factory.launch(p, address(0), 0);

    // An unknown mode
    p = _params(5_000, bytes32(uint256(37)));
    p.supplyMode = 2;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidSupplyMode.selector);
    base.factory.launch(p, address(0), 0);
  }

  // --- fast transfers: the `safe` head, or a block depth of at least 10 (Chainlink's FinalityCodec) ---

  bytes4 constant WAIT_FOR_SAFE = 0x00010000;
  bytes4 constant SAFE_OR_10_BLOCKS = 0x0001000a;
  bytes4 constant TEN_BLOCKS = 0x0000000a;
  uint256 constant FAST_CAPACITY = 30_000_000 ether; // 3% of the worldwide supply
  uint256 constant SLOW_CAPACITY = 100_000_000 ether; // 10% of the worldwide supply

  function _fastBurn(address _pool, address _token, uint256 _amount, bytes4 _finality) internal {
    IFastPool(_pool).lockOrBurn(
      IFastPool.LockOrBurnInV1({
        receiver: abi.encode(CREATOR),
        remoteChainSelector: ARB_SELECTOR,
        originalSender: CREATOR,
        amount: _amount,
        localToken: _token
      }),
      _finality,
      ""
    );
  }

  function test_PoolAllowsSafeOrTenBlocksWithItsOwnBucket() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(21))), 0);
    address pool = base.factory.getLaunch(token).pool;

    assertEq(IFastPool(pool).getAllowedFinalityConfig(), SAFE_OR_10_BLOCKS, "safe, or at least 10 blocks");
    (IFastPool.TokenBucket memory out, IFastPool.TokenBucket memory inb) =
      IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, true);
    assertTrue(out.isEnabled && inb.isEnabled, "fast buckets on");
    assertEq(out.capacity, FAST_CAPACITY, "3% out");
    assertEq(inb.capacity, (FAST_CAPACITY * 11) / 10, "10% receiving margin");
    assertEq(out.rate, FAST_CAPACITY / 3_600, "refills in an hour");
    (IFastPool.TokenBucket memory slowOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, false);
    assertEq(slowOut.capacity, SLOW_CAPACITY, "finality bucket unchanged at 10%");
  }

  function test_FastBurnDrawsTheFastBucketAndRefusesShallowDepth() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(22))), 0);
    address pool = base.factory.getLaunch(token).pool;
    address onRamp = ICcipRouterRamps(base.router).getOnRamp(ARB_SELECTOR);
    require(onRamp != address(0), "no OnRamp to Arbitrum Sepolia");

    // The OnRamp hands the pool its tokens before calling it
    uint256 amount = 1_000_000 ether;
    deal(token, pool, amount);
    uint256 supply = IERC20(token).totalSupply();

    vm.prank(onRamp);
    _fastBurn(pool, token, amount, WAIT_FOR_SAFE);
    assertEq(IERC20(token).balanceOf(pool), 0, "burned");
    assertEq(IERC20(token).totalSupply(), supply - amount, "supply fell");
    (IFastPool.TokenBucket memory fastOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, true);
    (IFastPool.TokenBucket memory slowOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, false);
    assertEq(fastOut.tokens, FAST_CAPACITY - amount, "fast bucket drawn");
    assertEq(slowOut.tokens, SLOW_CAPACITY, "finality bucket untouched");

    // Ten blocks, what Chainlink's lanes take today, draws the same fast bucket
    deal(token, pool, amount);
    vm.prank(onRamp);
    _fastBurn(pool, token, amount, TEN_BLOCKS);
    (fastOut,) = IFastPool(pool).getCurrentRateLimiterState(ARB_SELECTOR, true);
    assertEq(fastOut.tokens, FAST_CAPACITY - 2 * amount, "fast bucket drawn again");

    // Fewer than ten blocks is refused
    deal(token, pool, amount);
    vm.prank(onRamp);
    vm.expectRevert();
    _fastBurn(pool, token, amount, bytes4(uint32(9)));

    // More than the fast bucket holds is refused, though the finality bucket could take it
    deal(token, pool, FAST_CAPACITY);
    vm.prank(onRamp);
    vm.expectRevert();
    _fastBurn(pool, token, FAST_CAPACITY, WAIT_FOR_SAFE);
  }

  function test_FastReleaseDrawsTheFastInboundBucket() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(23)));
    address token = _launch(base, p, 0);
    _launch(arb, p, 0);

    vm.selectFork(arb.fork);
    address pool = arb.factory.getLaunch(token).pool;
    address offRamp;
    ICcipRouter.OffRamp[] memory ramps = ICcipRouter(arb.router).getOffRamps();
    for (uint256 i = 0; i < ramps.length; i++) {
      if (ramps[i].sourceChainSelector == BASE_SELECTOR) offRamp = ramps[i].offRamp;
    }
    require(offRamp != address(0), "no Base OffRamp on Arbitrum Sepolia");

    uint256 amount = 2_000_000 ether;
    vm.prank(offRamp);
    IReleasePool(pool).releaseOrMint(
      IReleasePool.ReleaseOrMintInV1({
        originalSender: abi.encode(CREATOR),
        remoteChainSelector: BASE_SELECTOR,
        receiver: ALICE,
        sourceDenominatedAmount: amount,
        localToken: token,
        sourcePoolAddress: abi.encode(pool),
        sourcePoolData: abi.encode(uint256(18)),
        offchainTokenData: ""
      }),
      TEN_BLOCKS
    );
    assertEq(IERC20(token).balanceOf(ALICE), amount, "minted");
    (, IFastPool.TokenBucket memory fastIn) = IFastPool(pool).getCurrentRateLimiterState(BASE_SELECTOR, true);
    (, IFastPool.TokenBucket memory slowIn) = IFastPool(pool).getCurrentRateLimiterState(BASE_SELECTOR, false);
    assertEq(fastIn.tokens, (FAST_CAPACITY * 11) / 10 - amount, "fast inbound drawn");
    assertEq(slowIn.tokens, (SLOW_CAPACITY * 11) / 10, "finality inbound untouched");
  }

  /// @dev Not a pass/fail check: reports whether Chainlink's verifier and executor on the live lane
  ///      accept a ten-block request, as the app sends for a fast move.
  function test_ReportLaneFastSupport() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(24)));
    address token = _launch(base, p, 0.004 ether);
    _launch(arb, p, 0);
    vm.selectFork(base.fork);

    ICcipRouter.EVMTokenAmount[] memory amounts = new ICcipRouter.EVMTokenAmount[](1);
    amounts[0] = ICcipRouter.EVMTokenAmount({token: token, amount: 1 ether});
    ICcipRouter.EVM2AnyMessage memory message = ICcipRouter.EVM2AnyMessage({
      receiver: abi.encode(CREATOR),
      data: "",
      tokenAmounts: amounts,
      feeToken: address(0),
      // GenericExtraArgsV3: tag, gas limit 0, ten blocks, no CCVs, executor, receiver or token args
      extraArgs: abi.encodePacked(bytes4(0xa69dd4aa), uint32(0), TEN_BLOCKS, bytes7(0))
    });
    try ICcipRouter(base.router).getFee(ARB_SELECTOR, message) returns (uint256 fee) {
      emit log_named_uint("Base Sepolia -> Arbitrum Sepolia accepts ten blocks; fee (wei)", fee);
    } catch {
      emit log("Base Sepolia -> Arbitrum Sepolia does not accept ten blocks: transfers wait for finality");
    }
  }

  // --- stock pairs ---

  /// @dev Where a test stock is placed so it sorts after (HIGH) or before (LOW) any launch token.
  address constant HIGH_STOCK = 0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF;
  address constant LOW_STOCK = address(0x10000);

  /// @dev 1,000 shares for the whole worldwide supply: one share buys 1M tokens at the opening price.
  uint128 constant STOCK_OPENING_VALUE = 1_000e8;

  /// @dev A test stock's code at a chosen address, so a test picks which side of the token it sorts on.
  function _stockAt(Net memory _chain, address _at) internal returns (address) {
    vm.selectFork(_chain.fork);
    TestStock stock = new TestStock("Test Apple", "tAAPL", "AAPL");
    vm.etch(_at, address(stock).code);
    return _at;
  }

  function _launchWithStock(Net memory _chain, IHupLaunchpad.LaunchParams memory _p, address _stock, uint256 _openingBuy)
    internal
    returns (address token)
  {
    vm.selectFork(_chain.fork);
    deal(_stock, CREATOR, _openingBuy);
    vm.startPrank(CREATOR);
    IERC20(_stock).approve(address(_chain.factory), _openingBuy);
    token = _chain.factory.launch(_p, address(0), _openingBuy);
    vm.stopPrank();
  }

  function test_MixedPairsShareAddresses() public {
    address arbStock = _stockAt(arb, HIGH_STOCK);
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(60)));
    p.quotes[0] = arbStock;
    p.openingValues[0] = STOCK_OPENING_VALUE;

    vm.selectFork(base.fork);
    (, address predicted, address predictedPool) = base.factory.predict(CREATOR, p);
    address baseToken = _launch(base, p, 0);
    address arbToken = _launchWithStock(arb, p, arbStock, 0);
    assertEq(baseToken, predicted, "predicted token");
    assertEq(arbToken, baseToken, "same token with a stock on one chain and ETH on the other");

    vm.selectFork(arb.fork);
    IHupLaunchpad.Launch memory l = arb.factory.getLaunch(arbToken);
    assertEq(l.pool, predictedPool, "same CCIP pool");
    assertEq(l.quote, arbStock, "arb pairs with the stock");
    assertEq(l.openingValue, STOCK_OPENING_VALUE, "in shares");
    PoolKey memory key = _poolKey(arb, arbToken);
    assertEq(Currency.unwrap(key.currency0), arbToken, "token sorts first");
    assertEq(Currency.unwrap(key.currency1), arbStock, "stock second");

    vm.selectFork(base.fork);
    assertEq(base.factory.getLaunch(baseToken).quote, address(0), "base pairs with ETH");
    assertEq(Currency.unwrap(_poolKey(base, baseToken).currency0), address(0), "ETH first");
  }

  function test_StockCurveWithTheTokenFirst() public {
    _checkStockCurve(HIGH_STOCK, bytes32(uint256(61)), true);
  }

  function test_StockCurveWithTheStockFirst() public {
    _checkStockCurve(LOW_STOCK, bytes32(uint256(62)), false);
  }

  /// @dev A stock-paired launch end to end on Base: opening buy in shares, a buy and a sell, fees
  ///      collected in the stock and token fees sold for it.
  function _checkStockCurve(address _at, bytes32 _nonce, bool _tokenFirst) internal {
    address stock = _stockAt(base, _at);
    IHupLaunchpad.LaunchParams memory p = _params(5_000, _nonce);
    p.quotes[1] = stock;
    p.openingValues[1] = STOCK_OPENING_VALUE;

    // 2 shares: 0.2% of the opening valuation, under the cap of 1% of this chain's market
    address token = _launchWithStock(base, p, stock, 2e8);
    IHupLaunchpad.Launch memory l = base.factory.getLaunch(token);
    PoolKey memory key = _poolKey(base, token);
    assertEq(Currency.unwrap(key.currency0) == token, _tokenFirst, "currency order");

    uint256 opened = IERC20(token).balanceOf(CREATOR);
    assertGt(opened, 1_800_000 ether, "opening buy near 1M tokens a share");
    assertLt(opened, 2_000_000 ether, "less the fee");
    assertEq(IERC20(stock).balanceOf(address(base.factory)), 0, "factory keeps no stock");
    assertEq(IERC20(token).balanceOf(address(base.factory)), 0, "factory keeps no token");
    // Single-sided: every token minted here is on the curve, bought, or dust at the dead address
    assertGt(IERC20(token).balanceOf(base.poolManager), 500_000_000 ether - opened - 1 ether, "on the curve");

    vm.selectFork(base.fork);
    PairSwapper swapper = new PairSwapper(IPoolManager(base.poolManager));
    uint160 before = _sqrtPrice(base, token);
    deal(stock, ALICE, 10e8);
    vm.startPrank(ALICE);
    IERC20(stock).approve(address(swapper), 10e8);
    uint256 bought = swapper.buy(key, token, 10e8);
    vm.stopPrank();
    assertGt(bought, 0, "bought with shares");
    // The pool's price is currency1 per currency0, so the token getting dearer moves it either way
    if (_tokenFirst) assertGt(_sqrtPrice(base, token), before, "token dearer");
    else assertLt(_sqrtPrice(base, token), before, "token dearer");

    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), bought);
    uint256 back = swapper.sell(key, token, bought);
    vm.stopPrank();
    assertLt(back, 10e8, "round trip costs fees");
    assertGt(back, 9.7e8, "about two percent");

    // Buy fees, the opening buy's included, are paid in shares: 1% of 12 shares, 80% / 20%
    HupLaunchpadLocker locker = base.factory.locker();
    locker.collect(l.positionTokenId);
    assertApproxEqRel(locker.claimable(CREATOR, stock), 0.096e8, 0.02e18, "creator's share in stock");
    assertApproxEqRel(locker.claimable(DEPLOYER, stock), 0.024e8, 0.02e18, "protocol's share in stock");
    assertGt(locker.claimable(CREATOR, token), 0, "sell fees in the token");

    uint256 held = IERC20(stock).balanceOf(CREATOR);
    vm.prank(CREATOR);
    uint256 received = locker.claimAsNative(l.positionTokenId, CREATOR, 1);
    assertGt(received, 0, "token fees sold");
    assertEq(IERC20(stock).balanceOf(CREATOR), held + received, "paid in the stock");

    uint256 owed = locker.claimable(CREATOR, stock);
    vm.prank(CREATOR);
    locker.claim(stock, CREATOR);
    assertEq(IERC20(stock).balanceOf(CREATOR), held + received + owed, "stock fees claimed");
  }

  function test_StockOpeningBuyIsCapped() public {
    address stock = _stockAt(base, HIGH_STOCK);
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(65)));
    p.quotes[1] = stock;
    p.openingValues[1] = STOCK_OPENING_VALUE;

    vm.selectFork(base.fork);
    deal(stock, CREATOR, 20e8);
    vm.startPrank(CREATOR);
    IERC20(stock).approve(address(base.factory), 20e8);
    vm.expectPartialRevert(IHupLaunchpad.OpeningBuyTooLarge.selector);
    base.factory.launch(p, address(0), 20e8);
    vm.stopPrank();
  }

  function test_RejectsBadPairs() public {
    address stock = _stockAt(base, HIGH_STOCK);
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(63)));
    p.quotes[1] = stock;
    p.openingValues[1] = STOCK_OPENING_VALUE;

    // A stock pair carries no value
    vm.deal(CREATOR, 1 ether);
    vm.prank(CREATOR);
    vm.expectRevert(abi.encodeWithSelector(IHupLaunchpad.InvalidPayment.selector, 1, 0));
    base.factory.launch{value: 1}(p, address(0), 0);

    // This chain's pair must exist here
    p.quotes[1] = address(0xDeadBeef);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidQuote.selector);
    base.factory.launch(p, address(0), 0);

    // One pair and one opening value per chain
    p = _params(5_000, bytes32(uint256(63)));
    p.quotes = new address[](1);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    p = _params(5_000, bytes32(uint256(63)));
    p.openingValues = new uint128[](3);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidChainTable.selector);
    base.factory.launch(p, address(0), 0);

    p = _params(5_000, bytes32(uint256(63)));
    p.openingValues[1] = 0;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidOpeningValue.selector);
    base.factory.launch(p, address(0), 0);
  }

  function test_PairsBindTheAddress() public {
    address stock = _stockAt(base, HIGH_STOCK);
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(64)));
    (, address ethToken,) = base.factory.predict(CREATOR, p);

    // Even a remote chain's pair moves the address, so every chain agrees on every pair
    p.quotes[0] = stock;
    (, address stockToken,) = base.factory.predict(CREATOR, p);
    assertTrue(stockToken != ethToken, "pair binds");

    p = _params(5_000, bytes32(uint256(64)));
    p.openingValues[0] = 2 ether;
    (, address dearer,) = base.factory.predict(CREATOR, p);
    assertTrue(dearer != ethToken, "opening value binds");
  }

  // --- the pool gate ---

  function test_NobodyElseCanOpenALaunchPool() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(99)));
    address token = _launch(base, p, 0);
    assertEq(uint160(address(base.factory)) & Hooks.ALL_HOOK_MASK, Hooks.BEFORE_INITIALIZE_FLAG, "a hook address");

    // The coin's address is public once one chain is live; its Arbitrum pool can only be opened by the launch
    vm.selectFork(arb.fork);
    PoolKey memory key = PoolKey({
      currency0: Currency.wrap(address(0)),
      currency1: Currency.wrap(token),
      fee: arb.factory.launchFee(),
      tickSpacing: arb.factory.tickSpacing(),
      hooks: IHooks(address(arb.factory))
    });
    vm.prank(address(0xBAD));
    vm.expectRevert();
    IPoolManager(arb.poolManager).initialize(key, TickMath.getSqrtPriceAtTick(0));
    vm.expectRevert(IHupLaunchpad.Unauthorized.selector);
    arb.factory.beforeInitialize(address(this), key, 0);

    // A hookless pool for the same coin is someone else's pool, not the launch's: it blocks nothing
    key.hooks = IHooks(address(0));
    vm.prank(address(0xBAD));
    IPoolManager(arb.poolManager).initialize(key, TickMath.getSqrtPriceAtTick(0));
    address arbToken = _launch(arb, p, 0);
    assertEq(arbToken, token, "launched anyway");
  }

  function test_RejectsAFactoryOffAHookAddress() public {
    vm.selectFork(base.fork);
    uint64[] memory remotes = new uint64[](1);
    remotes[0] = ARB_SELECTOR;
    IHupLaunchpad.Config memory config = IHupLaunchpad.Config({
      protocolRecipient: DEPLOYER,
      poolManager: base.poolManager,
      positionManager: base.positionManager,
      permit2: PERMIT2,
      ccipRouter: base.router,
      rmnProxy: base.rmn,
      tokenAdminRegistry: base.registry,
      registryModule: base.module,
      tokenCode: base.factory.tokenCode(),
      poolCode: base.factory.poolCode(),
      localSelector: BASE_SELECTOR,
      localNativeAsset: "ETH",
      remoteSelectors: remotes,
      remoteNativeAssets: _ethAssets(1),
      admin: DEPLOYER,
      settings: _settings()
    });
    vm.expectRevert(IHupLaunchpad.NotAHookAddress.selector);
    new HupLaunchpad(config);
  }

  function test_CapsAreSharesOfEachChainsMarket() public {
    // 90% on Base, 10% on Arbitrum: a cap of the worldwide supply would swallow Arbitrum's whole market
    IHupLaunchpad.LaunchParams memory p = _params(9_000, bytes32(uint256(98)));
    vm.selectFork(arb.fork);
    vm.deal(CREATOR, 1 ether);
    // About 4.5M coins: under 1% of the world's 1B, past 1% of Arbitrum's 100M
    vm.prank(CREATOR);
    vm.expectPartialRevert(IHupLaunchpad.OpeningBuyTooLarge.selector);
    arb.factory.launch{value: 0.0045 ether}(p, address(0), 0.0045 ether);

    address token = _launch(arb, p, 0.0009 ether);
    uint256 market = arb.factory.getLaunch(token).localSupply;
    assertEq(market, 100_000_000 ether, "Arbitrum's 10%");
    assertLe(IERC20(token).balanceOf(CREATOR), market / 100, "within 1% of this chain's market");
  }

  // --- the creator's fee recipient ---

  function test_CreatorLocksTheFeeRecipientForGood() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(130))), 0);
    HupLaunchpadLocker locker = base.factory.locker();
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    address vault = address(0x7A017);

    // Only the creator locks, and points it first: at a vault, say
    vm.prank(ALICE);
    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.lockFeeRecipient(id);
    vm.startPrank(CREATOR);
    // Never the locker itself, whose ledger row could not be paid out
    vm.expectRevert(IHupLaunchpadLocker.InvalidAddress.selector);
    locker.setFeeRecipient(id, address(locker));
    locker.setFeeRecipient(id, vault);
    locker.lockFeeRecipient(id);
    vm.expectRevert(IHupLaunchpadLocker.FeeRecipientIsLocked.selector);
    locker.setFeeRecipient(id, CREATOR);
    vm.stopPrank();
    assertTrue(locker.feeRecipientLocked(id), "locked");

    // Fees keep going to the vault, which anyone can push them to
    _buy(base, token, ALICE, 1 ether);
    locker.collect(id);
    assertApproxEqRel(locker.claimable(vault, address(0)), 0.008 ether, 0.01e18, "the creator share, to the vault");
    locker.claimFor(vault, address(0));
    assertApproxEqRel(vault.balance, 0.008 ether, 0.01e18, "paid to the vault");
  }

  /// @dev Repointing collects first: fees earned under the old recipient stay theirs, even if nobody
  ///      collected before the switch.
  function test_RepointingCreditsWhatThePreviousRecipientEarned() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(131))), 0);
    HupLaunchpadLocker locker = base.factory.locker();
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    address vault = address(0x7A018);

    vm.prank(CREATOR);
    locker.setFeeRecipient(id, vault);
    _buy(base, token, ALICE, 1 ether);

    // No collect in between: the switch itself credits the vault
    vm.prank(CREATOR);
    locker.setFeeRecipient(id, CREATOR);
    assertApproxEqRel(locker.claimable(vault, address(0)), 0.008 ether, 0.01e18, "the vault keeps what it earned");
    locker.collect(id);
    assertEq(locker.claimable(CREATOR, address(0)), 0, "nothing earned since the switch");
  }

  /// @dev A past protocol recipient keeps claiming for itself: nobody can push its leftovers to it.
  function test_PastProtocolRecipientsClaimOnlyForThemselves() public {
    address token = _launch(base, _params(5_000, bytes32(uint256(132))), 0);
    HupLaunchpadLocker locker = base.factory.locker();
    _buy(base, token, ALICE, 1 ether);
    locker.collect(base.factory.getLaunch(token).positionTokenId);

    address successor = address(0x5AFE);
    vm.prank(DEPLOYER);
    locker.transferProtocolRecipient(successor);
    assertTrue(locker.isProtocolRecipient(DEPLOYER) && locker.isProtocolRecipient(successor));

    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.claimFor(DEPLOYER, address(0));
    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.claimFor(successor, address(0));
    uint256 start = DEPLOYER.balance;
    vm.prank(DEPLOYER);
    locker.claim(address(0), DEPLOYER);
    assertApproxEqRel(DEPLOYER.balance - start, 0.002 ether, 0.01e18, "the old recipient still claims its own");
  }

  /// @dev ETH is the same asset everywhere, so a coin's ETH-paired chains open at one value.
  function test_EthChainsOpenAtOneValue() public {
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(133)));
    p.openingValues[0] = 0.01 ether; // Arbitrum a hundred times cheaper than Base
    vm.selectFork(base.fork);
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidOpeningValue.selector);
    base.factory.launch(p, address(0), 0);

    // A stock pair on the other chain is not compared
    p.quotes[0] = _stockAt(base, HIGH_STOCK);
    _launch(base, p, 0);
  }

  /// @dev A chain paired with a different native coin opens at its own value: the composer states
  ///      one ETH valuation in AVAX, which is a different raw number.
  function test_OtherNativeCoinsAreNotCompared() public {
    vm.selectFork(base.fork);
    vm.prank(DEPLOYER);
    base.factory.addChain(AVAX_SELECTOR, "AVAX");
    assertEq(base.factory.nativeAssetOf(AVAX_SELECTOR), bytes32("AVAX"));

    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(134)));
    p.chainSelectors[0] = AVAX_SELECTOR; // still below Base's selector, so the table stays ascending
    p.openingValues[0] = 40 ether; // 1 ETH of value, in AVAX
    address token = _launch(base, p, 0);
    assertEq(base.factory.getLaunch(token).quote, address(0));

    // An ETH chain beside it is still held to Base's value
    vm.prank(DEPLOYER);
    base.factory.addChain(ETH_SELECTOR, "ETH");
    p = _params(5_000, bytes32(uint256(135)));
    p.chainSelectors[0] = ETH_SELECTOR;
    p.openingValues[0] = 0.01 ether;
    vm.prank(CREATOR);
    vm.expectRevert(IHupLaunchpad.InvalidOpeningValue.selector);
    base.factory.launch(p, address(0), 0);
  }

  uint64 constant AVAX_SELECTOR = 6433500567565415381;
}
