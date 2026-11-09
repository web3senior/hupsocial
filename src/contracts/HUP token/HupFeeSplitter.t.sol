// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "../launchpad/test/HupLaunchpad.t.sol";
import {HupBuybackVaultFactory} from "../launchpad/src/HupBuybackVaultFactory.sol";
import {HupBuybackVault} from "../launchpad/src/HupBuybackVault.sol";
import {HupFeeSplitter} from "./HupFeeSplitter.sol";
import {IHupFeeSplitter} from "./IHupFeeSplitter.sol";

/// @dev The fee splitter as the launchpad locker's protocol recipient on the Base Sepolia fork: real
///      launches, real trades, real fees. A second launched coin stands in for $HUP.
contract HupFeeSplitterTest is LaunchpadFixture {
  address constant TREASURY = address(0x7EA5);
  address constant KEEPER = address(0x4EE9);

  HupBuybackVaultFactory buybackVaultFactory;
  HupFeeSplitter splitter;
  HupLaunchpadLocker locker;

  function _splitter() internal {
    vm.selectFork(base.fork);
    buybackVaultFactory = new HupBuybackVaultFactory();
    locker = base.factory.locker();
    splitter = new HupFeeSplitter(address(locker), TREASURY, KEEPER, address(buybackVaultFactory), 5_000);
    vm.prank(DEPLOYER);
    locker.transferProtocolRecipient(address(splitter));
  }

  /// @dev A launch with buys and a sell behind it, collected so the locker has credited the protocol.
  function _tradedLaunch(bytes32 _nonce) internal returns (address token, uint256 id) {
    token = _launch(base, _params(5_000, _nonce), 0);
    id = base.factory.getLaunch(token).positionTokenId;
    uint256 coins = _buy(base, token, ALICE, 5 ether);
    Swapper swapper = new Swapper(IPoolManager(base.poolManager));
    PoolKey memory key = _poolKey(base, token);
    vm.startPrank(ALICE);
    IERC20(token).approve(address(swapper), coins / 10);
    swapper.sell(key, coins / 10);
    vm.stopPrank();
    locker.collect(id);
  }

  function _hupVault() internal returns (HupBuybackVault) {
    address hup = _launch(base, _params(5_000, bytes32(uint256(299))), 0);
    return HupBuybackVault(payable(buybackVaultFactory.create(base.poolManager, _poolKey(base, hup), hup, 100)));
  }

  function test_SplitsPairFeesHalfToTheTreasuryHalfHeld() public {
    _splitter();
    _tradedLaunch(bytes32(uint256(290)));
    uint256 owed = locker.claimable(address(splitter), address(0));
    assertGt(owed, 0, "the protocol share of the buy fees");

    vm.prank(address(0xCA11));
    splitter.claim(address(0));
    assertEq(TREASURY.balance, owed - owed / 2, "the treasury is paid at once");
    assertEq(splitter.buybackHeld(address(0)), owed / 2, "the buyback half waits");
    assertEq(address(splitter).balance, owed / 2, "and is all the splitter holds");

    vm.expectRevert(IHupFeeSplitter.NothingToClaim.selector);
    splitter.claim(address(0));
  }

  function test_LaunchCoinFeesOnlyLeaveThroughTheKeepersSale() public {
    _splitter();
    (address token, uint256 id) = _tradedLaunch(bytes32(uint256(291)));
    assertGt(locker.claimable(address(splitter), token), 0, "the protocol share of the sell fees");

    // Never split as coins nobody could spend
    vm.expectRevert(IHupFeeSplitter.LaunchCoin.selector);
    splitter.claim(token);
    vm.expectRevert(IHupFeeSplitter.Unauthorized.selector);
    splitter.convert(id, 0);

    uint256 treasuryBefore = TREASURY.balance;
    vm.prank(KEEPER);
    splitter.convert(id, 1);
    uint256 toTreasury = TREASURY.balance - treasuryBefore;
    assertGt(toTreasury, 0, "the coins sold for ETH, the treasury paid its half");
    assertApproxEqAbs(splitter.buybackHeld(address(0)), toTreasury, 1, "the other half held");
    assertEq(locker.claimable(address(splitter), token), 0, "every coin sold");
  }

  function test_BuybackFundsOnlyReachARealVaultNamedOnce() public {
    _splitter();
    _tradedLaunch(bytes32(uint256(292)));
    splitter.claim(address(0));
    uint256 held = splitter.buybackHeld(address(0));

    vm.expectRevert(IHupFeeSplitter.VaultNotSet.selector);
    splitter.fund(address(0));

    HupBuybackVault vault = _hupVault();
    // The treasury's Safe names it, never the keeper's hot key
    vm.expectRevert(IHupFeeSplitter.Unauthorized.selector);
    splitter.setBuybackVault(address(vault));
    vm.prank(KEEPER);
    vm.expectRevert(IHupFeeSplitter.Unauthorized.selector);
    splitter.setBuybackVault(address(vault));
    vm.startPrank(TREASURY);
    vm.expectRevert(IHupFeeSplitter.NotAVault.selector);
    splitter.setBuybackVault(TREASURY);
    splitter.setBuybackVault(address(vault));
    vm.expectRevert(IHupFeeSplitter.VaultAlreadySet.selector);
    splitter.setBuybackVault(address(vault));
    vm.stopPrank();

    vm.expectRevert(IHupFeeSplitter.WrongCurrency.selector);
    splitter.fund(address(0xBEEF));

    vm.prank(address(0xCA11));
    splitter.fund(address(0));
    assertEq(address(vault).balance, held, "the whole buyback half reaches the vault");
    assertEq(splitter.buybackHeld(address(0)), 0);
    vm.expectRevert(IHupFeeSplitter.NothingToFund.selector);
    splitter.fund(address(0));

    // And the vault turns it into a buy-and-burn anyone can run
    (uint256 spent,) = vault.execute();
    assertGt(spent, 0);
  }

  function test_TheTreasuryReplacesTheKeeper() public {
    _splitter();
    (, uint256 id) = _tradedLaunch(bytes32(uint256(294)));
    address next = address(0x4EE8);

    vm.prank(KEEPER);
    vm.expectRevert(IHupFeeSplitter.Unauthorized.selector);
    splitter.setKeeper(next);
    vm.startPrank(TREASURY);
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    splitter.setKeeper(address(0));
    vm.expectEmit(address(splitter));
    emit IHupFeeSplitter.KeeperSet(KEEPER, next);
    splitter.setKeeper(next);
    vm.stopPrank();
    assertEq(splitter.keeper(), next);

    // A lost or leaked old key converts nothing; the new one does
    vm.prank(KEEPER);
    vm.expectRevert(IHupFeeSplitter.Unauthorized.selector);
    splitter.convert(id, 1);
    vm.prank(next);
    splitter.convert(id, 1);
    assertGt(splitter.buybackHeld(address(0)), 0, "converted and split");
  }

  function test_NobodyCanPushProtocolFeesPastTheSplit() public {
    _splitter();
    (address token,) = _tradedLaunch(bytes32(uint256(293)));
    uint256 owed = locker.claimable(address(splitter), address(0));
    assertGt(owed, 0);

    // Pushing the protocol's row would land it outside the splitter's accounting: refused
    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.claimFor(address(splitter), address(0));
    vm.expectRevert(IHupLaunchpadLocker.Unauthorized.selector);
    locker.claimFor(address(splitter), token);

    // Pair asset sent straight to the splitter is split with the next claim, never stranded
    vm.deal(address(0xCA11), 1 ether);
    vm.prank(address(0xCA11));
    (bool ok,) = address(splitter).call{value: 1 ether}("");
    assertTrue(ok);
    splitter.claim(address(0));
    uint256 total = owed + 1 ether;
    assertEq(splitter.buybackHeld(address(0)), total / 2, "half of everything held");
    assertEq(TREASURY.balance, total - total / 2, "the treasury paid the rest");
    assertEq(address(splitter).balance, total / 2, "nothing unaccounted");

    // With nothing owed in the locker, a stray transfer alone still splits
    vm.deal(address(0xCA11), 0.2 ether);
    vm.prank(address(0xCA11));
    (ok,) = address(splitter).call{value: 0.2 ether}("");
    assertTrue(ok);
    splitter.claim(address(0));
    assertEq(address(splitter).balance, splitter.buybackHeld(address(0)), "only the held share stays");
    vm.expectRevert(IHupFeeSplitter.NothingToClaim.selector);
    splitter.claim(address(0));
  }

  function test_RejectsBadSettings() public {
    vm.selectFork(base.fork);
    address factory = address(new HupBuybackVaultFactory());
    address lockerAddress = address(base.factory.locker());
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    new HupFeeSplitter(address(0), TREASURY, KEEPER, factory, 5_000);
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    new HupFeeSplitter(lockerAddress, address(0), KEEPER, factory, 5_000);
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    new HupFeeSplitter(lockerAddress, TREASURY, address(0), factory, 5_000);
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    new HupFeeSplitter(lockerAddress, TREASURY, KEEPER, address(0), 5_000);
    vm.expectRevert(IHupFeeSplitter.InvalidConfig.selector);
    new HupFeeSplitter(lockerAddress, TREASURY, KEEPER, factory, 10_001);
  }
}
