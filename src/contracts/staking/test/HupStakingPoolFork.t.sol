// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "forge-std/Test.sol";

import {HupStakingPool} from "../src/HupStakingPool.sol";

/// @dev The pool against LUKSO's real deposit contract and EIP-7002 system contract, on a fork.
///      Skipped unless LUKSO_RPC is set:
///        LUKSO_RPC=https://rpc.mainnet.lukso.network forge test --match-contract Fork
contract HupStakingPoolForkTest is Test {
  HupStakingPool pool;
  address owner = makeAddr("owner");
  address operator = makeAddr("operator");
  address alice = makeAddr("alice");
  bool forked;

  function setUp() public {
    string memory rpc = vm.envOr("LUKSO_RPC", string(""));
    if (bytes(rpc).length == 0) return;
    vm.createSelectFork(rpc);
    forked = true;
    pool = new HupStakingPool(owner, operator, owner, 1000, 1000 ether);
    vm.deal(alice, 100 ether);
  }

  /// @dev The deposit data root the deposit contract recomputes: the SSZ hash tree root of
  ///      (pubkey, withdrawal credentials, amount in gwei, signature).
  function _depositDataRoot(bytes memory _pubkey, bytes memory _credentials, bytes memory _signature)
    internal
    pure
    returns (bytes32)
  {
    bytes32 pubkeyRoot = sha256(abi.encodePacked(_pubkey, bytes16(0)));
    bytes memory first = new bytes(64);
    bytes memory rest = new bytes(32);
    for (uint256 i = 0; i < 64; i++) first[i] = _signature[i];
    for (uint256 i = 0; i < 32; i++) rest[i] = _signature[64 + i];
    bytes32 signatureRoot = sha256(abi.encodePacked(sha256(first), sha256(abi.encodePacked(rest, bytes32(0)))));
    // 32 LYX is 32e9 gwei, little-endian in eight bytes
    bytes8 amount = bytes8(uint64(0x0040597307000000));
    return sha256(
      abi.encodePacked(
        sha256(abi.encodePacked(pubkeyRoot, _credentials)), sha256(abi.encodePacked(amount, bytes24(0), signatureRoot))
      )
    );
  }

  function test_Fork_DepositAndExitAgainstTheRealContracts() public {
    if (!forked) {
      vm.skip(true);
      return;
    }

    vm.prank(alice);
    pool.stake{value: 40 ether}();

    bytes[] memory pubkeys = new bytes[](1);
    bytes[] memory signatures = new bytes[](1);
    bytes32[] memory roots = new bytes32[](1);
    pubkeys[0] = abi.encodePacked(keccak256("hup fork test key"), bytes16(keccak256("more")));
    signatures[0] = abi.encodePacked(keccak256("a"), keccak256("b"), keccak256("c"));
    bytes memory credentials = abi.encodePacked(bytes1(0x01), bytes11(0), address(pool));
    roots[0] = _depositDataRoot(pubkeys[0], credentials, signatures[0]);

    uint256 depositContractBefore = address(pool.DEPOSIT_CONTRACT()).balance;
    bytes32 root = pool.DEPOSIT_CONTRACT().get_deposit_root();
    vm.prank(operator);
    pool.depositValidators(pubkeys, signatures, roots, root);
    assertEq(address(pool.DEPOSIT_CONTRACT()).balance, depositContractBefore + 32 ether);
    assertEq(pool.activeValidators(), 1);
    assertEq(address(pool).balance, 8 ether);

    // The real system contract quotes a fee and takes the request
    uint256 fee = pool.exitFee();
    assertGt(fee, 0);
    vm.deal(operator, 1 ether);
    vm.prank(operator);
    pool.requestExit{value: fee + 5}(pubkeys[0]);
    assertEq(operator.balance, 1 ether - fee);
    assertEq(pool.exitingPrincipal(), 32 ether);
    assertEq(address(pool).balance, 8 ether);
  }
}
