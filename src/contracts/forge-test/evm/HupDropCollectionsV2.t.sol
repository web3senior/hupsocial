// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import "./Fixture.sol";
import { HupDropCollection721V2 } from "../../v2/Extensions/HupDropCollection721V2.sol";
import { HupDropCollection1155V2 } from "../../v2/Extensions/HupDropCollection1155V2.sol";
import { HupDropsDeployer721V2 } from "../../v2/Extensions/HupDropsDeployer721V2.sol";
import { HupDropsDeployer1155V2 } from "../../v2/Extensions/HupDropsDeployer1155V2.sol";

// Launch-term flags, as the V2 constructors read them
uint8 constant BURNABLE = 1;
uint8 constant TRANSFERABLE = 2;
uint8 constant REVOCABLE = 4;

/// @dev Collection rules, with this test standing in for the engine.
contract HupDropCollection721V2Test is TestBase {
  address internal creator = address(0xC4EA704);
  address internal holder = address(0x604D34);
  address internal other = address(0x07E4);
  address internal stranger = address(0x574311);

  function _deploy(uint8 flags, uint256 maxSupply) internal returns (HupDropCollection721V2) {
    return new HupDropCollection721V2(address(this), creator, maxSupply, "Tix", "TIX", "ipfs://base/", ".json", "ipfs://c", creator, 500, flags);
  }

  function _one(address to, uint256 quantity) internal pure returns (address[] memory recipients, uint256[] memory quantities) {
    recipients = new address[](1);
    quantities = new uint256[](1);
    recipients[0] = to;
    quantities[0] = quantity;
  }

  function test_flags_readBackAsLaunched() external {
    HupDropCollection721V2 coll = _deploy(BURNABLE | REVOCABLE, 10);
    assertTrue(coll.burnable(), "burnable");
    assertFalse(coll.transferable(), "soulbound");
    assertTrue(coll.revocable(), "revocable");
  }

  function test_creatorMint_ownerOnlyAndSequentialIds() external {
    HupDropCollection721V2 coll = _deploy(TRANSFERABLE, 10);
    (address[] memory to, uint256[] memory qty) = _one(holder, 3);

    vm.prank(stranger);
    vm.expectRevert();
    coll.creatorMint(to, qty);

    vm.prank(creator);
    coll.creatorMint(to, qty);
    assertEq(coll.ownerOf(1), holder, "id 1");
    assertEq(coll.ownerOf(3), holder, "id 3");
    assertEq(coll.totalMinted(), 3, "counted");
  }

  function test_creatorMint_rejectsBadBatches() external {
    HupDropCollection721V2 coll = _deploy(TRANSFERABLE, 0);
    vm.startPrank(creator);

    vm.expectRevert(HupDropCollection721V2.InvalidBatch.selector);
    coll.creatorMint(new address[](0), new uint256[](0));

    (address[] memory to, uint256[] memory qty) = _one(address(0), 1);
    vm.expectRevert(HupDropCollection721V2.InvalidBatch.selector);
    coll.creatorMint(to, qty);

    (to, qty) = _one(holder, 0);
    vm.expectRevert(HupDropCollection721V2.InvalidBatch.selector);
    coll.creatorMint(to, qty);

    (to, qty) = _one(holder, 501);
    vm.expectRevert(HupDropCollection721V2.InvalidBatch.selector);
    coll.creatorMint(to, qty);

    address[] memory two = new address[](2);
    vm.expectRevert(HupDropCollection721V2.InvalidBatch.selector);
    coll.creatorMint(two, qty);
    vm.stopPrank();
  }

  function test_creatorMint_respectsCap() external {
    HupDropCollection721V2 coll = _deploy(TRANSFERABLE, 2);
    (address[] memory to, uint256[] memory qty) = _one(holder, 3);
    vm.prank(creator);
    vm.expectRevert(HupDropCollection721V2.SupplyExceeded.selector);
    coll.creatorMint(to, qty);
  }

  function test_airdropThenEngineMint_neverCollides() external {
    HupDropCollection721V2 coll = _deploy(TRANSFERABLE, 10);
    (address[] memory to, uint256[] memory qty) = _one(holder, 2);
    vm.prank(creator);
    coll.creatorMint(to, qty);

    // The engine still thinks the next id is 1; the collection must allocate 3 instead
    coll.engineMint(other, 1, 2);
    assertEq(coll.ownerOf(3), other, "public mint after airdrop gets id 3");
    assertEq(coll.ownerOf(4), other, "and id 4");
    assertEq(coll.totalMinted(), 4, "one counter for both paths");
  }

  function test_soulbound_blocksTransfersButMintsAndBurns() external {
    HupDropCollection721V2 coll = _deploy(BURNABLE, 10);
    coll.engineMint(holder, 1, 2);
    assertTrue(coll.locked(1), "ERC-5192 locked");

    vm.prank(holder);
    vm.expectRevert(HupDropCollection721V2.NonTransferable.selector);
    coll.transferFrom(holder, other, 1);

    vm.prank(holder);
    vm.expectRevert(HupDropCollection721V2.NonTransferable.selector);
    coll.safeTransferFrom(holder, other, 1);

    vm.prank(holder);
    coll.burn(2);
    assertEq(coll.totalSupply(), 1, "burn still works");
  }

  function test_transferable_movesNormally() external {
    HupDropCollection721V2 coll = _deploy(TRANSFERABLE, 10);
    coll.engineMint(holder, 1, 1);
    assertFalse(coll.locked(1), "not locked");

    vm.prank(holder);
    coll.transferFrom(holder, other, 1);
    assertEq(coll.ownerOf(1), other, "moved");
  }

  function test_revoke_onlyWhenLaunchedRevocable() external {
    HupDropCollection721V2 permanent = _deploy(TRANSFERABLE, 10);
    permanent.engineMint(holder, 1, 1);
    vm.prank(creator);
    vm.expectRevert(HupDropCollection721V2.NotRevocable.selector);
    permanent.revoke(1);

    // Revocable and NOT burnable: the creator's power does not depend on holders being able to burn
    HupDropCollection721V2 coll = _deploy(REVOCABLE, 10);
    coll.engineMint(holder, 1, 1);

    vm.prank(stranger);
    vm.expectRevert();
    coll.revoke(1);

    vm.prank(creator);
    coll.revoke(1);
    assertEq(coll.totalBurned(), 1, "revocation counted as a burn");
    assertEq(coll.totalSupply(), 0, "gone");

    vm.prank(holder);
    vm.expectRevert(HupDropCollection721V2.BurningDisabled.selector);
    coll.burn(1);
  }

  function test_supportsErc5192() external {
    HupDropCollection721V2 coll = _deploy(0, 1);
    assertTrue(coll.supportsInterface(0xb45a3c0e), "ERC-5192 interface id");
  }
}

