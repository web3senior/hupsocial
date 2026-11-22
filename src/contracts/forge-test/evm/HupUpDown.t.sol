// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupUpDown } from "../../v2/Extensions/HupUpDown.sol";
import { MockHup } from "./Mocks.sol";

/// @dev Stands in for a Universal Profile: a contract account that stakes and takes LYX back.
contract ProfileLike {
  function bet(HupUpDown updown, uint256 marketId, uint256 epoch, bool up) external payable {
    updown.placeBet{ value: msg.value }(address(0), marketId, epoch, up);
  }

  function claim(HupUpDown updown, uint256 marketId, uint256[] calldata epochs) external {
    updown.claim(address(0), marketId, epochs);
  }

  receive() external payable {}
}

/// @dev A contract account that stakes but refuses the payout.
contract NoPayout {
  function bet(HupUpDown updown, uint256 marketId, uint256 epoch, bool up) external payable {
    updown.placeBet{ value: msg.value }(address(0), marketId, epoch, up);
  }

  function claim(HupUpDown updown, uint256 marketId, uint256[] calldata epochs) external {
    updown.claim(address(0), marketId, epochs);
  }
}

contract HupUpDownTest is TestBase {
  // Divisible by 300, so the first BTC round starts exactly 5 minutes later
  uint256 internal constant T0 = 1_800_000_000;
  uint256 internal constant FIVE_MIN = 300;
  uint256 internal constant E = T0 / FIVE_MIN + 1;

  address internal admin = address(0xA0);
  address internal keeper = address(0xEE);
  address internal alice = address(0xA11CE);
  address internal bob = address(0xB0B);
  address internal carol = address(0xCA201);
  address internal burner = address(0xB012);

  MockHup internal hup;
  HupUpDown internal updown;
  uint256 internal btc;

  function setUp() external {
    vm.warp(T0);
    hup = new MockHup();
    updown = new HupUpDown(address(hup), address(0), admin);

    vm.startPrank(admin);
    updown.grantRole(updown.KEEPER_ROLE(), keeper);
    btc = updown.addMarket("BTC", FIVE_MIN, 1 ether, 100 ether, 1_000 ether, 1_000);
    vm.stopPrank();

    vm.deal(alice, 1_000 ether);
    vm.deal(bob, 1_000 ether);
    vm.deal(carol, 1_000 ether);
    vm.deal(burner, 1_000 ether);
  }

  // --- Helpers ---

  function _bet(address who, uint256 epoch, bool up, uint256 amount) internal {
    vm.prank(who);
    updown.placeBet{ value: amount }(address(0), btc, epoch, up);
  }

  function _post(uint256 epoch, uint256 price) internal {
    uint256[] memory ids = new uint256[](1);
    uint256[] memory epochs = new uint256[](1);
    uint256[] memory prices = new uint256[](1);
    bytes32[] memory hashes = new bytes32[](1);
    ids[0] = btc;
    epochs[0] = epoch;
    prices[0] = price;
    hashes[0] = keccak256("quotes");
    vm.prank(keeper);
    updown.postPrices(ids, epochs, prices, hashes);
  }

  function _epochs(uint256 epoch) internal pure returns (uint256[] memory list) {
    list = new uint256[](1);
    list[0] = epoch;
  }

  function _claim(address who, uint256 epoch) internal {
    vm.prank(who);
    updown.claim(address(0), btc, _epochs(epoch));
  }

  /// @dev Opens round E at `open` and closes it at `close`.
  function _settle(uint256 open, uint256 close) internal {
    vm.warp(E * FIVE_MIN);
    _post(E, open);
    vm.warp((E + 1) * FIVE_MIN);
    _post(E + 1, close);
  }

  function _status(uint256 epoch) internal view returns (HupUpDown.RoundStatus) {
    return updown.getRound(btc, epoch).status;
  }

  // --- Settlement ---

  function test_upWinnerTakesPotMinusFee() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 30 ether);
    _settle(100e8, 101e8);

    assertTrue(_status(E) == HupUpDown.RoundStatus.Settled, "settled");

    uint256 before = alice.balance;
    _claim(alice, E);
    // pot 40, 1% fee 0.4, alice holds the whole Up side
    assertEq(alice.balance - before, 39.6 ether, "alice payout");
    assertEq(updown.accruedFees(), 0.4 ether, "fee accrued once");

    vm.expectRevert(HupUpDown.NothingToClaim.selector);
    _claim(bob, E);

    vm.expectRevert(HupUpDown.NothingToClaim.selector);
    _claim(alice, E);

    vm.prank(admin);
    updown.withdrawFees(carol);
    assertEq(carol.balance, 1_000.4 ether, "fees withdrawn");
    assertEq(address(updown).balance, 0, "nothing left behind");
  }

  function test_winnersSplitProRata() external {
    _bet(alice, E, false, 10 ether);
    _bet(carol, E, false, 30 ether);
    _bet(bob, E, true, 60 ether);
    _settle(100e8, 99e8);

    uint256 aliceBefore = alice.balance;
    uint256 carolBefore = carol.balance;
    _claim(alice, E);
    _claim(carol, E);
    // pot 100, distributable 99, Down side 40
    assertEq(alice.balance - aliceBefore, 24.75 ether, "alice quarter");
    assertEq(carol.balance - carolBefore, 74.25 ether, "carol three quarters");
  }

  function test_tieGoesUp() external {
    _bet(alice, E, true, 5 ether);
    _bet(bob, E, false, 5 ether);
    _settle(100e8, 100e8);

    uint256 before = alice.balance;
    _claim(alice, E);
    assertEq(alice.balance - before, 9.9 ether, "up wins a tie");
  }

  function test_feeSnapshotAtFirstBet() external {
    _bet(alice, E, true, 10 ether);
    vm.prank(admin);
    updown.setFeeBps(1_000);
    _bet(bob, E, false, 10 ether);
    _settle(100e8, 101e8);

    uint256 before = alice.balance;
    _claim(alice, E);
    assertEq(alice.balance - before, 19.8 ether, "round kept the 1% it opened with");
  }

  function test_batchClaimAcrossRounds() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    vm.warp(E * FIVE_MIN);
    _post(E, 100e8);
    _bet(alice, E + 1, true, 10 ether);
    _bet(bob, E + 1, false, 10 ether);
    vm.warp((E + 1) * FIVE_MIN);
    _post(E + 1, 101e8);
    vm.warp((E + 2) * FIVE_MIN);
    _post(E + 2, 102e8);

    assertEq(updown.userEpochCount(btc, alice), 2, "two rounds tracked");
    uint256[] memory epochs = updown.getUserEpochs(btc, alice, 0, 10);
    assertEq(updown.claimable(btc, alice, epochs), 39.6 ether, "claimable preview");

    uint256 before = alice.balance;
    vm.prank(alice);
    updown.claim(address(0), btc, epochs);
    assertEq(alice.balance - before, 39.6 ether, "both rounds paid");
  }

  // --- Refunds ---

  function test_oneSidedRoundRefunds() external {
    _bet(alice, E, true, 10 ether);
    _bet(carol, E, true, 5 ether);
    vm.warp(E * FIVE_MIN);
    assertTrue(_status(E) == HupUpDown.RoundStatus.Refunding, "no Down side");

    uint256 before = alice.balance;
    _claim(alice, E);
    assertEq(alice.balance - before, 10 ether, "full refund");
    assertEq(updown.accruedFees(), 0, "no fee on refunds");
  }

  function test_missingClosePriceRefunds() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    vm.warp(E * FIVE_MIN);
    _post(E, 100e8);

    vm.warp((E + 1) * FIVE_MIN + updown.postWindow());
    assertTrue(_status(E) == HupUpDown.RoundStatus.Live, "still inside the post window");
    vm.warp((E + 1) * FIVE_MIN + updown.postWindow() + 1);
    assertTrue(_status(E) == HupUpDown.RoundStatus.Refunding, "keeper missed it");

    _claim(alice, E);
    _claim(bob, E);
    assertEq(alice.balance, 1_000 ether, "alice whole");
    assertEq(bob.balance, 1_000 ether, "bob whole");
  }

  function test_missingOpenPriceRefunds() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    vm.warp(E * FIVE_MIN + updown.postWindow() + 1);
    assertTrue(_status(E) == HupUpDown.RoundStatus.Refunding, "no price to beat");
  }

  function test_claimedRefundCannotBeSettledLater() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    vm.warp(E * FIVE_MIN);
    _post(E, 100e8);
    vm.warp((E + 1) * FIVE_MIN + updown.postWindow() + 1);
    _claim(bob, E);

    // A longer window would let a late price through; the refund already paid must still hold
    vm.prank(admin);
    updown.setPostWindow(1 hours);
    _post(E + 1, 90e8);
    assertEq(updown.boundaryPrice(btc, E + 1), 90e8, "price stored for the next round");
    assertTrue(_status(E) == HupUpDown.RoundStatus.Refunding, "stays refunding");

    _claim(alice, E);
    assertEq(alice.balance, 1_000 ether, "alice refunded, not paid from bob's stake");
    assertEq(address(updown).balance, 0, "solvent");
  }

  function test_settledRoundNeverFlipsToRefund() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    _settle(100e8, 101e8);
    vm.warp(T0 + 30 days);
    assertTrue(_status(E) == HupUpDown.RoundStatus.Settled, "still settled");
  }

  // --- Betting window and caps ---

  function test_onlyNextRoundTakesBets() external {
    vm.expectRevert(HupUpDown.BettingClosed.selector);
    _bet(alice, E - 1, true, 1 ether);

    vm.expectRevert(HupUpDown.BettingClosed.selector);
    _bet(alice, E + 1, true, 1 ether);

    vm.warp(E * FIVE_MIN - updown.betLockSeconds());
    vm.expectRevert(HupUpDown.BettingClosed.selector);
    _bet(alice, E, true, 1 ether);

    vm.warp(E * FIVE_MIN - updown.betLockSeconds() - 1);
    _bet(alice, E, true, 1 ether);
  }

  function test_capsAndMinimum() external {
    vm.expectRevert(HupUpDown.BetTooSmall.selector);
    _bet(alice, E, true, 0.5 ether);

    _bet(alice, E, true, 60 ether);
    vm.expectRevert(HupUpDown.WalletCapExceeded.selector);
    _bet(alice, E, false, 41 ether);

    vm.prank(admin);
    updown.setMarketLimits(btc, 1 ether, 100 ether, 100 ether, 1_000);
    vm.expectRevert(HupUpDown.RoundCapExceeded.selector);
    _bet(bob, E, false, 41 ether);
    _bet(bob, E, false, 40 ether);
  }

  function test_inactiveMarketRefusesBets() external {
    vm.prank(admin);
    updown.setMarketActive(btc, false);
    vm.expectRevert(HupUpDown.MarketInactive.selector);
    _bet(alice, E, true, 1 ether);
  }

  function test_pauseStopsBetsButNotClaims() external {
    _bet(alice, E, true, 10 ether);
    _bet(bob, E, false, 10 ether);
    vm.prank(admin);
    updown.pause();

    vm.expectRevert();
    _bet(carol, E, true, 1 ether);

    _settle(100e8, 101e8);
    _claim(alice, E);
    assertEq(alice.balance, 1_009.8 ether, "claim works while paused");
  }

  // --- Prices ---

  function test_priceChecks() external {
    vm.expectRevert(HupUpDown.Unauthorized.selector);
    updown.postPrices(new uint256[](0), new uint256[](0), new uint256[](0), new bytes32[](0));

    _post(E, 100e8);
    assertEq(updown.boundaryPrice(btc, E), 0, "too early is skipped");

    vm.warp(E * FIVE_MIN);
    _post(E, 0);
    assertEq(updown.boundaryPrice(btc, E), 0, "zero is skipped");
    _post(E, 100e8);
    _post(E, 200e8);
    assertEq(updown.boundaryPrice(btc, E), 100e8, "first price sticks");

    vm.warp((E + 1) * FIVE_MIN);
    _post(E + 1, 111e8);
    assertEq(updown.boundaryPrice(btc, E + 1), 0, "11% jump rejected at a 10% cap");
    _post(E + 1, 110e8);
    assertEq(updown.boundaryPrice(btc, E + 1), 110e8, "10% jump allowed");

    vm.warp((E + 2) * FIVE_MIN + updown.postWindow() + 1);
    _post(E + 2, 110e8);
    assertEq(updown.boundaryPrice(btc, E + 2), 0, "too late is skipped");
  }

  function test_badLengthsRevert() external {
    vm.prank(keeper);
    vm.expectRevert(HupUpDown.InvalidLength.selector);
    updown.postPrices(new uint256[](1), new uint256[](0), new uint256[](1), new bytes32[](1));
  }

  // --- Markets ---

  function test_marketRules() external {
    vm.startPrank(admin);
    vm.expectRevert(HupUpDown.InvalidValue.selector);
    updown.addMarket("ETH", 7 minutes, 1 ether, 0, 0, 0);

    vm.expectRevert(HupUpDown.MarketExists.selector);
    updown.addMarket("BTC", FIVE_MIN, 1 ether, 0, 0, 0);

    uint256 btcHourly = updown.addMarket("BTC", 1 hours, 1 ether, 0, 0, 0);
    vm.stopPrank();

    assertEq(btcHourly, 2, "same coin, new length");
    assertEq(updown.getMarket(btcHourly).duration, 1 hours, "length stored");

    vm.prank(alice);
    vm.expectRevert(HupUpDown.Unauthorized.selector);
    updown.addMarket("SOL", FIVE_MIN, 1 ether, 0, 0, 0);
  }

  function test_longRoundLengths() external {
    vm.startPrank(admin);
    // Past a day a round must be whole days, and never longer than 30
    vm.expectRevert(HupUpDown.InvalidValue.selector);
    updown.addMarket("ETH", 1 days + 1 hours, 1 ether, 0, 0, 0);
    vm.expectRevert(HupUpDown.InvalidValue.selector);
    updown.addMarket("ETH", 31 days, 1 ether, 0, 0, 0);

    uint256 daily = updown.addMarket("ETH", 1 days, 1 ether, 0, 0, 0);
    uint256 weekly = updown.addMarket("ETH", 7 days, 1 ether, 0, 0, 0);
    uint256 monthly = updown.addMarket("ETH", 30 days, 1 ether, 0, 0, 0);
    vm.stopPrank();

    assertEq(updown.getMarket(daily).duration, 1 days, "daily stored");
    assertEq(updown.getMarket(weekly).duration, 7 days, "weekly stored");
    assertEq(updown.getMarket(monthly).duration, 30 days, "monthly stored");
    assertEq(updown.MAX_DURATION(), 30 days, "cap");
    assertEq(keccak256(bytes(updown.version())), keccak256("2.0.0"), "version");
  }

  function test_weeklyRoundSettles() external {
    vm.prank(admin);
    uint256 weekly = updown.addMarket("ETH", 7 days, 1 ether, 0, 0, 0);
    uint256 epoch = T0 / 7 days + 1;
    assertEq(updown.getMarket(weekly).firstEpoch, epoch, "first round is the next week");

    // A whole week of betting, open until betLockSeconds before the round starts
    vm.warp(epoch * 7 days - 11);
    vm.prank(alice);
    updown.placeBet{ value: 10 ether }(address(0), weekly, epoch, true);
    vm.prank(bob);
    updown.placeBet{ value: 30 ether }(address(0), weekly, epoch, false);

    uint256[] memory ids = new uint256[](1);
    uint256[] memory epochs = new uint256[](1);
    uint256[] memory prices = new uint256[](1);
    bytes32[] memory hashes = new bytes32[](1);
    ids[0] = weekly;

    vm.warp(epoch * 7 days);
    epochs[0] = epoch;
    prices[0] = 3_000e8;
    vm.prank(keeper);
    updown.postPrices(ids, epochs, prices, hashes);
    assertTrue(updown.getRound(weekly, epoch).status == HupUpDown.RoundStatus.Live, "live all week");

    vm.warp((epoch + 1) * 7 days);
    epochs[0] = epoch + 1;
    prices[0] = 3_100e8;
    vm.prank(keeper);
    updown.postPrices(ids, epochs, prices, hashes);
    assertTrue(updown.getRound(weekly, epoch).status == HupUpDown.RoundStatus.Settled, "settled");
    assertEq(updown.getRound(weekly, epoch).endsAt - updown.getRound(weekly, epoch).startsAt, 7 days, "a week long");

    uint256 before = alice.balance;
    vm.prank(alice);
    updown.claim(address(0), weekly, _epochs(epoch));
    assertEq(alice.balance - before, 39.6 ether, "alice takes the pot minus 1%");
  }

  // --- Callers ---

  function test_universalProfileCanBetAndClaim() external {
    ProfileLike profile = new ProfileLike();
    vm.deal(address(profile), 0);
    vm.prank(alice);
    profile.bet{ value: 10 ether }(updown, btc, E, true);
    _bet(bob, E, false, 10 ether);
    _settle(100e8, 101e8);

    profile.claim(updown, btc, _epochs(E));
    assertEq(address(profile).balance, 19.8 ether, "contract account paid");
  }

  function test_rejectingReceiverKeepsStake() external {
    NoPayout account = new NoPayout();
    vm.prank(alice);
    account.bet{ value: 10 ether }(updown, btc, E, true);
    _bet(bob, E, false, 10 ether);
    _settle(100e8, 101e8);

    vm.expectRevert(HupUpDown.TransferFailed.selector);
    account.claim(updown, btc, _epochs(E));
    assertEq(updown.claimable(btc, address(account), _epochs(E)), 19.8 ether, "still claimable");
  }

  function test_burnerSessionBetsForOwner() external {
    hup.setSession(carol, burner, T0 + 1 days);
    vm.prank(burner);
    updown.placeBet{ value: 10 ether }(carol, btc, E, true);
    _bet(bob, E, false, 10 ether);
    assertEq(updown.getPosition(btc, E, carol).up, 10 ether, "credited to owner");

    _settle(100e8, 101e8);
    uint256 before = carol.balance;
    vm.prank(burner);
    updown.claim(carol, btc, _epochs(E));
    assertEq(carol.balance - before, 19.8 ether, "owner paid, not the burner");

    vm.prank(alice);
    vm.expectRevert(HupUpDown.Unauthorized.selector);
    updown.claim(carol, btc, _epochs(E));
  }

  function test_plainTransferRefused() external {
    vm.prank(alice);
    (bool ok, ) = address(updown).call{ value: 1 ether }("");
    assertFalse(ok, "receive reverts");
  }
}
