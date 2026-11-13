// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "forge-std/Test.sol";

import {HupStakingPool} from "../src/HupStakingPool.sol";
import {IHupStakingPool} from "../src/IHupStakingPool.sol";

/// @dev Stands in for the consensus deposit contract: keeps the LYX and counts deposits.
contract MockDepositContract {
  bytes32 public root;
  uint256 public count;
  bytes public lastCredentials;

  function deposit(bytes calldata, bytes calldata _credentials, bytes calldata, bytes32) external payable {
    require(msg.value == 32 ether, "value");
    lastCredentials = _credentials;
    count++;
    root = keccak256(abi.encode(root, count));
  }

  function get_deposit_root() external view returns (bytes32) {
    return root;
  }
}

/// @dev Stands in for the EIP-7002 system contract: empty calldata reads the fee, 56 bytes is a request.
contract MockExitRequests {
  uint256 public constant FEE = 7;
  uint256 public requests;

  fallback() external payable {
    if (msg.data.length == 0) {
      uint256 fee = FEE;
      assembly {
        mstore(0, fee)
        return(0, 32)
      }
    }
    require(msg.data.length == 56 && msg.value >= FEE, "request");
    requests++;
  }
}

/// @dev A smart contract account whose receive logic needs more than the 2300 gas stipend.
contract SmartAccount {
  uint256 public received;

  receive() external payable {
    received += msg.value;
  }

  function stake(HupStakingPool _pool) external payable {
    _pool.stake{value: msg.value}();
  }

  function unstake(HupStakingPool _pool, uint256 _shares) external {
    _pool.unstake(_shares);
  }
}

