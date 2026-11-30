// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupGlobes } from "../../v2/Extensions/HupGlobes.sol";

/// @dev Stands in for a Universal Profile: a contract account that pays, holds and receives LYX.
contract GlobeProfileLike {
  function mint(HupGlobes globes, uint256 amount) external payable {
    globes.mint{ value: msg.value }(amount);
  }

  receive() external payable {}
}

contract HupGlobesTest is TestBase {
  uint256 internal constant PRICE = 5 ether;
  uint256 internal constant START_BLOCK = 1_000;

  address internal owner = address(0x0A11CE);
  address internal alice = address(0xA71CE);
  address internal bob = address(0xB0B);
  address internal royaltyTo = address(0x7EA5);

  HupGlobes internal globes;

  function setUp() external {
    vm.roll(START_BLOCK);
    globes = new HupGlobes(owner, PRICE, 1, royaltyTo, 500, bytes("meta"), bytes("base"));
    vm.deal(alice, 100_000 ether);
    vm.deal(bob, 100_000 ether);
  }

  function _id(uint256 n) internal pure returns (bytes32) {
    return bytes32(n);
  }

  function _seed(uint256 n) internal view returns (bytes32 seed) {
    (, , seed) = globes.globes(_id(n));
  }

  function _commitBlock(uint256 n) internal view returns (uint256 commitBlock) {
    (commitBlock, , ) = globes.globes(_id(n));
  }

  // --- Minting ---

  function test_mint_numberedTokensAndFeeKept() external {
    vm.prank(alice);
    globes.mint{ value: 3 * PRICE }(3);

    assertEq(globes.tokenOwnerOf(_id(1)), alice, "token 1");
    assertEq(globes.tokenOwnerOf(_id(3)), alice, "token 3");
    assertEq(globes.balanceOf(alice), 3, "three globes");
    assertEq(_commitBlock(2), START_BLOCK, "committed to this block");
    assertEq(uint256(globes.statusOf(_id(2))), 1, "waiting for its block");
    assertEq(globes.totalMinted(), 3, "counted");
    assertEq(address(globes).balance, 3 * PRICE, "fees kept");
  }

  function test_mint_refundsExcessAndRejectsBadInput() external {
    uint256 before = alice.balance;
    vm.startPrank(alice);
    globes.mint{ value: PRICE + 2 ether }(1);
    assertEq(alice.balance, before - PRICE, "only the price is taken");

    vm.expectRevert(abi.encodeWithSelector(HupGlobes.InsufficientPayment.selector, 2 * PRICE, PRICE));
    globes.mint{ value: PRICE }(2);
    vm.expectRevert(HupGlobes.InvalidAmount.selector);
    globes.mint(0);
    vm.expectRevert(HupGlobes.InvalidAmount.selector);
    globes.mint{ value: 11 * PRICE }(11);
    vm.stopPrank();
  }

  function test_mint_capsAtMaxSupply() external {
    vm.prank(owner);
    globes.setMintPrice(0);
    vm.startPrank(alice);
    for (uint256 i = 0; i < 399; i++) globes.mint(10);
    globes.mint(5);
    assertEq(globes.totalMinted(), 3_995, "nearly all");
    vm.expectRevert(abi.encodeWithSelector(HupGlobes.SoldOut.selector, 5));
    globes.mint(6);
    globes.mint(5);
    vm.expectRevert(abi.encodeWithSelector(HupGlobes.SoldOut.selector, 0));
    globes.mint(1);
    vm.stopPrank();
    assertEq(globes.totalMinted(), 4_000, "sold out at 4,000");
  }

  function test_mint_contractAccountWorks() external {
    GlobeProfileLike profile = new GlobeProfileLike();
    vm.deal(address(this), 20 ether);
    profile.mint{ value: PRICE + 1 ether }(globes, 1);

    assertEq(globes.tokenOwnerOf(_id(1)), address(profile), "profile owns its globe");
    assertEq(address(profile).balance, 1 ether, "excess refunded to the profile via call");
  }

  // --- Reveal ---

  function test_reveal_tooEarlyThenFixedFromTokenAndNextBlockHash() external {
    vm.prank(alice);
    globes.mint{ value: 2 * PRICE }(2);

    vm.expectRevert(abi.encodeWithSelector(HupGlobes.RevealTooEarly.selector, _id(1), START_BLOCK + 2));
    globes.reveal(_id(1));

    bytes32 hash = keccak256("block 1001");
    vm.roll(START_BLOCK + 2);
    vm.setBlockhash(START_BLOCK + 1, hash);
    assertEq(uint256(globes.statusOf(_id(1))), 2, "revealable");

    bytes32[] memory both = new bytes32[](2);
    both[0] = _id(1);
    both[1] = _id(2);
    vm.prank(bob); // anyone may reveal
    globes.revealBatch(both);

    assertEq(_seed(1), keccak256(abi.encode("hup-globe", uint32(1), _id(1), hash)), "seed from token id and hash");
    assertTrue(_seed(1) != _seed(2), "globes minted together still differ");
    assertEq(uint256(globes.statusOf(_id(2))), 4, "revealed");

    vm.expectRevert(abi.encodeWithSelector(HupGlobes.AlreadyRevealed.selector, _id(1)));
    globes.reveal(_id(1));
    vm.expectRevert(abi.encodeWithSelector(HupGlobes.NotMinted.selector, _id(9)));
    globes.reveal(_id(9));
  }

  function test_reveal_expiredNeedsAPaidRecommitByTheOwner() external {
    vm.prank(alice);
    globes.mint{ value: PRICE }(1);

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobes.RevealStillOpen.selector, _id(1)));
    globes.recommit{ value: PRICE }(_id(1));

    uint256 recommitBlock = START_BLOCK + 1 + 257;
    vm.roll(recommitBlock);
    assertEq(uint256(globes.statusOf(_id(1))), 3, "expired");
    vm.expectRevert(abi.encodeWithSelector(HupGlobes.RevealExpired.selector, _id(1)));
    globes.reveal(_id(1));

    vm.prank(bob);
    vm.expectRevert(HupGlobes.NotTokenOwner.selector);
    globes.recommit{ value: PRICE }(_id(1));

    vm.prank(alice);
    globes.recommit{ value: PRICE + 1 ether }(_id(1));
    assertEq(_commitBlock(1), recommitBlock, "committed again");
    assertEq(address(globes).balance, 2 * PRICE, "second fee kept, excess refunded");

    vm.roll(recommitBlock + 2);
    vm.setBlockhash(recommitBlock + 1, keccak256("fresh"));
    globes.reveal(_id(1));
    assertEq(uint256(globes.statusOf(_id(1))), 4, "revealed after recommit");
  }

  // --- Trading ---

  function test_transfer_globeKeepsItsSeed() external {
    vm.prank(alice);
    globes.mint{ value: PRICE }(1);
    vm.roll(START_BLOCK + 2);
    vm.setBlockhash(START_BLOCK + 1, keccak256("b"));
    globes.reveal(_id(1));
    bytes32 seed = _seed(1);

    vm.prank(alice);
    globes.transfer(alice, bob, _id(1), true, "");
    assertEq(globes.tokenOwnerOf(_id(1)), bob, "sold to bob");
    assertEq(_seed(1), seed, "same globe, same seed");
  }

  function test_royalty_erc2981AndOwnerUpdates() external {
    (address receiver, uint256 amount) = globes.royaltyInfo(1, 100 ether);
    assertEq(receiver, royaltyTo, "receiver from the constructor");
    assertEq(amount, 5 ether, "5% of the sale");
    assertTrue(globes.supportsInterface(0x2a55205a), "advertises ERC2981");

    vm.prank(alice);
    vm.expectRevert();
    globes.setRoyalty(alice, 100);

    vm.startPrank(owner);
    vm.expectRevert(HupGlobes.InvalidRoyalty.selector);
    globes.setRoyalty(royaltyTo, 1_001);
    globes.setRoyalty(bob, 0);
    vm.stopPrank();
    (receiver, amount) = globes.royaltyInfo(1, 100 ether);
    assertEq(receiver, address(0), "cleared");
    assertEq(amount, 0, "nothing owed");
  }

  // --- Owner ---

  function test_owner_setsPriceAndGeneratorAndWithdraws() external {
    vm.prank(alice);
    vm.expectRevert();
    globes.setMintPrice(1);

    vm.startPrank(owner);
    globes.setMintPrice(7 ether);
    globes.setGeneratorVersion(2);
    vm.expectRevert(HupGlobes.InvalidGenerator.selector);
    globes.setGeneratorVersion(0);
    vm.stopPrank();

    vm.prank(alice);
    globes.mint{ value: 7 ether }(1);
    (, uint32 generator, ) = globes.globes(_id(1));
    assertEq(uint256(generator), 2, "minted under the new generator");

    GlobeProfileLike treasury = new GlobeProfileLike();
    vm.prank(owner);
    globes.withdraw(payable(address(treasury)), 7 ether);
    assertEq(address(treasury).balance, 7 ether, "withdrawn to a contract account");
  }
}
