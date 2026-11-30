// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupGlobeDecor } from "../../v2/Extensions/HupGlobeDecor.sol";

/// @dev Stands in for a Universal Profile: a contract account that pays, holds and receives LYX.
contract DecorProfileLike {
  function buy(HupGlobeDecor decor, uint256 typeId, address to, uint256 amount) external payable {
    decor.buy{ value: msg.value }(typeId, to, amount);
  }

  receive() external payable {}
}

contract HupGlobeDecorTest is TestBase {
  uint128 internal constant PRICE = 2 ether;

  address internal owner = address(0x0A11CE);
  address internal alice = address(0xA71CE);
  address internal bob = address(0xB0B);
  address internal royaltyTo = address(0x7EA5);

  HupGlobeDecor internal decor;

  function setUp() external {
    vm.warp(1_800_000_000);
    decor = new HupGlobeDecor(owner, bytes("meta"), bytes("base"), royaltyTo, 500);
    vm.deal(alice, 1_000 ether);
    vm.deal(bob, 1_000 ether);
  }

  function _create(uint32 maxSupply, uint32 startsAt, uint32 endsAt) internal returns (uint256) {
    vm.prank(owner);
    return decor.createItemType(PRICE, maxSupply, startsAt, endsAt);
  }

  // --- Buying ---

  function test_buy_mintsNumberedTokensOfTheType() external {
    uint256 palm = _create(100, 0, 0);
    vm.prank(alice);
    decor.buy{ value: 3 * uint256(PRICE) }(palm, alice, 3);

    assertEq(decor.balanceOf(alice), 3, "three tokens");
    assertEq(decor.tokenOwnerOf(bytes32(uint256(1))), alice, "token 1");
    assertEq(decor.tokenOwnerOf(bytes32(uint256(3))), alice, "token 3");
    assertEq(decor.itemTypeOf(bytes32(uint256(2))), palm, "typed");
    assertEq(decor.totalMinted(), 3, "counted");
    assertEq(address(decor).balance, 3 * uint256(PRICE), "paid");
  }

  function test_buy_giftToAFriendAndRefundExcess() external {
    uint256 palm = _create(100, 0, 0);
    uint256 before = alice.balance;
    vm.prank(alice);
    decor.buy{ value: PRICE + 1 ether }(palm, bob, 1);

    assertEq(decor.tokenOwnerOf(bytes32(uint256(1))), bob, "bob got the gift");
    assertEq(alice.balance, before - PRICE, "only the price is taken");
  }

  function test_buy_contractAccountWorks() external {
    uint256 palm = _create(100, 0, 0);
    DecorProfileLike profile = new DecorProfileLike();
    vm.deal(address(this), 10 ether);
    profile.buy{ value: PRICE + 1 ether }(decor, palm, address(profile), 1);

    assertEq(decor.tokenOwnerOf(bytes32(uint256(1))), address(profile), "profile owns it");
    assertEq(address(profile).balance, 1 ether, "refund via call");
  }

  function test_buy_rejectsBadInput() external {
    uint256 palm = _create(100, 0, 0);
    vm.startPrank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.UnknownItemType.selector, 9));
    decor.buy{ value: PRICE }(9, alice, 1);
    vm.expectRevert(HupGlobeDecor.InvalidAmount.selector);
    decor.buy{ value: PRICE }(palm, alice, 0);
    vm.expectRevert(HupGlobeDecor.InvalidAmount.selector);
    decor.buy{ value: 21 * uint256(PRICE) }(palm, alice, 21);
    vm.expectRevert(HupGlobeDecor.InvalidAddress.selector);
    decor.buy{ value: PRICE }(palm, address(0), 1);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.InsufficientPayment.selector, uint256(PRICE) * 2, uint256(PRICE)));
    decor.buy{ value: PRICE }(palm, alice, 2);
    vm.stopPrank();
  }

  function test_buy_capAndWindow() external {
    uint32 nowTs = uint32(block.timestamp);
    uint256 moon = _create(2, nowTs + 100, nowTs + 200);

    vm.startPrank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.NotOnSale.selector, moon));
    decor.buy{ value: PRICE }(moon, alice, 1);

    vm.warp(nowTs + 150);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.SoldOut.selector, moon, 2));
    decor.buy{ value: 3 * uint256(PRICE) }(moon, alice, 3);
    decor.buy{ value: 2 * uint256(PRICE) }(moon, alice, 2);
    assertFalse(decor.onSale(moon), "sold out");
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.NotOnSale.selector, moon));
    decor.buy{ value: PRICE }(moon, alice, 1);
    vm.stopPrank();

    uint256 snow = _create(100, 0, nowTs + 200);
    vm.warp(nowTs + 201);
    assertFalse(decor.onSale(snow), "window closed");
  }

  // --- Trading ---

  function test_tokens_areTradable() external {
    uint256 palm = _create(100, 0, 0);
    vm.startPrank(alice);
    decor.buy{ value: PRICE }(palm, alice, 1);
    decor.transfer(alice, bob, bytes32(uint256(1)), true, "");
    vm.stopPrank();
    assertEq(decor.tokenOwnerOf(bytes32(uint256(1))), bob, "moved to bob");
  }

  // --- Owner ---

  function test_owner_managesTypesAndWithdraws() external {
    vm.prank(alice);
    vm.expectRevert();
    decor.createItemType(PRICE, 10, 0, 0);

    vm.startPrank(owner);
    vm.expectRevert(HupGlobeDecor.InvalidWindow.selector);
    decor.createItemType(PRICE, 10, 200, 100);
    vm.expectRevert(HupGlobeDecor.InvalidSupply.selector);
    decor.createItemType(PRICE, 0, 0, 0); // every item is a limited edition
    vm.stopPrank();

    uint256 limited = _create(5, 0, 0);
    vm.prank(alice);
    decor.buy{ value: 3 * uint256(PRICE) }(limited, alice, 3);

    vm.startPrank(owner);
    vm.expectRevert(HupGlobeDecor.InvalidSupply.selector);
    decor.updateItemType(limited, PRICE, 6, 0, 0, true); // raise a cap
    vm.expectRevert(HupGlobeDecor.InvalidSupply.selector);
    decor.updateItemType(limited, PRICE, 0, 0, 0, true); // uncap
    vm.expectRevert(HupGlobeDecor.InvalidSupply.selector);
    decor.updateItemType(limited, PRICE, 2, 0, 0, true); // below minted
    decor.updateItemType(limited, 1 ether, 4, 0, 0, false);
    vm.stopPrank();
    assertFalse(decor.onSale(limited), "paused");

    DecorProfileLike treasury = new DecorProfileLike();
    vm.prank(owner);
    decor.withdraw(payable(address(treasury)), 3 * uint256(PRICE));
    assertEq(address(treasury).balance, 3 * uint256(PRICE), "withdrawn to a contract account");
  }

  // --- Royalties ---

  function test_royalty_erc2981AndOwnerUpdates() external {
    (address receiver, uint256 amount) = decor.royaltyInfo(1, 100 ether);
    assertEq(receiver, royaltyTo, "receiver from the constructor");
    assertEq(amount, 5 ether, "5% of the sale");
    assertTrue(decor.supportsInterface(0x2a55205a), "advertises ERC2981");

    vm.prank(alice);
    vm.expectRevert();
    decor.setRoyalty(alice, 100);

    vm.startPrank(owner);
    vm.expectRevert(HupGlobeDecor.InvalidRoyalty.selector);
    decor.setRoyalty(royaltyTo, 1_001);
    vm.expectRevert(HupGlobeDecor.InvalidAddress.selector);
    decor.setRoyalty(address(0), 100);

    decor.setRoyalty(bob, 1_000);
    (receiver, amount) = decor.royaltyInfo(1, 100 ether);
    assertEq(receiver, bob, "new receiver");
    assertEq(amount, 10 ether, "capped share allowed");

    decor.setRoyalty(bob, 0);
    vm.stopPrank();
    (receiver, amount) = decor.royaltyInfo(1, 100 ether);
    assertEq(receiver, address(0), "cleared");
    assertEq(amount, 0, "nothing owed");
  }

  function test_royalty_constructorRejectsBadValues() external {
    vm.expectRevert(HupGlobeDecor.InvalidRoyalty.selector);
    new HupGlobeDecor(owner, bytes(""), bytes(""), royaltyTo, 1_001);
    vm.expectRevert(HupGlobeDecor.InvalidAddress.selector);
    new HupGlobeDecor(owner, bytes(""), bytes(""), address(0), 100);

    HupGlobeDecor plain = new HupGlobeDecor(owner, bytes(""), bytes(""), address(0), 0);
    (address receiver, uint256 amount) = plain.royaltyInfo(1, 100 ether);
    assertEq(receiver, address(0), "no royalty");
    assertEq(amount, 0, "nothing owed");
  }

  // --- Inscriptions ---

  function _sandWriting() internal returns (uint256 typeId) {
    typeId = _create(100, 0, 0);
    vm.prank(owner);
    decor.setInscribable(typeId, true);
  }

  function test_inscribe_holderWritesAndClears() external {
    uint256 writing = _sandWriting();
    vm.prank(alice);
    decor.buy{ value: PRICE }(writing, alice, 1);
    bytes32 tokenId = bytes32(uint256(1));

    vm.prank(alice);
    decor.inscribe(tokenId, "gm frens");
    assertEq(decor.inscriptionOf(tokenId), "gm frens", "written");

    vm.prank(alice);
    decor.inscribe(tokenId, "");
    assertEq(decor.inscriptionOf(tokenId), "", "cleared by the holder");
  }

  function test_inscribe_rejectsStrangersPlainTypesAndLongText() external {
    uint256 writing = _sandWriting();
    uint256 plain = _create(100, 0, 0);
    vm.startPrank(alice);
    decor.buy{ value: PRICE }(writing, alice, 1);
    decor.buy{ value: PRICE }(plain, alice, 1);
    vm.stopPrank();

    vm.prank(bob);
    vm.expectRevert(HupGlobeDecor.NotTokenOwner.selector);
    decor.inscribe(bytes32(uint256(1)), "mine now");

    vm.startPrank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.NotInscribable.selector, plain));
    decor.inscribe(bytes32(uint256(2)), "flamingo text");

    vm.expectRevert(HupGlobeDecor.InscriptionTooLong.selector);
    decor.inscribe(bytes32(uint256(1)), "twenty-five bytes of text");
    decor.inscribe(bytes32(uint256(1)), "twenty-four bytes oftext");
    vm.stopPrank();
    assertEq(decor.inscriptionOf(bytes32(uint256(1))), "twenty-four bytes oftext", "24 bytes fits");
  }

  function test_inscribe_transferWipesItAndOwnerCanClear() external {
    uint256 writing = _sandWriting();
    vm.startPrank(alice);
    decor.buy{ value: 2 * uint256(PRICE) }(writing, alice, 2);
    decor.inscribe(bytes32(uint256(1)), "hello");
    decor.inscribe(bytes32(uint256(2)), "rude words");
    decor.transfer(alice, bob, bytes32(uint256(1)), true, "");
    vm.stopPrank();
    assertEq(decor.inscriptionOf(bytes32(uint256(1))), "", "a new holder starts blank");

    vm.prank(bob);
    vm.expectRevert();
    decor.clearInscription(bytes32(uint256(2)));

    vm.prank(owner);
    decor.clearInscription(bytes32(uint256(2)));
    assertEq(decor.inscriptionOf(bytes32(uint256(2))), "", "moderated");

    vm.prank(alice);
    vm.expectRevert();
    decor.setInscribable(writing, false);
  }

  // --- Baskets ---

  function test_buyBatch_oneOfEachInOnePayment() external {
    uint256 flamingo = _create(100, 0, 0);
    uint256 balloon = _create(100, 0, 0);
    uint256[] memory basket = new uint256[](3);
    basket[0] = flamingo;
    basket[1] = balloon;
    basket[2] = flamingo;

    uint256 before = alice.balance;
    vm.prank(alice);
    decor.buyBatch{ value: 3 * uint256(PRICE) + 1 ether }(basket, bob);

    assertEq(alice.balance, before - 3 * uint256(PRICE), "paid the sum, excess refunded");
    assertEq(decor.balanceOf(bob), 3, "all of it to the friend");
    assertEq(decor.itemTypeOf(bytes32(uint256(2))), balloon, "second token is the balloon");
    assertEq(decor.itemTypeOf(bytes32(uint256(3))), flamingo, "third token is a flamingo");
  }

  function test_buyBatch_allOrNothing() external {
    uint256 open = _create(100, 0, 0);
    uint256 capped = _create(1, 0, 0);
    uint256[] memory basket = new uint256[](3);
    basket[0] = open;
    basket[1] = capped;
    basket[2] = capped;

    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.NotOnSale.selector, capped));
    decor.buyBatch{ value: 3 * uint256(PRICE) }(basket, alice);
    assertEq(decor.totalMinted(), 0, "nothing minted when one item fails");

    uint256[] memory pair = new uint256[](2);
    pair[0] = open;
    pair[1] = capped;
    vm.prank(alice);
    vm.expectRevert(abi.encodeWithSelector(HupGlobeDecor.InsufficientPayment.selector, 2 * uint256(PRICE), uint256(PRICE)));
    decor.buyBatch{ value: PRICE }(pair, alice);

    vm.startPrank(alice);
    vm.expectRevert(HupGlobeDecor.InvalidAmount.selector);
    decor.buyBatch(new uint256[](0), alice);
    vm.expectRevert(HupGlobeDecor.InvalidAddress.selector);
    decor.buyBatch{ value: PRICE }(pair, address(0));
    vm.stopPrank();
  }

  // --- Catalog in one go ---

  function test_createItemTypes_wholeCatalogInOrder() external {
    HupGlobeDecor.ItemTypeInput[] memory items = new HupGlobeDecor.ItemTypeInput[](3);
    items[0] = HupGlobeDecor.ItemTypeInput({ price: 1 ether, maxSupply: 50, saleStartsAt: 0, saleEndsAt: 0, inscribable: false });
    items[1] = HupGlobeDecor.ItemTypeInput({ price: 2 ether, maxSupply: 20, saleStartsAt: 0, saleEndsAt: 0, inscribable: true });
    items[2] = HupGlobeDecor.ItemTypeInput({ price: 3 ether, maxSupply: 50, saleStartsAt: 1_900_000_000, saleEndsAt: 1_900_100_000, inscribable: false });

    vm.prank(alice);
    vm.expectRevert();
    decor.createItemTypes(items);

    vm.prank(owner);
    uint256 first = decor.createItemTypes(items);
    assertEq(first, 1, "starts at the next id");
    assertEq(decor.itemTypeCount(), 3, "all three");
    (uint128 price, uint32 maxSupply, , , , ) = decor.itemTypes(2);
    assertEq(uint256(price), 2 ether, "price kept");
    assertEq(uint256(maxSupply), 20, "cap kept");
    assertTrue(decor.inscribable(2), "inscribable flag set");
    assertFalse(decor.inscribable(1), "others not");
    assertFalse(decor.onSale(3), "window not open yet");

    items[0].maxSupply = 0;
    vm.prank(owner);
    vm.expectRevert(HupGlobeDecor.InvalidSupply.selector);
    decor.createItemTypes(items);
    assertEq(decor.itemTypeCount(), 3, "an uncapped item rolls the whole batch back");
  }
}