contract HupStakingPoolTest is Test {
  HupStakingPool pool;
  MockDepositContract depositContract;
  MockExitRequests exitRequests;

  address owner = makeAddr("owner");
  address operator = makeAddr("operator");
  address feeRecipient = makeAddr("feeRecipient");
  address alice = makeAddr("alice");
  address bob = makeAddr("bob");
  address carol = makeAddr("carol");

  uint16 constant FEE_BPS = 1000;

  function setUp() public {
    pool = new HupStakingPool(owner, operator, feeRecipient, FEE_BPS, 1_000_000 ether);
    vm.etch(address(pool.DEPOSIT_CONTRACT()), address(new MockDepositContract()).code);
    vm.etch(pool.EXIT_REQUESTS(), address(new MockExitRequests()).code);
    depositContract = MockDepositContract(address(pool.DEPOSIT_CONTRACT()));
    exitRequests = MockExitRequests(payable(pool.EXIT_REQUESTS()));
    vm.deal(alice, 1000 ether);
    vm.deal(bob, 1000 ether);
    vm.deal(carol, 100_000 ether);
  }

  // --- Helpers ---

  function _pubkey(uint256 _i) internal pure returns (bytes memory) {
    return abi.encodePacked(bytes32(_i + 1), bytes16(0));
  }

  function _deposit(uint256 _from, uint256 _count) internal {
    bytes[] memory pubkeys = new bytes[](_count);
    bytes[] memory signatures = new bytes[](_count);
    bytes32[] memory roots = new bytes32[](_count);
    for (uint256 i = 0; i < _count; i++) {
      pubkeys[i] = _pubkey(_from + i);
      signatures[i] = new bytes(96);
    }
    bytes32 root = depositContract.get_deposit_root();
    vm.prank(operator);
    pool.depositValidators(pubkeys, signatures, roots, root);
  }

  /// @dev LYX reaching the pool the way the chain pays withdrawals: no code runs.
  function _arrive(uint256 _amount) internal {
    vm.deal(address(pool), address(pool).balance + _amount);
  }

  function _stake(address _who, uint256 _amount) internal returns (uint256) {
    vm.prank(_who);
    return pool.stake{value: _amount}();
  }

  function _assertBooksBalance() internal view {
    assertEq(
      pool.totalPooled() + pool.queued() + pool.feesOwed() + pool.pending() + pool.quarantined(),
      pool.held() + 32 ether * pool.activeValidators() + pool.exitingPrincipal(),
      "books"
    );
    assertEq(pool.held(), address(pool).balance, "held");
  }

  // --- Tests ---

  function test_StakeThenUnstakeIsPaidAtOnce() public {
    uint256 shares = _stake(alice, 10 ether);
    assertEq(pool.assetsOf(alice), 10 ether);

    vm.prank(alice);
    (, bool paid) = pool.unstake(shares);
    assertTrue(paid);
    assertEq(alice.balance, 1000 ether);
    assertEq(pool.totalShares(), 0);
    _assertBooksBalance();
  }

  function test_SmartAccountIsPaid() public {
    SmartAccount account = new SmartAccount();
    account.stake{value: 5 ether}(pool);
    account.unstake(pool, pool.sharesOf(address(account)));
    assertEq(account.received(), 5 ether);
  }

  function test_PlainTransferIsRewardNotStake() public {
    _stake(alice, 10 ether);
    vm.prank(bob);
    (bool ok,) = address(pool).call{value: 1 ether}("");
    assertTrue(ok);
    assertEq(pool.sharesOf(bob), 0);
    pool.sync();
    assertEq(pool.pending(), 1 ether);
    _assertBooksBalance();
  }

  function test_DepositUsesPoolAsWithdrawalAddress() public {
    _stake(alice, 70 ether);
    _deposit(0, 2);
    assertEq(pool.activeValidators(), 2);
    assertEq(address(pool).balance, 6 ether);
    assertEq(depositContract.lastCredentials(), abi.encodePacked(bytes1(0x01), bytes11(0), address(pool)));
    assertEq(pool.assetsOf(alice), 70 ether);
    _assertBooksBalance();
  }

  function test_DepositGuards() public {
    _stake(alice, 40 ether);
    bytes[] memory pubkeys = new bytes[](1);
    bytes[] memory signatures = new bytes[](1);
    bytes32[] memory roots = new bytes32[](1);
    pubkeys[0] = _pubkey(0);
    signatures[0] = new bytes(96);

    vm.expectRevert(IHupStakingPool.NotOperator.selector);
    pool.depositValidators(pubkeys, signatures, roots, bytes32(0));

    vm.startPrank(operator);
    vm.expectRevert(IHupStakingPool.DepositRootChanged.selector);
    pool.depositValidators(pubkeys, signatures, roots, bytes32(uint256(1)));

    pool.depositValidators(pubkeys, signatures, roots, bytes32(0));
    vm.stopPrank();

    // The same key can never be deposited twice
    _stake(alice, 40 ether);
    bytes32 root = depositContract.get_deposit_root();
    vm.prank(operator);
    vm.expectRevert(IHupStakingPool.InvalidValidatorStatus.selector);
    pool.depositValidators(pubkeys, signatures, roots, root);
  }

  function test_DepositNeverSpendsQueuedWithdrawals() public {
    uint256 aliceShares = _stake(alice, 32 ether);
    _deposit(0, 1);
    vm.prank(alice);
    (, bool paid) = pool.unstake(aliceShares);
    assertFalse(paid);

    // Bob's 32 LYX covers Alice's queue, so it cannot fund a validator
    _stake(bob, 32 ether);
    bytes[] memory pubkeys = new bytes[](1);
    bytes[] memory signatures = new bytes[](1);
    bytes32[] memory roots = new bytes32[](1);
    pubkeys[0] = _pubkey(1);
    signatures[0] = new bytes(96);
    bytes32 root = depositContract.get_deposit_root();
    vm.prank(operator);
    vm.expectRevert(IHupStakingPool.InsufficientBuffer.selector);
    pool.depositValidators(pubkeys, signatures, roots, root);
  }

  function test_RewardsStreamWithFee() public {
    _stake(alice, 32 ether);
    _deposit(0, 1);

    _arrive(1 ether);
    pool.sync();
    assertEq(pool.pending(), 1 ether);
    assertEq(pool.assetsOf(alice), 32 ether);

    skip(pool.RELEASE_PERIOD());
    pool.sync();
    assertEq(pool.pending(), 0);
    assertEq(pool.feesOwed(), 0.1 ether);
    assertApproxEqAbs(pool.assetsOf(alice), 32.9 ether, 1e6);
    _assertBooksBalance();

    pool.claimFees();
    assertEq(feeRecipient.balance, 0.1 ether);
    _assertBooksBalance();
  }

  function test_FlashStakerEarnsNothingFromAnArrival() public {
    _stake(alice, 32 ether);
    _deposit(0, 1);

    // A sweep lands; Carol stakes a fortune in the same block and leaves in the next
    _arrive(1 ether);
    uint256 carolShares = _stake(carol, 50_000 ether);
    skip(12);
    vm.prank(carol);
    (, bool paid) = pool.unstake(carolShares);
    assertTrue(paid);
    // She takes less than a ten-thousandth of the reward
    assertLt(carol.balance, 100_000 ether + 0.0001 ether);
    _assertBooksBalance();
  }

  function test_QueuedUnstakeIsPaidByAnExit() public {
    uint256 aliceShares = _stake(alice, 32 ether);
    uint256 bobShares = _stake(bob, 32 ether);
    _deposit(0, 2);

    // Nobody but the operator may exit a validator while the queue is covered
    vm.prank(carol);
    vm.expectRevert(IHupStakingPool.ExitNotNeeded.selector);
    pool.requestExit{value: 7}(_pubkey(0));

    vm.prank(alice);
    (uint256 aliceId, bool paid) = pool.unstake(aliceShares);
    assertFalse(paid);
    assertEq(pool.queued(), 32 ether);
    assertEq(pool.exitDeficit(), 32 ether);
    _assertBooksBalance();

    // Now anyone may, and the fee above the chain's is returned
    uint256 carolBefore = carol.balance;
    vm.prank(carol);
    pool.requestExit{value: 100}(_pubkey(0));
    assertEq(carol.balance, carolBefore - 7);
    assertEq(exitRequests.requests(), 1);
    assertEq(pool.activeValidators(), 1);
    assertEq(pool.exitingPrincipal(), 32 ether);
    assertEq(pool.exitDeficit(), 0);
    _assertBooksBalance();

    // One exit covers the queue, so a second validator stays in
    vm.prank(carol);
    vm.expectRevert(IHupStakingPool.ExitNotNeeded.selector);
    pool.requestExit{value: 7}(_pubkey(1));

    // A dropped request can be sent again by anyone
    vm.prank(carol);
    pool.requestExit{value: 7}(_pubkey(0));
    assertEq(exitRequests.requests(), 2);
    assertEq(pool.exitingPrincipal(), 32 ether);

    vm.prank(alice);
    vm.expectRevert(IHupStakingPool.NotClaimable.selector);
    pool.claim(aliceId);

    // The exit pays out: principal, never reward
    _arrive(32 ether);
    vm.prank(bob);
    vm.expectRevert(IHupStakingPool.NotWithdrawalOwner.selector);
    pool.claim(aliceId);
    vm.prank(alice);
    pool.claim(aliceId);
    assertEq(alice.balance, 1000 ether);
    assertEq(pool.exitingPrincipal(), 0);
    assertEq(pool.pending(), 0);
    assertEq(pool.quarantined(), 0);
    assertEq(pool.assetsOf(bob), 32 ether);
    assertEq(pool.sharesOf(bob), bobShares);
    _assertBooksBalance();
  }

  function test_QueueIsFirstComeFirstPaid() public {
    uint256 aliceShares = _stake(alice, 32 ether);
    uint256 bobShares = _stake(bob, 32 ether);
    _deposit(0, 2);

    vm.prank(alice);
    (uint256 aliceId,) = pool.unstake(aliceShares);
    vm.prank(bob);
    (uint256 bobId,) = pool.unstake(bobShares / 2);

    // 16 LYX of fresh stake reaches neither: Alice is first and needs 32
    _stake(carol, 16 ether);
    assertFalse(pool.isClaimable(aliceId));
    assertFalse(pool.isClaimable(bobId));

    _stake(carol, 16 ether);
    assertTrue(pool.isClaimable(aliceId));
    assertFalse(pool.isClaimable(bobId));

    vm.prank(alice);
    pool.claim(aliceId);
    assertFalse(pool.isClaimable(bobId));
    _assertBooksBalance();
  }

  function test_UnmarkedExitIsQuarantinedNotCountedTwice() public {
    _stake(alice, 64 ether);
    _deposit(0, 2);

    // A validator exits with its own key and the 32 LYX lands before the operator says so
    _arrive(32 ether);
    pool.sync();
    assertEq(pool.quarantined(), 32 ether);
    skip(pool.RELEASE_PERIOD());
    pool.sync();
    assertEq(pool.assetsOf(alice), 64 ether);

    bytes[] memory pubkeys = new bytes[](1);
    pubkeys[0] = _pubkey(0);
    vm.prank(operator);
    pool.markExiting(pubkeys);
    assertEq(pool.quarantined(), 0);
    assertEq(pool.exitingPrincipal(), 0);
    assertEq(pool.activeValidators(), 1);
    assertEq(pool.assetsOf(alice), 64 ether);
    _assertBooksBalance();
  }

  function test_OwnerReleasesAQuarantinedDonation() public {
    _stake(alice, 32 ether);
    _arrive(20 ether);
    pool.sync();
    assertEq(pool.quarantined(), 20 ether);

    vm.expectRevert();
    pool.releaseQuarantine(20 ether);
    vm.prank(owner);
    pool.releaseQuarantine(20 ether);
    skip(pool.RELEASE_PERIOD());
    pool.sync();
    assertApproxEqAbs(pool.assetsOf(alice), 50 ether, 1e6);
    _assertBooksBalance();
  }

  function test_LossIsSharedWhenReported() public {
    _stake(alice, 32 ether);
    _stake(bob, 32 ether);
    _deposit(0, 2);

    // A slashed validator is marked, then returns 30 LYX
    bytes[] memory pubkeys = new bytes[](1);
    pubkeys[0] = _pubkey(0);
    vm.prank(operator);
    pool.markExiting(pubkeys);
    _arrive(30 ether);
    pool.sync();
    assertEq(pool.exitingPrincipal(), 2 ether);

    vm.prank(owner);
    pool.reportLoss(2 ether);
    assertApproxEqAbs(pool.assetsOf(alice), 31 ether, 1e6);
    assertApproxEqAbs(pool.assetsOf(bob), 31 ether, 1e6);
    _assertBooksBalance();
  }

  function test_UnreportedLossIsRepaidByRewards() public {
    _stake(alice, 64 ether);
    _deposit(0, 2);
    bytes[] memory pubkeys = new bytes[](1);
    pubkeys[0] = _pubkey(0);
    vm.prank(operator);
    pool.markExiting(pubkeys);
    _arrive(31 ether);
    pool.sync();

    // The next rewards repay the missing LYX before any reaches stakers
    _arrive(1.5 ether);
    pool.sync();
    assertEq(pool.exitingPrincipal(), 0);
    assertEq(pool.pending(), 0.5 ether);
    _assertBooksBalance();
  }

  function test_FirstStakerCannotInflateTheSharePrice() public {
    // Carol stakes one wei, donates, and waits for it all to be released
    _stake(carol, 1);
    vm.prank(carol);
    (bool ok,) = address(pool).call{value: 10 ether}("");
    assertTrue(ok);
    pool.sync();
    skip(pool.RELEASE_PERIOD());
    pool.sync();

    // Alice still gets shares worth what she staked, to within a dust-sized rounding
    uint256 shares = _stake(alice, 1 ether);
    assertGt(shares, 0);
    assertApproxEqRel(pool.assetsOf(alice), 1 ether, 0.02e18);
    _assertBooksBalance();
  }

  function test_RewardsWaitWhileNobodyIsStaked() public {
    uint256 shares = _stake(alice, 10 ether);
    _arrive(1 ether);
    vm.prank(alice);
    pool.unstake(shares);

    skip(30 days);
    pool.sync();
    assertEq(pool.totalPooled(), 0);
    assertEq(pool.pending(), 1 ether);

    // The next staker pays a fair price and earns the waiting reward over the release period
    _stake(bob, 1 ether);
    assertEq(pool.assetsOf(bob), 1 ether);
    skip(pool.RELEASE_PERIOD());
    pool.sync();
    assertApproxEqAbs(pool.assetsOf(bob), 1.9 ether, 1e6);
    _assertBooksBalance();
  }

  function test_PausingStopsStakesOnly() public {
    uint256 shares = _stake(alice, 5 ether);
    vm.prank(owner);
    pool.setDepositsPaused(true);

    vm.prank(bob);
    vm.expectRevert(IHupStakingPool.DepositsPaused.selector);
    pool.stake{value: 1 ether}();

    vm.prank(alice);
    (, bool paid) = pool.unstake(shares);
    assertTrue(paid);
  }

  function test_StakeCapHoldsStakesNotRewards() public {
    vm.prank(owner);
    pool.setStakeCap(40 ether);
    _stake(alice, 32 ether);
    vm.prank(bob);
    vm.expectRevert(IHupStakingPool.StakeCapExceeded.selector);
    pool.stake{value: 9 ether}();
    _stake(bob, 8 ether);

    // Rewards carry the pool past the cap without blocking anything but new stakes
    _arrive(2 ether);
    pool.sync();
    skip(pool.RELEASE_PERIOD());
    uint256 shares = pool.sharesOf(alice);
    vm.prank(alice);
    (, bool paid) = pool.unstake(shares);
    assertTrue(paid);
    _assertBooksBalance();
  }

  function test_EveryoneCanLeaveAfterALoss() public {
    uint256 aliceShares = _stake(alice, 32 ether);
    uint256 bobShares = _stake(bob, 32 ether);
    _deposit(0, 2);
    bytes[] memory pubkeys = new bytes[](2);
    pubkeys[0] = _pubkey(0);
    pubkeys[1] = _pubkey(1);
    vm.prank(operator);
    pool.markExiting(pubkeys);
    _arrive(40 ether);
    vm.prank(owner);
    pool.reportLoss(24 ether);

    vm.prank(alice);
    (, bool alicePaid) = pool.unstake(aliceShares);
    vm.prank(bob);
    (, bool bobPaid) = pool.unstake(bobShares);
    assertTrue(alicePaid && bobPaid);
    assertApproxEqAbs(alice.balance, 1000 ether - 12 ether, 1e6);
    assertApproxEqAbs(bob.balance, 1000 ether - 12 ether, 1e6);
    assertEq(pool.totalShares(), 0);
    _assertBooksBalance();
  }

  function test_FeesNeverDelayAClaimableWithdrawal() public {
    uint256 aliceShares = _stake(alice, 32 ether);
    _stake(bob, 32 ether);
    _deposit(0, 2);
    _arrive(1 ether);
    pool.sync();

    // Alice queues; fresh stake makes her withdrawal claimable
    vm.prank(alice);
    (uint256 id,) = pool.unstake(aliceShares);
    (, uint256 owed,) = pool.withdrawals(id);
    _stake(carol, owed - address(pool).balance);
    assertTrue(pool.isClaimable(id));

    // Fees accrue as the reward is released, and cannot be taken ahead of her
    skip(pool.RELEASE_PERIOD());
    pool.sync();
    assertGt(pool.feesOwed(), 0);
    assertTrue(pool.isClaimable(id));
    vm.expectRevert(IHupStakingPool.InvalidAmount.selector);
    pool.claimFees();
    vm.prank(alice);
    pool.claim(id);
    _assertBooksBalance();
  }

  function test_FeeIsCapped() public {
    vm.startPrank(owner);
    vm.expectRevert(IHupStakingPool.InvalidConfig.selector);
    pool.setFeeBps(2001);
    pool.setFeeBps(2000);
    vm.stopPrank();
    assertEq(pool.feeBps(), 2000);
  }

  /// @dev Whatever stakers, the chain and the operator do, the books balance and nobody is
  ///      paid LYX the pool does not hold.
  function testFuzz_BooksAlwaysBalance(uint256[12] memory _seeds) public {
    address[3] memory users = [alice, bob, carol];
    uint256 deposited;
    uint256 exited;
    for (uint256 i = 0; i < _seeds.length; i++) {
      uint256 seed = _seeds[i];
      address user = users[seed % 3];
      uint256 action = (seed >> 8) % 6;
      if (action == 0) {
        _stake(user, bound(seed >> 16, 1e9, 200 ether));
      } else if (action == 1 && pool.sharesOf(user) > 0) {
        vm.prank(user);
        try pool.unstake(bound(seed >> 16, 1, pool.sharesOf(user))) {} catch {}
      } else if (action == 2) {
        _arrive(bound(seed >> 16, 0, 3 ether));
      } else if (action == 3 && pool.held() >= pool.feesOwed() + pool.queued() + 32 ether) {
        _deposit(deposited++, 1);
      } else if (action == 4 && exited < deposited) {
        vm.deal(operator, 1 ether);
        vm.prank(operator);
        pool.requestExit{value: 7}(_pubkey(exited++));
        _arrive(bound(seed >> 16, 28 ether, 33 ether));
      } else {
        skip(bound(seed >> 16, 1, 5 days));
      }
      pool.sync();
      _assertBooksBalance();
    }
  }
}