contract HupDropCollection1155V2Test is TestBase {
  address internal creator = address(0xC4EA704);
  address internal holder = address(0x604D34);
  address internal other = address(0x07E4);
  address internal stranger = address(0x574311);

  function _deploy(uint8 flags, uint256 maxSupply) internal returns (HupDropCollection1155V2) {
    return new HupDropCollection1155V2(address(this), creator, maxSupply, "Points", "PTS", "ipfs://e", "ipfs://c", address(0), 0, flags);
  }

  function _one(address to, uint256 quantity) internal pure returns (address[] memory recipients, uint256[] memory quantities) {
    recipients = new address[](1);
    quantities = new uint256[](1);
    recipients[0] = to;
    quantities[0] = quantity;
  }

  function test_creatorMint_andCap() external {
    HupDropCollection1155V2 coll = _deploy(TRANSFERABLE, 5);
    (address[] memory to, uint256[] memory qty) = _one(holder, 4);

    vm.prank(stranger);
    vm.expectRevert();
    coll.creatorMint(to, qty);

    vm.prank(creator);
    coll.creatorMint(to, qty);
    assertEq(coll.balanceOf(holder, 0), 4, "airdropped");

    vm.expectRevert(HupDropCollection1155V2.SupplyExceeded.selector);
    coll.engineMint(other, 0, 2);
    coll.engineMint(other, 0, 1);
    assertEq(coll.totalMinted(), 5, "one counter for both paths");
  }

  function test_soulbound_blocksTransfersButBurns() external {
    HupDropCollection1155V2 coll = _deploy(BURNABLE, 0);
    coll.engineMint(holder, 0, 3);

    vm.prank(holder);
    vm.expectRevert(HupDropCollection1155V2.NonTransferable.selector);
    coll.safeTransferFrom(holder, other, 0, 1, "");

    uint256[] memory ids = new uint256[](1);
    uint256[] memory values = new uint256[](1);
    values[0] = 1;
    vm.prank(holder);
    vm.expectRevert(HupDropCollection1155V2.NonTransferable.selector);
    coll.safeBatchTransferFrom(holder, other, ids, values, "");

    vm.prank(holder);
    coll.burn(holder, 0, 1);
    assertEq(coll.balanceOf(holder, 0), 2, "burn still works");
  }

  function test_revoke_spendsPoints() external {
    HupDropCollection1155V2 coll = _deploy(REVOCABLE, 0);
    coll.engineMint(holder, 0, 10);

    vm.prank(creator);
    coll.revoke(holder, 10);
    assertEq(coll.balanceOf(holder, 0), 0, "points spent");
    assertEq(coll.totalBurned(), 10, "counted");

    vm.prank(creator);
    vm.expectRevert(HupDropCollection1155V2.InvalidBatch.selector);
    coll.revoke(holder, 0);
  }

  function test_revoke_refusedWhenNotRevocable() external {
    HupDropCollection1155V2 coll = _deploy(TRANSFERABLE | BURNABLE, 0);
    coll.engineMint(holder, 0, 1);
    vm.prank(creator);
    vm.expectRevert(HupDropCollection1155V2.NotRevocable.selector);
    coll.revoke(holder, 1);
  }
}

