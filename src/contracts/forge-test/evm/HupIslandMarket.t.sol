// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupIslandMarket } from "../../island/HupIslandMarket.sol";

/// @dev A smart contract account in the shape of a Universal Profile: it pays through `execute`
/// (so the market sees the account, not its controller, as `msg.sender`) and spends well past the
/// 2300 gas stipend when it receives, like a UP's LSP1 delegate does.
contract MockProfile {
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

contract Refuser {
  receive() external payable {
    revert("no");
  }
}

/// @dev A seller that tries to pay through the market again while being paid.
contract Reenterer {
  HupIslandMarket public market;
  bool public tried;
  bool public reentered;

  function arm(HupIslandMarket market_) external {
    market = market_;
  }

  receive() external payable {
    if (tried) return;
    tried = true;
    try market.pay{ value: 1 }(bytes32("again"), address(0xBEEF)) {
      reentered = true;
    } catch {}
  }
}

contract HupIslandMarketTest is TestBase {
  event Paid(bytes32 indexed orderId, address indexed buyer, address indexed seller, uint256 amount, uint256 fee);

  HupIslandMarket internal market;
  address internal owner = address(0xA11CE);
  address internal treasury = address(0x7EA5);
  address internal buyer = address(0xB0B);
  address internal seller = address(0x5E11);
  bytes32 internal constant ORDER = bytes32(uint256(0x1234));

  function setUp() public {
    market = new HupIslandMarket(owner, treasury, 500);
    vm.deal(buyer, 100 ether);
  }

  function test_splitsThePaymentAndRecordsTheOrder() external {
    vm.expectEmit(true, true, true, true);
    emit Paid(ORDER, buyer, seller, 10 ether, 0.5 ether);
    vm.prank(buyer);
    market.pay{ value: 10 ether }(ORDER, seller);

    assertEq(seller.balance, 9.5 ether, "seller gets the price less 5%");
    assertEq(treasury.balance, 0.5 ether, "treasury gets the fee");
    assertEq(address(market).balance, 0, "market keeps nothing");
  }

  function test_noFeeSendsEverythingToTheSeller() external {
    vm.prank(owner);
    market.setFee(0);
    vm.prank(buyer);
    market.pay{ value: 3 ether }(ORDER, seller);
    assertEq(seller.balance, 3 ether, "seller gets all");
    assertEq(treasury.balance, 0, "no fee");
  }

  function test_universalProfileBuyerAndSeller() external {
    address controller = address(0xC0);
    MockProfile buyerProfile = new MockProfile(controller);
    MockProfile sellerProfile = new MockProfile(address(0xC1));
    vm.deal(address(buyerProfile), 5 ether);

    // The profile is the buyer the market records, not the key that controls it
    vm.expectEmit(true, true, true, true);
    emit Paid(ORDER, address(buyerProfile), address(sellerProfile), 2 ether, 0.1 ether);
    vm.prank(controller);
    buyerProfile.execute(address(market), 2 ether, abi.encodeCall(HupIslandMarket.pay, (ORDER, address(sellerProfile))));

    assertEq(sellerProfile.received(), 1.9 ether, "a profile seller is paid past the gas stipend");
    assertEq(treasury.balance, 0.1 ether, "fee");
  }

  function test_refusesEmptyZeroAndSelfPayments() external {
    vm.startPrank(buyer);
    vm.expectRevert(HupIslandMarket.NothingPaid.selector);
    market.pay(ORDER, seller);
    vm.expectRevert(HupIslandMarket.ZeroAddress.selector);
    market.pay{ value: 1 ether }(ORDER, address(0));
    vm.expectRevert(HupIslandMarket.OwnIsland.selector);
    market.pay{ value: 1 ether }(ORDER, buyer);
    vm.stopPrank();
  }

  function test_aSellerThatRefusesPaymentRevertsTheWholePurchase() external {
    Refuser refuser = new Refuser();
    vm.prank(buyer);
    vm.expectRevert(HupIslandMarket.PayoutFailed.selector);
    market.pay{ value: 1 ether }(ORDER, address(refuser));
    assertEq(buyer.balance, 100 ether, "buyer keeps their coins");
  }

  function test_aSellerCannotPayThroughTheMarketWhileBeingPaid() external {
    Reenterer reenterer = new Reenterer();
    reenterer.arm(market);
    vm.deal(address(reenterer), 1 ether);
    vm.prank(buyer);
    market.pay{ value: 1 ether }(ORDER, address(reenterer));
    assertTrue(reenterer.tried(), "it tried");
    assertFalse(reenterer.reentered(), "and was refused");
  }

  function test_plainTransfersAreRefused() external {
    vm.prank(buyer);
    (bool ok, ) = address(market).call{ value: 1 ether }("");
    assertFalse(ok, "no plain transfers");
  }

  function test_onlyTheOwnerSetsFeeTreasuryAndOwner() external {
    vm.startPrank(buyer);
    vm.expectRevert(HupIslandMarket.NotOwner.selector);
    market.setFee(100);
    vm.expectRevert(HupIslandMarket.NotOwner.selector);
    market.setTreasury(buyer);
    vm.expectRevert(HupIslandMarket.NotOwner.selector);
    market.transferOwnership(buyer);
    vm.stopPrank();

    vm.startPrank(owner);
    vm.expectRevert(HupIslandMarket.FeeTooHigh.selector);
    market.setFee(1001);
    market.setFee(1000);
    market.setTreasury(address(0x7EA6));
    market.transferOwnership(address(0xA12CE));
    vm.stopPrank();

    assertEq(uint256(market.feeBps()), 1000, "fee at the cap");
    assertEq(market.treasury(), address(0x7EA6), "treasury moved");
    assertEq(market.owner(), address(0xA12CE), "owner moved");
  }

  function test_constructorChecks() external {
    vm.expectRevert(HupIslandMarket.ZeroAddress.selector);
    new HupIslandMarket(address(0), treasury, 500);
    vm.expectRevert(HupIslandMarket.ZeroAddress.selector);
    new HupIslandMarket(owner, address(0), 500);
    vm.expectRevert(HupIslandMarket.FeeTooHigh.selector);
    new HupIslandMarket(owner, treasury, 1001);
  }

  function test_feeRoundsDown() external view {
    assertEq(market.feeOf(19), 0, "tiny prices pay no fee");
    assertEq(market.feeOf(20), 1, "5% of 20 wei");
    assertEq(market.feeOf(1 ether), 0.05 ether, "5% of one coin");
  }
}
