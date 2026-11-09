// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "./HupLaunchpad.t.sol";
import {HupStakingVaultFactory} from "../src/HupStakingVaultFactory.sol";
import {HupStakingVault} from "../src/HupStakingVault.sol";
import {IHupStakingVault} from "../src/IHupStakingVault.sol";
import {HupBuybackVaultFactory} from "../src/HupBuybackVaultFactory.sol";
import {HupBuybackVault} from "../src/HupBuybackVault.sol";
import {IHupBuybackVault} from "../src/IHupBuybackVault.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IPositionManager} from "v4-periphery/src/interfaces/IPositionManager.sol";
import {PositionInfo} from "v4-periphery/src/libraries/PositionInfoLibrary.sol";

/// @dev The 2026-11-09 audit's attack on a buyback vault, in one transaction: push the coin's price
///      up, park the bought coins as liquidity one spacing under the new price, run the vault into
///      it, pull the liquidity and sell every coin back. Before runs were capped by the locked curve,
///      this took 2.52 of a vault's 3 ETH.
contract JitAttacker is IUnlockCallback {
  using StateLibrary for IPoolManager;

  IPoolManager public immutable pm;

  constructor(IPoolManager _pm) {
    pm = _pm;
  }

  receive() external payable {}

  function attack(HupBuybackVault _vault, PoolKey memory _key, int24 _pushTicks) external {
    IERC20 coin = IERC20(Currency.unwrap(_key.currency1));
    int24 spacing = _key.tickSpacing;
    (, int24 tick,,) = pm.getSlot0(_key.toId());
    int24 target = ((tick - _pushTicks) / spacing) * spacing;
    _unlock(0, _key, abi.encode(true, -int256(address(this).balance), TickMath.getSqrtPriceAtTick(target)));
    uint128 jit = LiquidityAmounts.getLiquidityForAmount1(
      TickMath.getSqrtPriceAtTick(target - spacing), TickMath.getSqrtPriceAtTick(target), coin.balanceOf(address(this))
    );
    _unlock(1, _key, abi.encode(target - spacing, target, int256(uint256(jit))));
    _vault.execute();
    _unlock(1, _key, abi.encode(target - spacing, target, -int256(uint256(jit))));
    uint256 coins = coin.balanceOf(address(this));
    if (coins > 0) _unlock(0, _key, abi.encode(false, -int256(coins), TickMath.MAX_SQRT_PRICE - 1));
  }

  function _unlock(uint8 _op, PoolKey memory _key, bytes memory _args) internal {
    pm.unlock(abi.encode(_op, _key, _args));
  }

  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    require(msg.sender == address(pm), "pm");
    (uint8 op, PoolKey memory key, bytes memory args) = abi.decode(_data, (uint8, PoolKey, bytes));
    BalanceDelta d;
    if (op == 0) {
      (bool z, int256 amount, uint160 limit) = abi.decode(args, (bool, int256, uint160));
      d = pm.swap(key, SwapParams({zeroForOne: z, amountSpecified: amount, sqrtPriceLimitX96: limit}), "");
    } else {
      (int24 lo, int24 hi, int256 liquidity) = abi.decode(args, (int24, int24, int256));
      (d,) = pm.modifyLiquidity(
        key, ModifyLiquidityParams({tickLower: lo, tickUpper: hi, liquidityDelta: liquidity, salt: 0}), ""
      );
    }
    _resolve(key.currency0, d.amount0());
    _resolve(key.currency1, d.amount1());
    return "";
  }

  function _resolve(Currency _c, int128 _amount) internal {
    if (_amount < 0) {
      uint256 owed = uint256(uint128(-_amount));
      if (_c.isAddressZero()) {
        pm.settle{value: owed}();
      } else {
        pm.sync(_c);
        IERC20(Currency.unwrap(_c)).transfer(address(pm), owed);
        pm.settle();
      }
    } else if (_amount > 0) {
      pm.take(_c, address(this), uint256(uint128(_amount)));
    }
  }
}

/// @dev A reward token that later breaks: balanceOf reverts.
contract BrokenReward {
  function balanceOf(address) external pure returns (uint256) {
    revert("broken");
  }
}

