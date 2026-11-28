// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { HupDropCollectionLSP7V2 } from "../../v2/Extensions/HupDropCollectionLSP7V2.sol";
import { HupDropCollectionLSP8V2 } from "../../v2/Extensions/HupDropCollectionLSP8V2.sol";
import { HupDropsDeployerLSP7V2 } from "../../v2/Extensions/HupDropsDeployerLSP7V2.sol";
import { HupDropsDeployerLSP8V2 } from "../../v2/Extensions/HupDropsDeployerLSP8V2.sol";
import { _LSP4_TOKEN_TYPE_NFT, _LSP4_TOKEN_TYPE_COLLECTION } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";

/// @dev A holder that accepts tokens but refuses (or burns all its gas on) being told it lost one.
contract HostileHolder {
  bytes32 internal constant LSP7_SENDER = 0x429ac7a06903dbc9c13dfcb3c9d11df8194581fa047c96d7a4171fc7402958ea;
  bytes32 internal constant LSP8_SENDER = 0xb23eae7e6d1564b295b4c3e3be402d9a2f0776c57bdf365903496f6fa481ab00;
  bool public burnGas;

  constructor(bool burnGas_) {
    burnGas = burnGas_;
  }

  function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
    return interfaceId == 0x01ffc9a7 || interfaceId == 0x6bb56a14;
  }

  function universalReceiver(bytes32 typeId, bytes calldata) external payable returns (bytes memory) {
    if (typeId == LSP7_SENDER || typeId == LSP8_SENDER) {
      if (burnGas) {
        while (true) {}
      }
      revert("not giving it back");
    }
    return "";
  }
}

uint8 constant BURNABLE = 1;
uint8 constant TRANSFERABLE = 2;
uint8 constant REVOCABLE = 4;

