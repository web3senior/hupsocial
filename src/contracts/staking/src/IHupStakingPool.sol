// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title IHupStakingPool
 * @author Hup Labs
 * @notice Shared structs, events and errors of the Hup Staking Pool.
 * @custom:version 1.0.0
 * @custom:chain LUKSO
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🥩
 */
interface IHupStakingPool {
  // --- Structs ---

  /// @notice Where a validator key stands in the pool's books.
  enum ValidatorStatus {
    None,
    Active,
    Exiting
  }

  /// @notice One unstake waiting to be paid.
  struct Withdrawal {
    address owner;
    /// @dev LYX owed, fixed when the shares were burned.
    uint256 amount;
    /// @dev Everything ever requested up to and including this one: its place in the queue.
    uint256 cumulativeEnd;
  }

  // --- Events ---

  event Staked(address indexed account, uint256 amount, uint256 shares);

  /// @notice Shares were burned for `amount` LYX, paid at once or queued under `withdrawalId`.
  event UnstakeRequested(address indexed account, uint256 indexed withdrawalId, uint256 shares, uint256 amount);

  event WithdrawalClaimed(address indexed account, uint256 indexed withdrawalId, uint256 amount);

  /// @notice Rewards that reached stakers, and the protocol fee taken from them.
  event RewardsReleased(uint256 toStakers, uint256 fee);

  /// @notice An arrival too large to be an ordinary reward is held until it is classified.
  event ArrivalQuarantined(uint256 amount);

  event QuarantineReleased(uint256 amount);

  event ValidatorDeposited(bytes pubkey);

  /// @notice A validator left the active set; `requested` when the pool asked the chain for the exit.
  event ValidatorExiting(bytes pubkey, bool requested);

  /// @notice A validator returned less than its 32 LYX and the loss was shared among stakers.
  event LossReported(uint256 amount);

  event FeesClaimed(address indexed recipient, uint256 amount);

  event OperatorChanged(address indexed operator);

  event FeeRecipientChanged(address indexed feeRecipient);

  event FeeChanged(uint16 feeBps);

  event DepositsPausedChanged(bool paused);

  event StakeCapChanged(uint256 stakeCap);

  // --- Errors ---

  error InvalidConfig();
  error InvalidAmount();
  error TransferFailed();
  error DepositsPaused();
  /// @notice The stake would carry the pool above its cap.
  error StakeCapExceeded();
  error NotOperator();
  error NotWithdrawalOwner();
  /// @notice The queue has not reached this withdrawal yet.
  error NotClaimable();
  /// @notice Not enough free LYX in the pool for the validators asked for.
  error InsufficientBuffer();
  /// @notice The deposit contract changed since the operator checked it.
  error DepositRootChanged();
  error InvalidValidatorData();
  /// @notice The key is unknown to the pool, already used, or not in the state the call needs.
  error InvalidValidatorStatus();
  /// @notice Only the operator may exit a validator while the queue is covered.
  error ExitNotNeeded();
  /// @notice The call did not carry the chain's fee for an exit request.
  error InsufficientExitFee();
  error ExitRequestFailed();
}
