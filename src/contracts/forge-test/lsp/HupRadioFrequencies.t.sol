// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupRadioFrequencies } from "../../v2/Extensions/HupRadioFrequencies.sol";

/// @dev Stands in for a Universal Profile: a contract account that pays, holds and receives LYX.
contract ProfileLike {
  function mint(HupRadioFrequencies radio, uint256 freq) external payable {
    radio.mint{ value: msg.value }(freq);
  }

  function renew(HupRadioFrequencies radio, uint256 freq) external payable {
    radio.renew{ value: msg.value }(freq);
  }

  receive() external payable {}
}

/// @dev A contract account that cannot take LYX back.
contract NoRefund {
  function mint(HupRadioFrequencies radio, uint256 freq) external payable {
    radio.mint{ value: msg.value }(freq);
  }
}

contract HupRadioFrequenciesTest is TestBase {
  uint256 internal constant MINT = 10 ether;
  uint256 internal constant RENEW = 8 ether;

  address internal owner = address(0x0A11CE);
  address internal holder = address(0x4011D3);
  address internal buyer = address(0xB0B);
  address internal stranger = address(0x574311);

  HupRadioFrequencies internal radio;

  function setUp() external {
    radio = new HupRadioFrequencies(owner, MINT, RENEW, bytes("meta"), bytes("base"));
    vm.deal(holder, 1_000 ether);
    vm.deal(buyer, 1_000 ether);
    vm.deal(stranger, 1_000 ether);
    vm.warp(1_800_000_000);
  }

  function _id(uint256 freq) internal pure returns (bytes32) {
    return bytes32(freq);
  }

  // --- Minting ---

  function test_mint_holdsAYearAndKeepsThePayment() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);

    assertEq(radio.tokenOwnerOf(_id(999)), holder, "holder owns 99.9");
    assertEq(radio.expiresAt(_id(999)), block.timestamp + 365 days, "a year");
    assertEq(uint256(radio.statusOf(999)), 1, "held");
    assertEq(address(radio).balance, MINT, "payment kept in the contract");
  }

  function test_mint_refundsExcessAndRejectsUnderpayment() external {
    uint256 before = holder.balance;
    vm.prank(holder);
    radio.mint{ value: MINT + 3 ether }(880);
    assertEq(holder.balance, before - MINT, "only the price is taken");

    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.InsufficientPayment.selector, MINT, MINT - 1));
    radio.mint{ value: MINT - 1 }(881);
  }

  function test_mint_onlyOnTheDial() external {
    vm.startPrank(holder);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.InvalidFrequency.selector, 879));
    radio.mint{ value: MINT }(879);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.InvalidFrequency.selector, 1081));
    radio.mint{ value: MINT }(1081);
    radio.mint{ value: MINT }(1080);
    vm.stopPrank();
    assertEq(radio.tokenOwnerOf(_id(1080)), holder, "108.0 is on the dial");
  }

  function test_mint_heldFrequencyCannotBeTakenUntilGraceEnds() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    uint256 expiry = radio.expiresAt(_id(999));

    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.FrequencyHeld.selector, 999, expiry));
    radio.mint{ value: MINT }(999);

    // In grace: still not claimable
    vm.warp(expiry + 3 days);
    assertEq(uint256(radio.statusOf(999)), 2, "grace");
    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.FrequencyHeld.selector, 999, expiry));
    radio.mint{ value: MINT }(999);
  }

  // --- Claiming a lapsed frequency ---

  function test_claim_movesTheTokenFromTheLapsedHolder() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    vm.warp(radio.expiresAt(_id(999)) + 7 days + 1);
    assertEq(uint256(radio.statusOf(999)), 0, "free again");

    vm.prank(buyer);
    radio.mint{ value: MINT }(999);
    assertEq(radio.tokenOwnerOf(_id(999)), buyer, "claimed");
    assertEq(radio.expiresAt(_id(999)), block.timestamp + 365 days, "a fresh year");
    assertEq(radio.balanceOf(holder), 0, "lapsed holder no longer has it");
  }

  function test_lapsedFrequency_cannotBeTraded() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    vm.warp(radio.expiresAt(_id(999)) + 7 days + 1);

    vm.prank(holder);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.FrequencyLapsed.selector, 999));
    radio.transfer(holder, buyer, _id(999), true, "");
  }

  // --- Renewing ---

  function test_renew_addsToWhatIsLeftAndAnyoneCanPay() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    uint256 expiry = radio.expiresAt(_id(999));

    // Early renewal stacks on the remaining time, paid by a listener; the token does not move
    vm.warp(expiry - 100 days);
    vm.prank(stranger);
    radio.renew{ value: RENEW }(999);
    assertEq(radio.expiresAt(_id(999)), expiry + 365 days, "stacked on what was left");
    assertEq(radio.tokenOwnerOf(_id(999)), holder, "still the holder's");
  }

  function test_renew_inGraceStartsFromNow() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    vm.warp(radio.expiresAt(_id(999)) + 2 days);

    vm.prank(holder);
    radio.renew{ value: RENEW }(999);
    assertEq(radio.expiresAt(_id(999)), block.timestamp + 365 days, "from now");
    assertEq(uint256(radio.statusOf(999)), 1, "held again");
  }

  function test_renew_refusesUnmintedLapsedAndUnderpaid() external {
    vm.startPrank(holder);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.FrequencyNotMinted.selector, 999));
    radio.renew{ value: RENEW }(999);

    radio.mint{ value: MINT }(999);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.InsufficientPayment.selector, RENEW, 1));
    radio.renew{ value: 1 }(999);

    vm.warp(radio.expiresAt(_id(999)) + 7 days + 1);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.FrequencyLapsed.selector, 999));
    radio.renew{ value: RENEW }(999);
    vm.stopPrank();
  }

  // --- Trading ---

  function test_transfer_handsOverTheStationWithItsTimeLeft() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);
    uint256 expiry = radio.expiresAt(_id(999));

    vm.prank(holder);
    radio.transfer(holder, buyer, _id(999), true, "");
    assertEq(radio.tokenOwnerOf(_id(999)), buyer, "sold");
    assertEq(radio.expiresAt(_id(999)), expiry, "the paid year goes with it");

    // A marketplace acts as an operator, the way HupTrade does
    vm.prank(buyer);
    radio.authorizeOperator(stranger, _id(999), "");
    vm.prank(stranger);
    radio.transfer(buyer, holder, _id(999), true, "");
    assertEq(radio.tokenOwnerOf(_id(999)), holder, "operator moved it");
  }

  // --- Smart accounts ---

  function test_profileLikeContract_mintsRenewsAndGetsRefunds() external {
    ProfileLike profile = new ProfileLike();
    vm.deal(address(profile), 0);

    vm.deal(stranger, 100 ether);
    vm.prank(stranger);
    profile.mint{ value: MINT + 1 ether }(radio, 1013);
    assertEq(radio.tokenOwnerOf(_id(1013)), address(profile), "the contract account holds it");
    assertEq(address(profile).balance, 1 ether, "excess refunded to the contract account");

    vm.prank(stranger);
    profile.renew{ value: RENEW }(radio, 1013);
    assertEq(radio.expiresAt(_id(1013)), block.timestamp + 730 days, "renewed by the contract account");
  }

  function test_refundToAccountThatRejectsLyx_revertsWholeCall() external {
    NoRefund account = new NoRefund();
    vm.prank(stranger);
    vm.expectRevert(HupRadioFrequencies.RefundFailed.selector);
    account.mint{ value: MINT + 1 }(radio, 1013);

    // Exact payment needs no refund and goes through
    vm.prank(stranger);
    account.mint{ value: MINT }(radio, 1013);
    assertEq(radio.tokenOwnerOf(_id(1013)), address(account), "exact payment mints");
  }

  // --- Owner ---

  function test_setPrices_ownerOnly() external {
    vm.prank(stranger);
    vm.expectRevert();
    radio.setPrices(1, 1);

    vm.prank(owner);
    radio.setPrices(20 ether, 15 ether);
    assertEq(radio.mintPrice(), 20 ether, "mint price");
    assertEq(radio.renewPrice(), 15 ether, "renew price");

    vm.prank(holder);
    vm.expectRevert(abi.encodeWithSelector(HupRadioFrequencies.InsufficientPayment.selector, 20 ether, MINT));
    radio.mint{ value: MINT }(999);
  }

  function test_withdraw_ownerOnlyAndToContractAccounts() external {
    vm.prank(holder);
    radio.mint{ value: MINT }(999);

    vm.prank(stranger);
    vm.expectRevert();
    radio.withdraw(payable(stranger), MINT);

    ProfileLike treasury = new ProfileLike();
    vm.prank(owner);
    radio.withdraw(payable(address(treasury)), MINT);
    assertEq(address(treasury).balance, MINT, "a contract account receives it");
    assertEq(address(radio).balance, 0, "emptied");
  }

  function test_metadataAndIdentity() external view {
    assertEq(radio.tokenIdOf(999), _id(999), "token id is the frequency");
    assertEq(radio.owner(), owner, "owner");
  }
}