/// @dev The collections are deployed with this test as the engine, as in the V1 LSP tests.
contract HupDropCollectionLSP8V2Test is TestBase {
  address internal creator = address(0xC4EA704);
  address internal holder = address(0x604D34);
  address internal other = address(0x07E4);
  address internal stranger = address(0x574311);

  function _deploy(uint8 flags, uint256 maxSupply) internal returns (HupDropCollectionLSP8V2) {
    return new HupDropCollectionLSP8V2(address(this), creator, maxSupply, "Certs", "CERT", _LSP4_TOKEN_TYPE_COLLECTION, bytes("m"), bytes("b"), creator, 500, flags);
  }

  function _one(address to, uint256 quantity) internal pure returns (address[] memory recipients, uint256[] memory quantities) {
    recipients = new address[](1);
    quantities = new uint256[](1);
    recipients[0] = to;
    quantities[0] = quantity;
  }

  function test_flags_andTokenTypeValidation() external {
    HupDropCollectionLSP8V2 coll = _deploy(BURNABLE | REVOCABLE, 5);
    assertTrue(coll.burnable(), "burnable");
    assertFalse(coll.transferable(), "soulbound");
    assertTrue(coll.revocable(), "revocable");

    vm.expectRevert(HupDropCollectionLSP8V2.InvalidTokenType.selector);
    new HupDropCollectionLSP8V2(address(this), creator, 3, "A", "A", 3, "", "", address(0), 0, 0);
  }

  function test_airdropThenEngineMint_neverCollides() external {
    HupDropCollectionLSP8V2 coll = _deploy(TRANSFERABLE, 10);
    (address[] memory to, uint256[] memory qty) = _one(holder, 2);

    vm.prank(stranger);
    vm.expectRevert();
    coll.creatorMint(to, qty);

    vm.prank(creator);
    coll.creatorMint(to, qty);

    // The engine believes the next id is 1; the collection must allocate 3
    coll.engineMint(other, 1, 1);
    assertEq(coll.tokenOwnerOf(bytes32(uint256(2))), holder, "airdrop id 2");
    assertEq(coll.tokenOwnerOf(bytes32(uint256(3))), other, "public mint id 3");
    assertEq(coll.totalMinted(), 3, "one counter");
    assertEq(coll.totalSupply(), 3, "enumerable supply agrees");
  }

  function test_creatorMint_capAndBatchRules() external {
    HupDropCollectionLSP8V2 coll = _deploy(TRANSFERABLE, 2);
    (address[] memory to, uint256[] memory qty) = _one(holder, 3);
    vm.startPrank(creator);
    vm.expectRevert(HupDropCollectionLSP8V2.SupplyExceeded.selector);
    coll.creatorMint(to, qty);

    (to, qty) = _one(address(0), 1);
    vm.expectRevert(HupDropCollectionLSP8V2.InvalidBatch.selector);
    coll.creatorMint(to, qty);

    vm.expectRevert(HupDropCollectionLSP8V2.InvalidBatch.selector);
    coll.creatorMint(new address[](0), new uint256[](0));
    vm.stopPrank();
  }

  function test_soulbound_blocksTransferButBurns() external {
    HupDropCollectionLSP8V2 coll = _deploy(BURNABLE, 10);
    coll.engineMint(holder, 1, 2);

    vm.prank(holder);
    vm.expectRevert(HupDropCollectionLSP8V2.NonTransferable.selector);
    coll.transfer(holder, other, bytes32(uint256(1)), true, "");

    vm.prank(holder);
    coll.burn(bytes32(uint256(2)), "");
    assertEq(coll.totalSupply(), 1, "burn still works");
  }

  function test_transferable_moves() external {
    HupDropCollectionLSP8V2 coll = _deploy(TRANSFERABLE, 10);
    coll.engineMint(holder, 1, 1);
    vm.prank(holder);
    coll.transfer(holder, other, bytes32(uint256(1)), true, "");
    assertEq(coll.tokenOwnerOf(bytes32(uint256(1))), other, "moved");
  }

  function test_revoke_onlyWhenRevocable_evenIfNotBurnable() external {
    HupDropCollectionLSP8V2 permanent = _deploy(TRANSFERABLE, 10);
    permanent.engineMint(holder, 1, 1);
    vm.prank(creator);
    vm.expectRevert(HupDropCollectionLSP8V2.NotRevocable.selector);
    permanent.revoke(bytes32(uint256(1)));

    HupDropCollectionLSP8V2 coll = _deploy(REVOCABLE, 10);
    coll.engineMint(holder, 1, 2);

    vm.prank(stranger);
    vm.expectRevert();
    coll.revoke(bytes32(uint256(1)));

    vm.prank(creator);
    coll.revoke(bytes32(uint256(1)));
    assertEq(coll.totalSupply(), 1, "revoked");
    assertEq(coll.balanceOf(holder), 1, "holder keeps the other");

    vm.prank(holder);
    vm.expectRevert(HupDropCollectionLSP8V2.BurningDisabled.selector);
    coll.burn(bytes32(uint256(2)), "");
  }

  function test_deployer_decodesFlags() external {
    HupDropsDeployerLSP8V2 deployer = new HupDropsDeployerLSP8V2(address(this));
    bytes memory params = abi.encode("D", "D", _LSP4_TOKEN_TYPE_NFT, bytes(""), bytes(""), address(0), uint96(0), REVOCABLE | TRANSFERABLE);
    HupDropCollectionLSP8V2 coll = HupDropCollectionLSP8V2(payable(deployer.deploy(creator, 5, params)));
    assertTrue(coll.transferable(), "transferable decoded");
    assertTrue(coll.revocable(), "revocable decoded");
    assertFalse(coll.burnable(), "burnable decoded");
    assertEq(coll.owner(), creator, "creator owns");

    vm.prank(stranger);
    vm.expectRevert(HupDropsDeployerLSP8V2.OnlyDrops.selector);
    deployer.deploy(creator, 5, params);
  }
  function test_revoke_cannotBeBlockedByHolder() external {
    HupDropCollectionLSP8V2 coll = _deploy(REVOCABLE | BURNABLE | TRANSFERABLE, 10);
    HostileHolder refuser = new HostileHolder(false);
    HostileHolder burner = new HostileHolder(true);
    coll.engineMint(address(refuser), 1, 1);
    coll.engineMint(address(burner), 2, 1);

    // Its own burn still notifies normally, so the refusal shows
    vm.prank(address(refuser));
    vm.expectRevert();
    coll.burn(bytes32(uint256(1)), "");

    vm.startPrank(creator);
    coll.revoke(bytes32(uint256(1)));
    coll.revoke{ gas: 500_000 }(bytes32(uint256(2)));
    vm.stopPrank();
    assertEq(coll.totalSupply(), 0, "both revoked");
  }
}

