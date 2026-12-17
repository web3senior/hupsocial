// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupIslandOffers } from "../../island/HupIslandOffers.sol";

/// @dev A Universal Profile in miniature: acts through `execute` and spends past the gas stipend
/// when it receives, like a UP's LSP1 delegate.
contract OffersProfile {
  address public immutable controller;
  uint256 public received;
  uint256[20] private scratch;

  constructor(address controller_) {
    controller = controller_;
  }

  function execute(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
    require(msg.sender == controller, "not controller");
    (bool ok, bytes memory result) = target.call{ value: value }(data);
    if (!ok) {
      assembly {
        revert(add(result, 32), mload(result))
      }
    }
    return result;
  }

  receive() external payable {
    for (uint256 i = 0; i < scratch.length; i++) scratch[i] = block.number + i;
    received += msg.value;
  }
}

/// @dev A buyer whose account refuses refunds (until told to take them).
contract StubbornBuyer {
  bool public open;

  function offer(HupIslandOffers offers, uint256 plot, uint256 expiresAt) external payable returns (uint256) {
    return offers.makeOffer{ value: msg.value }(plot, expiresAt);
  }

  function withdraw(HupIslandOffers offers, uint256 id) external {
    offers.withdrawOffer(id);
  }

  function collect(HupIslandOffers offers, address to) external {
    offers.withdrawOwed(to);
  }

  receive() external payable {
    require(open, "no");
  }
}

/// @dev A seller who tries to accept a second offer while being paid for the first.
contract GreedySeller {
  HupIslandOffers public offers;
  uint256 public secondId;
  uint256 public deadline;
  bytes public secondTicket;
  bool public tried;
  bool public reentered;

  function arm(HupIslandOffers offers_, uint256 secondId_, uint256 deadline_, bytes calldata ticket) external {
    offers = offers_;
    secondId = secondId_;
    deadline = deadline_;
    secondTicket = ticket;
  }

  function accept(uint256 id, uint256 deadline_, bytes calldata ticket) external {
    offers.acceptOffer(id, deadline_, ticket);
  }

  receive() external payable {
    if (tried || address(offers) == address(0)) return;
    tried = true;
    try offers.acceptOffer(secondId, deadline, secondTicket) {
      reentered = true;
    } catch {}
  }
}