/// @dev A hostile reward token: balanceOf burns every bit of gas it is given.
contract GasBurnerReward {
  function balanceOf(address) external view returns (uint256 n) {
    while (gasleft() > 0) n += block.timestamp;
  }
}

/// @dev A hostile reward token: balanceOf returns a megabyte, to bloat the caller's memory.
contract ReturnBombReward {
  function balanceOf(address) external pure returns (uint256) {
    assembly {
      return(0, 1000000)
    }
  }
}

/// @dev The Hup extension vaults against real launchpad coins on the Base Sepolia fork: a creator
///      points their fee share at a vault and locks it, and the coin's trading fees reach stakers or
///      buy the coin back.
contract HupVaultsTest is LaunchpadFixture {
  address constant BOB = address(0xB0B);
  address constant SNIPER = address(0x5A1);

  HupStakingVaultFactory stakingVaultFactory;
  HupBuybackVaultFactory buybackVaultFactory;

  function _vaults() internal {
    vm.selectFork(base.fork);
    stakingVaultFactory = new HupStakingVaultFactory();
    buybackVaultFactory = new HupBuybackVaultFactory();
  }

  /// @dev Collects a position and pushes the vault's share to it, native and coin: what the page does.
  function _feed(address _token, uint256 _id, address _vault) internal {
    HupLaunchpadLocker locker = base.factory.locker();
    locker.collect(_id);
    if (locker.claimable(_vault, address(0)) > 0) locker.claimFor(_vault, address(0));
    if (locker.claimable(_vault, _token) > 0) locker.claimFor(_vault, _token);
  }

  function _stakingVaultFor(address _token) internal returns (HupStakingVault) {
    address[] memory currencies = new address[](2);
    currencies[1] = _token;
    return HupStakingVault(payable(stakingVaultFactory.create(_token, 7 days, currencies)));
  }

  function _stakeIn(HupStakingVault _vault, address _token, address _who, uint256 _amount) internal {
    vm.startPrank(_who);
    IERC20(_token).approve(address(_vault), _amount);
    _vault.stake(_amount);
    vm.stopPrank();
  }

  // --- staking vaults ---

  function test_StakingVaultAddressIsKnownBeforehand() public {
    _vaults();
    address token = address(0xC0FFEE);
    address[] memory currencies = new address[](2);
    currencies[1] = token;
    address predicted = stakingVaultFactory.predict(token, 7 days, currencies);
    assertEq(predicted.code.length, 0, "not made yet: fees can point here before launch");
    assertEq(stakingVaultFactory.create(token, 7 days, currencies), predicted, "made where predicted");
    assertEq(stakingVaultFactory.create(token, 7 days, currencies), predicted, "the same settings meet the same vault");
    assertTrue(stakingVaultFactory.isVault(predicted));

    vm.expectRevert(IHupStakingVault.InvalidConfig.selector);
    stakingVaultFactory.create(token, 10 minutes, currencies);
    currencies[1] = address(0);
    vm.expectRevert(IHupStakingVault.InvalidConfig.selector);
    stakingVaultFactory.create(token, 7 days, currencies);
  }

  function test_StakingVaultEarnsTheCoinsFees() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(140))), 0);
    HupStakingVault vault = _stakingVaultFor(token);
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    vm.startPrank(CREATOR);
    base.factory.locker().setFeeRecipient(id, address(vault));
    base.factory.locker().lockFeeRecipient(id);
    vm.stopPrank();

    uint256 bobCoins = _buy(base, token, BOB, 0.001 ether);
    _stakeIn(vault, token, BOB, bobCoins);

    // ALICE trades 1 ETH in and half back out: fees on both sides
    uint256 coins = _buy(base, token, ALICE, 1 ether);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, token);
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), coins / 2);
    swapper.sell(key, coins / 2);
    vm.stopPrank();

    _feed(token, id, address(vault));
    vault.sync();
    vm.warp(block.timestamp + 7 days);

    // The creator's 80% of about 1% of 1.001 ETH, all to the one staker
    assertApproxEqRel(vault.earned(address(0), BOB), 0.008 ether, 0.02e18, "ETH from buys");
    assertGt(vault.earned(token, BOB), 0, "coins from sells");
    uint256 start = BOB.balance;
    vm.prank(BOB);
    vault.exit();
    assertApproxEqRel(BOB.balance - start, 0.008 ether, 0.02e18, "paid");
    assertGt(IERC20(token).balanceOf(BOB), bobCoins, "principal back, plus the coin rewards");
  }

  function test_StakingVaultStreamsSoJustInTimeEarnsLittle() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(141))), 0);
    HupStakingVault vault = _stakingVaultFor(token);
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    HupLaunchpadLocker locker = base.factory.locker();
    vm.prank(CREATOR);
    locker.setFeeRecipient(id, address(vault));

    _stakeIn(vault, token, BOB, _buy(base, token, BOB, 0.01 ether));
    _buy(base, token, ALICE, 1 ether);
    // A sniper stakes as much as BOB right before the fees land, and leaves an hour later
    _stakeIn(vault, token, SNIPER, _buy(base, token, SNIPER, 0.0101 ether));
    _feed(token, id, address(vault));
    vault.sync();
    vm.warp(block.timestamp + 1 hours);
    uint256 sniperStart = SNIPER.balance;
    vm.prank(SNIPER);
    vault.exit();

    vm.warp(block.timestamp + 7 days);
    assertLt((SNIPER.balance - sniperStart) * 50, vault.earned(address(0), BOB), "under 2% of what the holder earns");
  }

  function test_StakingVaultCarriesRewardsWhileNobodyStakes() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(143))), 0);
    HupStakingVault vault = _stakingVaultFor(token);
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    HupLaunchpadLocker locker = base.factory.locker();
    vm.prank(CREATOR);
    locker.setFeeRecipient(id, address(vault));

    _buy(base, token, ALICE, 1 ether);
    _feed(token, id, address(vault));
    vault.sync();

    // Nobody stakes for three days, then BOB does: everything still streams to him
    vm.warp(block.timestamp + 3 days);
    _stakeIn(vault, token, BOB, _buy(base, token, BOB, 0.001 ether));
    vm.warp(block.timestamp + 7 days);
    assertApproxEqRel(vault.earned(address(0), BOB), 0.008 ether, 0.02e18, "the whole creator share");
  }

  /// @dev The review's case: 100M coins staked, one 8-decimal stock share streamed over a week, and
  ///      someone with no stake poking the vault every hour. Every update used to floor the share per
  ///      staked token to zero and drop it; now the remainder carries and the stakers get it all.
  function test_StakingVaultLosesNothingToRounding() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(148))), 0);
    TestStock stock = new TestStock("Test Apple", "tAAPL", "AAPL");
    address[] memory currencies = new address[](1);
    currencies[0] = address(stock);
    HupStakingVault vault = HupStakingVault(payable(stakingVaultFactory.create(token, 7 days, currencies)));

    deal(token, ALICE, 60_000_000 ether);
    deal(token, BOB, 40_000_000 ether);
    _stakeIn(vault, token, ALICE, 60_000_000 ether);
    _stakeIn(vault, token, BOB, 40_000_000 ether);
    deal(address(stock), address(vault), 1e8);
    vault.sync();

    // A counter, not block.timestamp: under via-ir a read after vm.warp can come back stale
    uint256 t = block.timestamp;
    for (uint256 h = 0; h < 7 * 24; h++) {
      t += 1 hours;
      vm.warp(t);
      vm.prank(SNIPER);
      vault.claim();
    }
    vm.warp(t + 1 hours);

    vm.prank(ALICE);
    vault.claim();
    vm.prank(BOB);
    vault.claim();
    uint256 alice = stock.balanceOf(ALICE);
    uint256 bob = stock.balanceOf(BOB);
    assertEq(stock.balanceOf(SNIPER), 0, "no stake, no reward");
    assertApproxEqAbs(alice, 0.6e8, 1, "alice's 60%");
    assertApproxEqAbs(bob, 0.4e8, 1, "bob's 40%");
    assertGe(alice + bob, 1e8 - 2, "the whole share paid, bar each account's last base unit");
  }

  /// @dev No reward currency can hold a stake in: a broken one is skipped, and unstake never calls it.
  function test_ABrokenRewardTokenCannotFreezeStakes() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(150))), 0);
    address[] memory currencies = new address[](3);
    currencies[1] = token;
    currencies[2] = address(new BrokenReward());
    HupStakingVault vault = HupStakingVault(payable(stakingVaultFactory.create(token, 7 days, currencies)));

    uint256 coins = _buy(base, token, BOB, 0.01 ether);
    _stakeIn(vault, token, BOB, coins);
    vm.deal(address(vault), 1 ether);
    vault.sync();
    vm.warp(block.timestamp + 7 days);

    uint256 start = BOB.balance;
    vm.prank(BOB);
    vault.exit();
    assertEq(IERC20(token).balanceOf(BOB), coins, "the whole stake back");
    assertApproxEqRel(BOB.balance - start, 1 ether, 0.001e18, "and the ETH it earned");
  }

  /// @dev A reward token that burns its gas or bombs return data is skipped: claims in every
  ///      other currency go through, and claimCurrency touches only its own currency.
  function test_AHostileRewardTokenCannotBlockClaims() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(151))), 0);
    address[] memory currencies = new address[](4);
    currencies[1] = token;
    currencies[2] = address(new GasBurnerReward());
    currencies[3] = address(new ReturnBombReward());
    HupStakingVault vault = HupStakingVault(payable(stakingVaultFactory.create(token, 7 days, currencies)));

    uint256 coins = _buy(base, token, BOB, 0.01 ether);
    _stakeIn(vault, token, BOB, coins);
    vm.deal(address(vault), 1 ether);
    vault.sync();
    vm.warp(block.timestamp + 7 days);

    uint256 start = BOB.balance;
    vm.prank(BOB);
    vault.claimCurrency(address(0));
    assertApproxEqRel(BOB.balance - start, 1 ether, 0.001e18, "the ETH it earned, past both hostile tokens");

    vm.deal(address(vault), 1 ether);
    vm.prank(BOB);
    vault.claim();
    vm.prank(BOB);
    vault.exit();
    assertEq(IERC20(token).balanceOf(BOB), coins, "the whole stake back");

    // Only the vault's own currencies can be claimed, and synced
    vm.prank(BOB);
    vm.expectRevert(IHupStakingVault.UnknownCurrency.selector);
    vault.claimCurrency(address(0xBEEF));
  }

  /// @dev Too little gas to give a reward token its whole allowance reverts, rather than skipping
  ///      an honest token's arrival so a staker joins ahead of it.
  function test_SyncRefusesTooLittleGas() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(152))), 0);
    HupStakingVault vault = _stakingVaultFor(token);
    vm.expectRevert(IHupStakingVault.InsufficientGas.selector);
    vault.sync{gas: 90_000}();
  }

  /// @dev 2026-11-10 audit: every arrival used to spread what was left of a stream over a whole new
  ///      period, so one base unit and a sync, hour after hour, kept the rewards out of reach. A
  ///      live stream now keeps its rate, and ends when it was going to.
  function test_ADustArrivalCannotStretchAStream() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(154))), 0);
    address[] memory currencies = new address[](1);
    HupStakingVault vault = HupStakingVault(payable(stakingVaultFactory.create(token, 7 days, currencies)));
    _stakeIn(vault, token, BOB, _buy(base, token, BOB, 0.01 ether));
    vm.deal(address(vault), 1 ether);
    vault.sync();
    (uint256 rate,,, uint64 finish, uint64 started,) = vault.streams(address(0));

    // The stream's own clock, not block.timestamp: under via-ir a read after vm.warp can come back stale
    uint256 t = started;
    for (uint256 h = 1; h < 7 * 24; h++) {
      t += 1 hours;
      vm.warp(t);
      vm.deal(address(vault), address(vault).balance + 1);
      vm.prank(SNIPER);
      vault.sync();
    }
    (uint256 rateNow,,, uint64 finishNow,,) = vault.streams(address(0));
    assertGe(rateNow, rate, "the stream never slowed");
    assertLe(finishNow, finish + 1, "and still ends when it was going to");

    vm.warp(finish);
    assertApproxEqRel(vault.earned(address(0), BOB), 1 ether, 0.000001e18, "the whole reward, on time");
  }

  /// @dev A real arrival still raises the rate and streams over a whole period.
  function test_ARealArrivalRestartsTheStream() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(155))), 0);
    address[] memory currencies = new address[](1);
    HupStakingVault vault = HupStakingVault(payable(stakingVaultFactory.create(token, 7 days, currencies)));
    _stakeIn(vault, token, BOB, _buy(base, token, BOB, 0.01 ether));
    vm.deal(address(vault), 1 ether);
    vault.sync();
    (uint256 rate,,,, uint64 started,) = vault.streams(address(0));

    // The stream's own clock, not block.timestamp: under via-ir a read after vm.warp can come back stale
    uint256 t = uint256(started) + 1 days;
    vm.warp(t);
    vm.deal(address(vault), address(vault).balance + 1 ether);
    vault.sync();
    (uint256 rateNow,,, uint64 finishNow,,) = vault.streams(address(0));
    assertGt(rateNow, rate, "more to stream, faster");
    assertEq(finishNow, t + 7 days, "over a whole period");

    vm.warp(t + 7 days);
    assertApproxEqRel(vault.earned(address(0), BOB), 2 ether, 0.000001e18, "both arrivals paid");
  }

  // --- buyback vaults ---

  address constant BAD = address(0xBAD);

  /// @dev 20 bps: the most the factory allows at the suite's 1% fee and 20% protocol share.
  function _buybackVaultFor(address _token) internal returns (HupBuybackVault) {
    return HupBuybackVault(payable(buybackVaultFactory.create(base.poolManager, _poolKey(base, _token), _token, 20)));
  }

  function _sellAll(address _token, address _who) internal returns (uint256 back) {
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, _token);
    uint256 coins = IERC20(_token).balanceOf(_who);
    vm.startPrank(_who);
    IERC20(_token).approve(address(swapper), coins);
    back = swapper.sell(key, coins);
    vm.stopPrank();
  }

  function test_BuybackVaultBuysAndBurnsWithinItsLimit() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(144))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    vm.startPrank(CREATOR);
    base.factory.locker().setFeeRecipient(id, address(vault));
    base.factory.locker().lockFeeRecipient(id);
    vm.stopPrank();

    uint256 coins = _buy(base, token, ALICE, 5 ether);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, token);
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), coins / 10);
    swapper.sell(key, coins / 10);
    vm.stopPrank();
    _feed(token, id, address(vault));

    (uint256 toSpend, uint256 toBurn) = vault.pending();
    assertApproxEqRel(toSpend, 0.04 ether, 0.02e18, "the creator share of the buy fees");
    assertGt(toBurn, 0, "and of the sell fees, in coins");

    uint160 before = _sqrtPrice(base, token);
    uint256 deadBefore = IERC20(token).balanceOf(address(0xdEaD));
    vm.prank(address(0xCA11));
    (uint256 spent, uint256 bought) = vault.execute();
    assertGt(spent, 0);
    assertEq(IERC20(token).balanceOf(address(0xdEaD)) - deadBefore, bought + toBurn, "bought and received coins burned");
    assertEq(vault.burned(), bought + toBurn);
    // ETH is currency0, so buying the coin lowers the price; by at most 0.2%, a sqrt move under 0.11%
    assertGe(uint256(_sqrtPrice(base, token)) * 10_000, uint256(before) * 9_989, "at most a 0.2% price move");
  }

  /// @dev A vault holding far more than one run may spend, sandwiched at every front-run size: the
  ///      run moves the price a fifth of the pool's fee, which the bot pays on the way in and out,
  ///      so it always loses.
  function test_SandwichingABuybackVaultLosesMoney() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(145))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    _buy(base, token, ALICE, 5 ether);
    vm.deal(address(vault), 3 ether);

    address bot = address(0xB07);
    PoolKey memory key = _poolKey(base, token);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    uint256[4] memory sizes = [uint256(0.05 ether), 0.5 ether, 2 ether, 10 ether];
    for (uint256 i = 0; i < sizes.length; i++) {
      uint256 snapshot = vm.snapshotState();
      uint256 coins = _buy(base, token, bot, sizes[i]);
      vm.prank(bot);
      (uint256 spent,) = vault.execute();
      assertGt(spent, 0, "the run bought");
      vm.startPrank(bot);
      IERC20(token).approve(address(swapper), coins);
      uint256 back = swapper.sell(key, coins);
      vm.stopPrank();
      assertLt(back, sizes[i], "the bot ends with less ETH than it put in");
      vm.revertToState(snapshot);
    }
  }

  /// @dev A price limit alone bounds the move, not the spend: with the attacker's liquidity under the
  ///      pushed price, an uncapped run sold most of the vault into it. Capped by the locked curve, a
  ///      run spends a sliver and the attacker loses at every push size.
  function test_PushingAndAddingLiquidityCannotDrainABuybackVault() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(149))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    _buy(base, token, ALICE, 5 ether);
    vm.deal(address(vault), 3 ether);
    PoolKey memory key = _poolKey(base, token);

    // 2x, 4x and 10x price pushes
    int24[3] memory pushes = [int24(6_932), 13_863, 23_027];
    for (uint256 i = 0; i < pushes.length; i++) {
      uint256 snapshot = vm.snapshotState();
      JitAttacker attacker = new JitAttacker(IPoolManager(base.poolManager));
      vm.deal(address(attacker), 50 ether);
      attacker.attack(vault, key, pushes[i]);
      assertEq(IERC20(token).balanceOf(address(attacker)), 0, "every coin sold back");
      assertLe(address(attacker).balance, 50 ether, "the attack loses money");
      assertGt(address(vault).balance, 2.8 ether, "the vault keeps almost everything");
      vm.revertToState(snapshot);
    }
  }

  /// @dev A fresh launch opens up to one tick spacing short of its curve. At 1.01 ETH that gap is
  ///      wider than a run's limit, so a run measured from the spot would cross empty range and buy
  ///      nothing; measured from the curve's edge, it crosses the gap and buys at most 0.2% into it.
  function test_BuybackVaultReachesTheCurveFromTheGap() public {
    _vaults();
    IHupLaunchpad.LaunchParams memory p = _params(5_000, bytes32(uint256(153)));
    p.openingValues[0] = 1.01 ether;
    p.openingValues[1] = 1.01 ether;
    address token = _launch(base, p, 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    vm.deal(address(vault), 1 ether);

    // ETH is currency0, so the curve runs at and below its tickUpper and buys lower the price
    (, PositionInfo info) = IPositionManager(base.positionManager).getPoolAndPositionInfo(
      base.factory.getLaunch(token).positionTokenId
    );
    uint160 edge = TickMath.getSqrtPriceAtTick(info.tickUpper());
    uint160 before = _sqrtPrice(base, token);
    assertLt(uint256(edge) * 10_000, uint256(before) * 9_949, "the gap is far wider than one run's limit");

    (uint256 spent, uint256 bought) = vault.execute();
    assertGt(spent, 0, "the run reached the curve");
    assertGt(bought, 0);
    uint160 after_ = _sqrtPrice(base, token);
    assertLt(after_, edge, "inside the curve");
    assertGe(uint256(after_) * 10_000, uint256(edge) * 9_989, "at most 0.2% past the curve's edge");
  }

  /// @dev 2026-11-10 audit: a push costs the pool fee once and every run made at the pushed price
  ///      pays the pusher half the run's impact, so with one run a block a push held three blocks
  ///      paid, and twelve blocks took a whole 3 ETH vault. Runs are now RUN_INTERVAL apart and
  ///      move a fifth of the fee: a push held across six runs, ten minutes, still loses.
  function test_HoldingAPushAcrossRunsLosesMoney() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(156))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    _buy(base, token, ALICE, 5 ether);
    vm.deal(address(vault), 3 ether);
    uint256 interval = vault.RUN_INTERVAL();

    uint256[3] memory pushes = [uint256(5 ether), 20 ether, 50 ether];
    uint256[3] memory runs = [uint256(1), 3, 6];
    for (uint256 i = 0; i < pushes.length; i++) {
      for (uint256 j = 0; j < runs.length; j++) {
        uint256 snapshot = vm.snapshotState();
        _buy(base, token, BAD, pushes[i]);
        // A counter, not block.timestamp: under via-ir a read after vm.warp can come back stale
        uint256 t = block.timestamp;
        for (uint256 n = 0; n < runs[j]; n++) {
          if (n > 0) {
            t += interval;
            vm.warp(t);
            vm.roll(block.number + 1);
          }
          vm.prank(BAD);
          (uint256 spent,) = vault.execute();
          assertGt(spent, 0, "the run bought");
        }
        assertLt(_sellAll(token, BAD), pushes[i], "the pusher ends with less ETH than it put in");
        vm.revertToState(snapshot);
      }
    }
  }

  /// @dev 2026-11-10 audit: the creator gets 80% of a push's fees back through the locker, so at a
  ///      1% impact limit a single run paid them. The factory now keeps the limit at the fee times
  ///      the protocol's share, and the creator loses too, fees counted.
  function test_ACreatorPaidItsFeesBackStillLoses() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(157))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    uint256 id = base.factory.getLaunch(token).positionTokenId;
    HupLaunchpadLocker locker = base.factory.locker();
    _buy(base, token, ALICE, 5 ether);
    locker.collect(id);
    vm.prank(CREATOR);
    locker.claim(address(0), CREATOR);
    vm.deal(address(vault), 3 ether);

    uint256[4] memory pushes = [uint256(2 ether), 5 ether, 20 ether, 50 ether];
    for (uint256 i = 0; i < pushes.length; i++) {
      uint256 snapshot = vm.snapshotState();
      _buy(base, token, CREATOR, pushes[i]);
      vm.prank(CREATOR);
      (uint256 spent,) = vault.execute();
      assertGt(spent, 0, "the run bought");
      uint256 back = _sellAll(token, CREATOR);

      uint256 beforeFees = CREATOR.balance;
      locker.collect(id);
      vm.startPrank(CREATOR);
      locker.claim(address(0), CREATOR);
      locker.claimAsNative(id, CREATOR, 0);
      vm.stopPrank();
      assertLt(back + (CREATOR.balance - beforeFees), pushes[i], "the creator ends with less ETH, fees counted");
      vm.revertToState(snapshot);
    }
  }

  function test_BuybackVaultRunsOnceAnInterval() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(147))), 0);
    HupBuybackVault vault = _buybackVaultFor(token);
    _buy(base, token, ALICE, 5 ether);
    vm.deal(address(vault), 3 ether);

    vault.execute();
    (uint256 left,) = vault.pending();
    assertGt(left, 0, "more than one run's worth waits");
    // A pushed price has to be held a whole interval to catch a second run: the next block is too soon
    uint256 t = block.timestamp;
    uint256 interval = vault.RUN_INTERVAL();
    vm.expectRevert(IHupBuybackVault.AlreadyRan.selector);
    vault.execute();
    vm.roll(block.number + 1);
    vm.warp(t + interval - 1);
    vm.expectRevert(IHupBuybackVault.AlreadyRan.selector);
    vault.execute();
    vm.warp(t + interval);
    (uint256 spent,) = vault.execute();
    assertGt(spent, 0, "the next interval runs again");
  }

  function test_BuybackVaultRefusesBadSettings() public {
    _vaults();
    address token = _launch(base, _params(5_000, bytes32(uint256(146))), 0);
    PoolKey memory key = _poolKey(base, token);
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(base.poolManager, key, address(0xBEEF), 100);
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(base.poolManager, key, token, 5_000);
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(address(0x1234), key, token, 100);
    // Above the 1% fee times the protocol's 20% share, a push could pay its creator; a dynamic fee
    // could fall to nothing
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(base.poolManager, key, token, 21);
    PoolKey memory hooklessKey = key;
    hooklessKey.hooks = IHooks(address(0xD00D));
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(base.poolManager, hooklessKey, token, 20);
    PoolKey memory dynamicKey = key;
    dynamicKey.fee = 0x800000;
    vm.expectRevert(IHupBuybackVault.InvalidConfig.selector);
    buybackVaultFactory.create(base.poolManager, dynamicKey, token, 10);

    HupBuybackVault vault = _buybackVaultFor(token);
    vm.expectRevert(IHupBuybackVault.NothingToDo.selector);
    vault.execute();
    vm.expectRevert(IHupBuybackVault.Unauthorized.selector);
    vault.unlockCallback("");
  }
}