contract HupDropCollectionLSP7V2Test is TestBase {
  address internal creator = address(0xC4EA704);
  address internal holder = address(0x604D34);
  address internal other = address(0x07E4);
  address internal stranger = address(0x574311);

  function _deploy(uint8 flags, uint256 maxSupply) internal returns (HupDropCollectionLSP7V2) {
    return new HupDropCollectionLSP7V2(address(this), creator, maxSupply, "Points", "PTS", bytes("m"), address(0), 0, flags);
  }

  function _one(address to, uint256 quantity) internal pure returns (address[] memory recipients, uint256[] memory quantities) {
    recipients = new address[](1);
    quantities = new uint256[](1);
    recipients[0] = to;
    quantities[0] = quantity;
  }

  function test_creatorMint_andCap() external {
    HupDropCollectionLSP7V2 coll = _deploy(TRANSFERABLE, 5);
    (address[] memory to, uint256[] memory qty) = _one(holder, 4);

    vm.prank(stranger);
    vm.expectRevert();
    coll.creatorMint(to, qty);

    vm.prank(creator);
    coll.creatorMint(to, qty);
    assertEq(coll.balanceOf(holder), 4, "airdropped");

    vm.expectRevert(HupDropCollectionLSP7V2.SupplyExceeded.selector);
    coll.engineMint(other, 0, 2);
  }

  function test_soulbound_blocksTransferButBurns() external {
    HupDropCollectionLSP7V2 coll = _deploy(BURNABLE, 0);
    coll.engineMint(holder, 0, 3);

    vm.prank(holder);
    vm.expectRevert(HupDropCollectionLSP7V2.NonTransferable.selector);
    coll.transfer(holder, other, 1, true, "");

    vm.prank(holder);
    coll.burn(holder, 1, "");
    assertEq(coll.balanceOf(holder), 2, "burn still works");
  }

  function test_revoke_spendsPoints_evenIfNotBurnable() external {
    HupDropCollectionLSP7V2 coll = _deploy(REVOCABLE, 0);
    coll.engineMint(holder, 0, 10);

    vm.prank(creator);
    coll.revoke(holder, 10);
    assertEq(coll.balanceOf(holder), 0, "spent");

    HupDropCollectionLSP7V2 permanent = _deploy(TRANSFERABLE, 0);
    permanent.engineMint(holder, 0, 1);
    vm.prank(creator);
    vm.expectRevert(HupDropCollectionLSP7V2.NotRevocable.selector);
    permanent.revoke(holder, 1);
  }

  function test_deployer_decodesFlags() external {
    HupDropsDeployerLSP7V2 deployer = new HupDropsDeployerLSP7V2(address(this));
    bytes memory params = abi.encode("P", "P", bytes(""), address(0), uint96(0), BURNABLE);
    HupDropCollectionLSP7V2 coll = HupDropCollectionLSP7V2(payable(deployer.deploy(creator, 0, params)));
    assertTrue(coll.burnable(), "burnable decoded");
    assertFalse(coll.transferable(), "soulbound decoded");
    assertFalse(coll.revocable(), "not revocable");
  }

  function test_revoke_cannotBeBlockedByHolder() external {
    HupDropCollectionLSP7V2 coll = _deploy(REVOCABLE | BURNABLE | TRANSFERABLE, 0);
    HostileHolder refuser = new HostileHolder(false);
    HostileHolder burner = new HostileHolder(true);
    coll.engineMint(address(refuser), 1, 3);
    coll.engineMint(address(burner), 4, 2);

    vm.prank(address(refuser));
    vm.expectRevert();
    coll.burn(address(refuser), 1, "");

    vm.startPrank(creator);
    coll.revoke(address(refuser), 3);
    coll.revoke{ gas: 500_000 }(address(burner), 2);
    vm.stopPrank();
    assertEq(coll.totalSupply(), 0, "all revoked");
  }
}