contract HupIslandOffersTest is TestBase {
  event OfferMade(uint256 indexed offerId, address indexed buyer, uint256 indexed plot, uint256 price, uint256 expiresAt, uint256 feeBps);
  event OfferAccepted(uint256 indexed offerId, address indexed seller, address indexed buyer, uint256 plot, uint256 price, uint256 fee);
  event OfferClosed(uint256 indexed offerId, address indexed buyer, uint256 indexed plot, HupIslandOffers.Status status, uint256 refund);

  HupIslandOffers internal offers;
  uint256 internal constant SIGNER_KEY = 0x5157;
  address internal signerAddress;
  address internal owner = address(0xA11CE);
  address internal treasury = address(0x7EA5);
  address internal buyer = address(0xB0B);
  address internal buyer2 = address(0xB0B2);
  address internal seller = address(0x5E11);
  uint256 internal constant PLOT = 7;

  function setUp() public {
    vm.warp(1_800_000_000);
    signerAddress = vm.addr(SIGNER_KEY);
    offers = new HupIslandOffers(owner, signerAddress, treasury, 500);
    vm.deal(buyer, 100 ether);
    vm.deal(buyer2, 100 ether);
  }

  // --- Helpers ---

  function _ticket(HupIslandOffers.Action action, uint256 id, address who, uint256 deadline) internal view returns (bytes memory) {
    return _ticketWith(SIGNER_KEY, action, id, PLOT, who, offers.plotEpoch(PLOT), deadline);
  }

  function _ticketWith(uint256 key, HupIslandOffers.Action action, uint256 id, uint256 plot, address who, uint256 epoch, uint256 deadline) internal view returns (bytes memory) {
    (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, offers.ticketDigest(action, id, plot, who, epoch, deadline));
    return abi.encodePacked(r, s, v);
  }

  function _offer(address from, uint256 price) internal returns (uint256 id) {
    vm.prank(from);
    id = offers.makeOffer{ value: price }(PLOT, block.timestamp + 30 days);
  }

  function _accept(uint256 id, address who) internal {
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, id, who, deadline);
    vm.prank(who);
    offers.acceptOffer(id, deadline, ticket);
  }

  // --- Making offers ---

  function test_anOfferHoldsItsFullPrice() external {
    uint256 expiresAt = block.timestamp + 30 days;
    vm.expectEmit(true, true, true, true);
    emit OfferMade(1, buyer, PLOT, 10 ether, expiresAt, 500);
    vm.prank(buyer);
    uint256 id = offers.makeOffer{ value: 10 ether }(PLOT, expiresAt);

    assertEq(id, 1, "first id");
    assertEq(address(offers).balance, 10 ether, "the price is held");
    assertEq(buyer.balance, 90 ether, "taken from the buyer");
    HupIslandOffers.Offer memory offer = offers.getOffer(id);
    assertEq(offer.buyer, buyer, "buyer");
    assertEq(uint256(offer.plot), PLOT, "plot");
    assertEq(uint256(offer.price), 10 ether, "price");
    assertTrue(offer.status == HupIslandOffers.Status.Open, "open");
    assertEq(offers.openOfferOf(PLOT, buyer), id, "the buyer's open offer");
    assertEq(offers.offersByBuyer(buyer).length, 1, "listed by buyer");
    assertEq(offers.offersOnPlot(PLOT).length, 1, "listed by island");
  }

  function test_aNewOfferOnTheSameIslandReplacesAndRefundsTheOldOne() external {
    uint256 first = _offer(buyer, 5 ether);
    vm.expectEmit(true, true, true, true);
    emit OfferClosed(first, buyer, PLOT, HupIslandOffers.Status.Withdrawn, 5 ether);
    uint256 second = _offer(buyer, 8 ether);

    assertEq(address(offers).balance, 8 ether, "only the new offer is held");
    assertEq(buyer.balance, 92 ether, "the old price came back");
    assertTrue(offers.getOffer(first).status == HupIslandOffers.Status.Withdrawn, "old one closed");
    assertEq(offers.openOfferOf(PLOT, buyer), second, "the new one is open");
  }

  function test_offersOnDifferentIslandsEachHoldTheirOwnFunds() external {
    vm.startPrank(buyer);
    offers.makeOffer{ value: 3 ether }(1, block.timestamp + 1 days);
    offers.makeOffer{ value: 4 ether }(2, block.timestamp + 1 days);
    offers.makeOffer{ value: 5 ether }(3, block.timestamp + 1 days);
    vm.stopPrank();
    assertEq(address(offers).balance, 12 ether, "every offer is funded");
    assertEq(offers.offersByBuyer(buyer).length, 3, "three offers");
  }

  function test_refusesBadOffers() external {
    vm.startPrank(buyer);
    vm.expectRevert(HupIslandOffers.PriceOutOfRange.selector);
    offers.makeOffer{ value: 0.001 ether }(PLOT, block.timestamp + 1 days);
    vm.expectRevert(HupIslandOffers.BadPlot.selector);
    offers.makeOffer{ value: 1 ether }(0, block.timestamp + 1 days);
    vm.expectRevert(HupIslandOffers.BadPlot.selector);
    offers.makeOffer{ value: 1 ether }(70_000, block.timestamp + 1 days);
    vm.expectRevert(HupIslandOffers.BadExpiry.selector);
    offers.makeOffer{ value: 1 ether }(PLOT, block.timestamp);
    vm.expectRevert(HupIslandOffers.BadExpiry.selector);
    offers.makeOffer{ value: 1 ether }(PLOT, block.timestamp + 91 days);
    vm.stopPrank();
  }

  function test_refusesPlainTransfers() external {
    vm.prank(buyer);
    (bool ok, ) = address(offers).call{ value: 1 ether }("");
    assertFalse(ok, "plain LYX is refused");
  }

  // --- Accepting ---

  function test_acceptingPaysTheSellerAtOnce() external {
    uint256 id = _offer(buyer, 10 ether);
    vm.expectEmit(true, true, true, true);
    emit OfferAccepted(id, seller, buyer, PLOT, 10 ether, 0.5 ether);
    _accept(id, seller);

    assertEq(seller.balance, 9.5 ether, "seller gets the price less 5%");
    assertEq(treasury.balance, 0.5 ether, "treasury gets the fee");
    assertEq(address(offers).balance, 0, "nothing left held");
    HupIslandOffers.Offer memory offer = offers.getOffer(id);
    assertTrue(offer.status == HupIslandOffers.Status.Accepted, "accepted");
    assertEq(offer.seller, seller, "seller kept");
    assertEq(uint256(offer.settledBlock), block.number, "settled block kept");
    assertEq(offers.plotEpoch(PLOT), 1, "the island's epoch moved on");
    assertEq(offers.openOfferOf(PLOT, buyer), 0, "no longer open");
  }

  function test_theFeeIsTheOneWhenTheOfferWasMade() external {
    uint256 id = _offer(buyer, 10 ether);
    vm.prank(owner);
    offers.setFee(1000);
    _accept(id, seller);
    assertEq(seller.balance, 9.5 ether, "the 5% the offer was made at");
    assertEq(treasury.balance, 0.5 ether, "not the new 10%");
  }

  function test_aTicketForTheSecondOfferOnAnIslandDiesWithTheFirstAccept() external {
    uint256 first = _offer(buyer, 10 ether);
    uint256 second = _offer(buyer2, 9 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    // Both tickets issued in the same epoch: only one of them can ever be used
    bytes memory ticketA = _ticket(HupIslandOffers.Action.Accept, first, seller, deadline);
    bytes memory ticketB = _ticket(HupIslandOffers.Action.Accept, second, seller, deadline);
    vm.startPrank(seller);
    offers.acceptOffer(first, deadline, ticketA);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(second, deadline, ticketB);
    vm.stopPrank();
    assertTrue(offers.getOffer(second).status == HupIslandOffers.Status.Open, "the other offer stays open");
    assertEq(address(offers).balance, 9 ether, "and stays held");
  }

  function test_theNewOwnerCanAcceptTheOffersLeftOnTheIsland() external {
    _accept(_offer(buyer, 10 ether), seller);
    uint256 second = _offer(buyer2, 12 ether);
    // The island is the first buyer's now: a ticket for the new epoch, in their name
    _accept(second, buyer);
    assertEq(buyer.balance, 90 ether + 11.4 ether, "the new owner was paid");
    assertEq(offers.plotEpoch(PLOT), 2, "epoch 2");
  }

  function test_aTicketOnlyWorksForItsCaller() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, id, seller, deadline);
    vm.prank(address(0xBAD));
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, deadline, ticket);
  }

  function test_refusesForgedExpiredAndOverlongTickets() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory forged = _ticketWith(0xBAD, HupIslandOffers.Action.Accept, id, PLOT, seller, 0, deadline);
    vm.startPrank(seller);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, deadline, forged);

    // A decline ticket can't accept
    bytes memory decline = _ticket(HupIslandOffers.Action.Decline, id, seller, deadline);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, deadline, decline);

    bytes memory late = _ticket(HupIslandOffers.Action.Accept, id, seller, deadline);
    vm.warp(deadline + 1);
    vm.expectRevert(HupIslandOffers.TicketExpired.selector);
    offers.acceptOffer(id, deadline, late);

    uint256 far = block.timestamp + 2 hours;
    bytes memory overlong = _ticket(HupIslandOffers.Action.Accept, id, seller, far);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, far, overlong);
    vm.stopPrank();
  }

  function test_refusesMalleableSignatures() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    (uint8 v, bytes32 r, bytes32 s) = vm.sign(SIGNER_KEY, offers.ticketDigest(HupIslandOffers.Action.Accept, id, PLOT, seller, 0, deadline));
    uint256 n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
    bytes memory twin = abi.encodePacked(r, bytes32(n - uint256(s)), v == 27 ? uint8(28) : uint8(27));
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, deadline, twin);
  }

  function test_cannotAcceptYourOwnExpiredOrClosedOffer() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory own = _ticket(HupIslandOffers.Action.Accept, id, buyer, deadline);
    vm.prank(buyer);
    vm.expectRevert(HupIslandOffers.OwnOffer.selector);
    offers.acceptOffer(id, deadline, own);

    vm.warp(block.timestamp + 31 days);
    deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, id, seller, deadline);
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.OfferExpired.selector);
    offers.acceptOffer(id, deadline, ticket);

    vm.prank(buyer);
    offers.withdrawOffer(id);
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.OfferNotOpen.selector);
    offers.acceptOffer(id, deadline, ticket);
    vm.expectRevert(HupIslandOffers.NoSuchOffer.selector);
    offers.acceptOffer(99, deadline, ticket);
  }

  function test_reentryCannotTakeASecondOffer() external {
    GreedySeller greedy = new GreedySeller();
    uint256 first = _offer(buyer, 10 ether);
    uint256 second = _offer(buyer2, 9 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    greedy.arm(offers, second, deadline, _ticket(HupIslandOffers.Action.Accept, second, address(greedy), deadline));
    greedy.accept(first, deadline, _ticket(HupIslandOffers.Action.Accept, first, address(greedy), deadline));
    assertTrue(greedy.tried(), "it tried");
    assertFalse(greedy.reentered(), "and failed");
    assertTrue(offers.getOffer(second).status == HupIslandOffers.Status.Open, "the second offer is untouched");
  }

  function test_universalProfileBuyerAndSeller() external {
    OffersProfile buyerProfile = new OffersProfile(address(0xC0));
    OffersProfile sellerProfile = new OffersProfile(address(0xC1));
    vm.deal(address(buyerProfile), 5 ether);
    vm.prank(address(0xC0));
    buyerProfile.execute(address(offers), 2 ether, abi.encodeCall(HupIslandOffers.makeOffer, (PLOT, block.timestamp + 1 days)));
    assertEq(offers.getOffer(1).buyer, address(buyerProfile), "the profile is the buyer, not its controller");

    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, 1, address(sellerProfile), deadline);
    vm.prank(address(0xC1));
    sellerProfile.execute(address(offers), 0, abi.encodeCall(HupIslandOffers.acceptOffer, (1, deadline, ticket)));
    assertEq(sellerProfile.received(), 1.9 ether, "a profile seller is paid past the gas stipend");
  }

  // --- Ways out ---

  function test_theBuyerCanWithdrawAnyTime() external {
    uint256 id = _offer(buyer, 10 ether);
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.NotBuyer.selector);
    offers.withdrawOffer(id);
    vm.prank(buyer);
    offers.withdrawOffer(id);
    assertEq(buyer.balance, 100 ether, "all of it back");
    assertTrue(offers.getOffer(id).status == HupIslandOffers.Status.Withdrawn, "withdrawn");
  }

  function test_declineRefundsTheBuyer() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Decline, id, seller, deadline);
    vm.expectEmit(true, true, true, true);
    emit OfferClosed(id, buyer, PLOT, HupIslandOffers.Status.Declined, 10 ether);
    vm.prank(seller);
    offers.declineOffer(id, deadline, ticket);
    assertEq(buyer.balance, 100 ether, "refunded");
    assertEq(offers.plotEpoch(PLOT), 0, "a decline doesn't move the epoch");
  }

  function test_anyoneCanRefundAnExpiredOfferToItsBuyer() external {
    uint256 id = _offer(buyer, 10 ether);
    vm.expectRevert(HupIslandOffers.OfferNotExpired.selector);
    offers.refundExpired(id);
    vm.warp(block.timestamp + 30 days);
    vm.prank(address(0x5EE));
    offers.refundExpired(id);
    assertEq(buyer.balance, 100 ether, "the buyer got it, not the caller");
    assertTrue(offers.getOffer(id).status == HupIslandOffers.Status.Expired, "expired");
  }

  function test_waysOutStayOpenWhilePaused() external {
    uint256 a = _offer(buyer, 1 ether);
    uint256 b = _offer(buyer2, 2 ether);
    vm.prank(owner);
    offers.setPaused(true);

    vm.prank(buyer);
    vm.expectRevert(HupIslandOffers.IsPaused.selector);
    offers.makeOffer{ value: 1 ether }(9, block.timestamp + 1 days);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, a, seller, deadline);
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.IsPaused.selector);
    offers.acceptOffer(a, deadline, ticket);

    vm.prank(buyer);
    offers.withdrawOffer(a);
    bytes memory decline = _ticket(HupIslandOffers.Action.Decline, b, seller, deadline);
    vm.prank(seller);
    offers.declineOffer(b, deadline, decline);
    assertEq(address(offers).balance, 0, "everything went back while paused");
  }

  function test_aRefusedRefundIsKeptForTheBuyer() external {
    StubbornBuyer stubborn = new StubbornBuyer();
    vm.deal(address(this), 5 ether);
    uint256 id = stubborn.offer{ value: 3 ether }(offers, PLOT, block.timestamp + 1 days);
    // The seller's decline still goes through; the refund waits for the buyer
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Decline, id, seller, deadline);
    vm.prank(seller);
    offers.declineOffer(id, deadline, ticket);
    assertEq(offers.owed(address(stubborn)), 3 ether, "kept for them");

    vm.expectRevert(HupIslandOffers.NothingOwed.selector);
    offers.withdrawOwed(address(this));
    stubborn.collect(offers, address(0xCAFE));
    assertEq(address(0xCAFE).balance, 3 ether, "sent where they asked");
    assertEq(offers.owed(address(stubborn)), 0, "nothing left owed");
  }

  // --- Admin ---

  function test_onlyTheOwnerCanChangeSettings() external {
    vm.startPrank(buyer);
    vm.expectRevert(HupIslandOffers.NotOwner.selector);
    offers.setFee(100);
    vm.expectRevert(HupIslandOffers.NotOwner.selector);
    offers.setSigner(buyer);
    vm.expectRevert(HupIslandOffers.NotOwner.selector);
    offers.setTreasury(buyer);
    vm.expectRevert(HupIslandOffers.NotOwner.selector);
    offers.setPaused(true);
    vm.expectRevert(HupIslandOffers.NotOwner.selector);
    offers.transferOwnership(buyer);
    vm.stopPrank();

    vm.startPrank(owner);
    vm.expectRevert(HupIslandOffers.FeeTooHigh.selector);
    offers.setFee(1001);
    vm.expectRevert(HupIslandOffers.ZeroAddress.selector);
    offers.setSigner(address(0));
    vm.stopPrank();
  }

  function test_rotatingTheSignerVoidsItsTickets() external {
    uint256 id = _offer(buyer, 10 ether);
    uint256 deadline = block.timestamp + 10 minutes;
    bytes memory ticket = _ticket(HupIslandOffers.Action.Accept, id, seller, deadline);
    vm.prank(owner);
    offers.setSigner(address(0x1234));
    vm.prank(seller);
    vm.expectRevert(HupIslandOffers.BadTicket.selector);
    offers.acceptOffer(id, deadline, ticket);
  }
}