/// @dev V2 behind the real engine: the deployers at ids 5 and 6, a public phase, and airdrops.
contract HupDropsV2EngineTest is DropsFixture {
  uint256 internal constant STANDARD_721_V2 = 5;
  uint256 internal constant STANDARD_1155_V2 = 6;

  function setUp() public override {
    super.setUp();
    HupDropsDeployer721V2 d721v2 = new HupDropsDeployer721V2(address(engine));
    HupDropsDeployer1155V2 d1155v2 = new HupDropsDeployer1155V2(address(engine));
    vm.startPrank(admin);
    engine.setDeployer(STANDARD_721_V2, address(d721v2));
    engine.setDeployer(STANDARD_1155_V2, address(d1155v2));
    vm.stopPrank();
  }

  function test_v1StillDeploysBesideV2() external {
    (, address coll) = _simple721(0, 10, 0);
    assertEq(HupDropCollection721(coll).owner(), creator, "V1 untouched");
  }

  function test_721v2_airdropThenPublicMint() external {
    bytes memory params = abi.encode("Tix", "TIX", "ipfs://base/", ".json", "ipfs://c", creator, uint96(0), BURNABLE | REVOCABLE);
    (uint256 dropId, address coll) = _createDrop(STANDARD_721_V2, params, 10, 0, _one(_openPhase(0)));
    HupDropCollection721V2 c = HupDropCollection721V2(coll);
    assertFalse(c.transferable(), "launched soulbound");

    address[] memory to = new address[](2);
    uint256[] memory qty = new uint256[](2);
    to[0] = stranger;
    to[1] = referrer;
    qty[0] = 2;
    qty[1] = 1;
    vm.prank(creator);
    c.creatorMint(to, qty);

    // The engine's counter still reads 0, but the public mint must land on ids 4 and 5
    _mintAs(minter, dropId, 0, 2, 0);
    assertEq(c.ownerOf(3), referrer, "airdrop kept id 3");
    assertEq(c.ownerOf(4), minter, "public mint took id 4");
    assertEq(c.ownerOf(5), minter, "and id 5");
    assertEq(c.totalMinted(), 5, "five minted");

    // Supply: the collection's cap holds across both paths even though the engine undercounts
    vm.prank(creator);
    to = new address[](1);
    qty = new uint256[](1);
    to[0] = stranger;
    qty[0] = 6;
    vm.expectRevert(HupDropCollection721V2.SupplyExceeded.selector);
    c.creatorMint(to, qty);
  }

  function test_1155v2_pointsFlow() external {
    bytes memory params = abi.encode("Points", "PTS", "ipfs://e", "ipfs://c", address(0), uint96(0), REVOCABLE);
    (, address coll) = _createDrop(STANDARD_1155_V2, params, 0, 0, _one(_openPhase(0)));
    HupDropCollection1155V2 c = HupDropCollection1155V2(coll);

    address[] memory to = new address[](1);
    uint256[] memory qty = new uint256[](1);
    to[0] = minter;
    qty[0] = 10;
    vm.prank(creator);
    c.creatorMint(to, qty);

    vm.prank(minter);
    vm.expectRevert(HupDropCollection1155V2.NonTransferable.selector);
    c.safeTransferFrom(minter, stranger, 0, 1, "");

    vm.prank(creator);
    c.revoke(minter, 10);
    assertEq(c.balanceOf(minter, 0), 0, "redeemed at the counter");
  }
}
