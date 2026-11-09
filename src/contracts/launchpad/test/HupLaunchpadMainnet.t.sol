// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "./HupLaunchpad.t.sol";

interface ITypeAndVersion {
  function typeAndVersion() external view returns (string memory);
}

/**
 * @dev Every directed route between the seven mainnets coins launch on, on forks: one test per pair
 *      of chains, each forking only its two at the latest block (Robinhood's RPCs keep minutes of
 *      state, too little for one run across all seven). The stack is placed and one coin launched on
 *      both, then each direction sends a real ccipSend through the
 *      source chain's router, OnRamp and the coin's pool (the exact messages lib/launchpad/protocol.js
 *      builds), and the destination chain's own OffRamp for that source minting through the pool.
 *      Delivery between the two is Chainlink's offchain network and is not simulated; a small live
 *      transfer per lane after deploy proves that part.
 *
 *      Skipped unless LAUNCHPAD_MAINNET is set: `pnpm launchpad:test:mainnet` sets it and the RPCs.
 */
contract HupLaunchpadMainnetTest is LaunchpadFixture {
  // --- Storage ---

  uint256 constant CHAINS = 7;
  uint256 constant AMOUNT = 10_000 ether;

  /// @dev GenericExtraArgsV2 (gas limit 0, out of order) and V3 waiting ten blocks, as the app sends them.
  bytes constant STANDARD_ARGS =
    hex"181dcf1000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001";
  bytes constant FAST_ARGS = hex"a69dd4aa000000000000000a00000000000000";
  bytes4 constant TEN_BLOCKS = 0x0000000a;

  string[CHAINS] names = ["Arbitrum", "Ethereum", "Robinhood", "Avalanche", "Monad", "BNB", "Base"];
  string[CHAINS] rpcs = ["ARBITRUM_RPC", "ETHEREUM_RPC", "ROBINHOOD_RPC", "AVALANCHE_RPC", "MONAD_RPC", "BSC_RPC", "BASE_MAINNET_RPC"];
  // Each chain's native coin, as the factory records it
  bytes32[CHAINS] nativeAssets = [bytes32("ETH"), "ETH", "ETH", "AVAX", "MON", "BNB", "ETH"];
  // Ascending, the order a launch's chain list takes
  uint64[CHAINS] selectors = [
    4949039107694359620,
    5009297550715157269,
    6180753054346818345,
    6433500567565415381,
    8481857512324358265,
    11344663589394136015,
    15971525489660198786
  ];

  // --- Logic ---

  function setUp() public override {
    if (!vm.envOr("LAUNCHPAD_MAINNET", false)) vm.skip(true);
  }

  /// @dev Chain i, forked at its latest block, with the stack placed and lanes to the other six.
  function _net(uint256 _i) internal returns (Net memory net) {
    address[6][CHAINS] memory a = [
      [0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32, 0xd88F38F930b7952f2DB2432Cb002E7abbF3dD869, 0x141fa059441E0ca23ce184B6A78bafD2A517DdE8, 0x39AE1032cF4B334a1Ed41cdD0833bdD7c7E7751E, 0x1f1df9f7fc939E71819F766978d8F900B816761b, 0xC311a21e6fEf769344EB1515588B9d535662a145],
      [0x000000000004444c5dc75cB358380D2e3dE08A90, 0xbD216513d74C8cf14cf4747E6AaA6420FF64ee9e, 0x80226fc0Ee2b096224EeAc085Bb9a8cba1146f7D, 0xb22764f98dD05c789929716D677382Df22C05Cb6, 0x4855174E9479E211337832E109E7721d43A4CA64, 0x411dE17f12D1A34ecC7F45f49844626267c75e81],
      [0x8366a39CC670B4001A1121B8F6A443A643e40951, 0x58daec3116aae6D93017bAAea7749052E8a04fA7, 0x06fC836cf9839B1cd891C440A0a45242DA6Ae1c9, 0x1912C3cFafE8A76A32a92861d815aC2837F237Ca, 0x3237c0D7B58BEc8Dc17F00103B784Bd6678f789E, 0xe8464c353210Cc398A45dB2454FBc5BCd25fFf20],
      [0x06380C0e0912312B5150364B9DC4542BA0DbBc85, 0xB74b1F14d2754AcfcbBe1a221023a5cf50Ab8ACD, 0xF4c7E640EdA248ef95972845a62bdC74237805dB, 0xc8df5D618c6a59Cc6A311E96a39450381001464F, 0x76Aa17dCda9E8529149E76e9ffaE4aD1C4AD701B, 0xcBD48A8eB077381c3c4Eb36b402d7283aB2b11Bc],
      [0x188d586Ddcf52439676Ca21A244753fA19F9Ea8e, 0x5b7eC4a94fF9beDb700fb82aB09d5846972F4016, 0x33566fE5976AAa420F3d5C64996641Fc3858CaDB, 0x11ACd984DD680363117B310f6ebdf78fD6c0195f, 0xB71513B6c80Adf35B43eACC24DA7A08A806a7f2C, 0x99dFCa5d88f4D9C023531F4403966b8d61562AcD],
      [0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF, 0x7A4a5c919aE2541AeD11041A1AEeE68f1287f95b, 0x34B03Cb9086d7D758AC55af71584F81A598759FE, 0x736Fd8660c443547a85e4Eaf70A49C1b7Bb008fc, 0x47Db76c9c97F4bcFd54D8872FDb848Cab696092d, 0x9e09697842194f77d315E0907F1Bda77922e8f84],
      [0x498581fF718922c3f8e6A244956aF099B2652b2b, 0x7C5f5A4bBd8fD63184577525326123B519429bDc, 0x881e3A65B4d4a04dD529061dd0071cf975F58bCD, 0x6f6C373d09C07425BaAE72317863d7F6bb731e37, 0xAFEd606Bd2CAb6983fC6F10167c98aaC2173D77f, 0xC842c69d54F83170C42C4d556B4F6B2ca53Dd3E8]
    ];
    net = Net({
      fork: vm.createFork(vm.envString(rpcs[_i])),
      selector: selectors[_i],
      remote: 0,
      poolManager: a[_i][0],
      positionManager: a[_i][1],
      router: a[_i][2],
      registry: a[_i][3],
      module: a[_i][4],
      rmn: a[_i][5],
      factory: HupLaunchpad(address(0))
    });
    uint64[] memory remotes = new uint64[](CHAINS - 1);
    bytes32[] memory assets = new bytes32[](CHAINS - 1);
    uint256 n;
    for (uint256 j = 0; j < CHAINS; j++) {
      if (j != _i) (remotes[n], assets[n++]) = (selectors[j], nativeAssets[j]);
    }
    net.factory = _deployStack(net, remotes, nativeAssets[_i], assets);
  }

  /// @dev One coin across all seven: ETH-style native pairs, the supply split evenly.
  function _sevenChainParams() internal view returns (IHupLaunchpad.LaunchParams memory p) {
    p.name = "Route Test";
    p.symbol = "ROUTE";
    p.chainSelectors = new uint64[](CHAINS);
    p.quotes = new address[](CHAINS);
    p.openingValues = new uint128[](CHAINS);
    p.shareBps = new uint16[](CHAINS);
    for (uint256 i = 0; i < CHAINS; i++) {
      p.chainSelectors[i] = selectors[i];
      p.openingValues[i] = 1 ether;
      p.shareBps[i] = i == CHAINS - 1 ? 10_000 - 1_428 * uint16(CHAINS - 1) : 1_428;
    }
    p.supplyMode = 0;
    p.launchBy = uint64(block.timestamp + 12 hours);
    p.nonce = bytes32(uint256(700));
  }

  function _message(address _token, bool _fast) internal pure returns (ICcipRouter.EVM2AnyMessage memory) {
    ICcipRouter.EVMTokenAmount[] memory amounts = new ICcipRouter.EVMTokenAmount[](1);
    amounts[0] = ICcipRouter.EVMTokenAmount({token: _token, amount: AMOUNT});
    return ICcipRouter.EVM2AnyMessage({
      receiver: abi.encode(ALICE),
      data: "",
      tokenAmounts: amounts,
      feeToken: address(0),
      extraArgs: _fast ? FAST_ARGS : STANDARD_ARGS
    });
  }

  /// @dev A real ccipSend from the source fork; false with the reason logged when the lane refuses it.
  function _send(Net memory _from, uint64 _to, address _token, bool _fast) internal returns (bool) {
    vm.selectFork(_from.fork);
    ICcipRouter.EVM2AnyMessage memory message = _message(_token, _fast);
    uint256 fee;
    try ICcipRouter(_from.router).getFee(_to, message) returns (uint256 quoted) {
      fee = quoted;
    } catch (bytes memory reason) {
      console.log("    getFee refused");
      console.logBytes(reason);
      return false;
    }
    uint256 supply = IERC20(_token).totalSupply();
    vm.deal(CREATOR, fee + 1 ether);
    vm.startPrank(CREATOR);
    IERC20(_token).approve(_from.router, AMOUNT);
    try ICcipRouter(_from.router).ccipSend{value: fee}(_to, message) {
      vm.stopPrank();
    } catch (bytes memory reason) {
      vm.stopPrank();
      console.log("    ccipSend refused");
      console.logBytes(reason);
      return false;
    }
    return IERC20(_token).totalSupply() == supply - AMOUNT;
  }

  /// @dev The destination's own OffRamp for the source calls the pool, as delivery would.
  function _receive(Net memory _at, uint64 _from, address _token, bool _fast) internal returns (bool) {
    vm.selectFork(_at.fork);
    address offRamp;
    ICcipRouter.OffRamp[] memory ramps = ICcipRouter(_at.router).getOffRamps();
    for (uint256 i = 0; i < ramps.length; i++) {
      if (ramps[i].sourceChainSelector == _from) offRamp = ramps[i].offRamp;
    }
    if (offRamp == address(0)) {
      console.log("    no OffRamp for the source");
      return false;
    }
    address pool = _at.factory.getLaunch(_token).pool;
    IReleasePool.ReleaseOrMintInV1 memory input = IReleasePool.ReleaseOrMintInV1({
      originalSender: abi.encode(CREATOR),
      remoteChainSelector: _from,
      receiver: ALICE,
      sourceDenominatedAmount: AMOUNT,
      localToken: _token,
      sourcePoolAddress: abi.encode(pool),
      sourcePoolData: abi.encode(uint256(18)),
      offchainTokenData: ""
    });
    uint256 before = IERC20(_token).balanceOf(ALICE);
    vm.prank(offRamp);
    if (_fast) {
      try IReleasePool(pool).releaseOrMint(input, TEN_BLOCKS) {}
      catch (bytes memory reason) {
        console.log("    releaseOrMint refused");
        console.logBytes(reason);
        return false;
      }
    } else {
      try IReleasePool(pool).releaseOrMint(input) {}
      catch (bytes memory reason) {
        console.log("    releaseOrMint refused");
        console.logBytes(reason);
        return false;
      }
    }
    return IERC20(_token).balanceOf(ALICE) == before + AMOUNT;
  }

  function _version(address _at) internal view returns (string memory) {
    try ITypeAndVersion(_at).typeAndVersion() returns (string memory v) {
      return v;
    } catch {
      return "?";
    }
  }

  /// @dev Launches on one chain with an opening buy, so the creator holds coins to send from it.
  function _launchOn(Net memory _chain, IHupLaunchpad.LaunchParams memory _p) internal returns (address token) {
    vm.selectFork(_chain.fork);
    vm.deal(CREATOR, 10 ether);
    vm.prank(CREATOR);
    token = _chain.factory.launch{value: 0.001 ether}(_p, address(0), 0.001 ether);
    assertGe(IERC20(token).balanceOf(CREATOR), 4 * AMOUNT, "opening buy covers the sends");
  }

  /// @dev One direction: standard finality must carry; fast is reported, since lanes opt into it.
  function _direction(Net memory _from, string memory _fromName, Net memory _to, string memory _toName, address _token)
    internal
    returns (bool standard)
  {
    vm.selectFork(_from.fork);
    string memory onRamp = _version(ICcipRouterRamps(_from.router).getOnRamp(_to.selector));
    console.log(string.concat(_fromName, " -> ", _toName, "  (", onRamp, ")"));
    standard = _send(_from, _to.selector, _token, false) && _receive(_to, _from.selector, _token, false);
    bool fast = _send(_from, _to.selector, _token, true) && _receive(_to, _from.selector, _token, true);
    console.log(string.concat("    standard ", standard ? "ok" : "FAILED", "  fast ", fast ? "ok" : "unavailable"));
  }

  /// @dev Both routes between chains i and j.
  function _pair(uint256 _i, uint256 _j) internal {
    Net memory a = _net(_i);
    Net memory b = _net(_j);
    IHupLaunchpad.LaunchParams memory p = _sevenChainParams();
    address token = _launchOn(a, p);
    assertEq(_launchOn(b, p), token, "same address on both chains");
    bool ab = _direction(a, names[_i], b, names[_j], token);
    bool ba = _direction(b, names[_j], a, names[_i], token);
    assertTrue(ab && ba, "both routes carry a standard transfer");
  }

  // --- the 21 pairs, 42 routes ---

  function test_Route_0_1() public {
    _pair(0, 1);
  }

  function test_Route_0_2() public {
    _pair(0, 2);
  }

  function test_Route_0_3() public {
    _pair(0, 3);
  }

  function test_Route_0_4() public {
    _pair(0, 4);
  }

  function test_Route_0_5() public {
    _pair(0, 5);
  }

  function test_Route_0_6() public {
    _pair(0, 6);
  }

  function test_Route_1_2() public {
    _pair(1, 2);
  }

  function test_Route_1_3() public {
    _pair(1, 3);
  }

  function test_Route_1_4() public {
    _pair(1, 4);
  }

  function test_Route_1_5() public {
    _pair(1, 5);
  }

  function test_Route_1_6() public {
    _pair(1, 6);
  }

  function test_Route_2_3() public {
    _pair(2, 3);
  }

  function test_Route_2_4() public {
    _pair(2, 4);
  }

  function test_Route_2_5() public {
    _pair(2, 5);
  }

  function test_Route_2_6() public {
    _pair(2, 6);
  }

  function test_Route_3_4() public {
    _pair(3, 4);
  }

  function test_Route_3_5() public {
    _pair(3, 5);
  }

  function test_Route_3_6() public {
    _pair(3, 6);
  }

  function test_Route_4_5() public {
    _pair(4, 5);
  }

  function test_Route_4_6() public {
    _pair(4, 6);
  }

  function test_Route_5_6() public {
    _pair(5, 6);
  }
}
