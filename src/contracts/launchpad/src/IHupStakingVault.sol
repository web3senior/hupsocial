// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title IHupStakingVault
 * @author Hup Labs
 * @notice Shared struct, events and errors of Hup staking vaults and the factory that makes them.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🥩
 */
interface IHupStakingVault {
  // --- Structs ---

  /// @notice One reward currency's stream in a vault, paid out evenly over the reward period.
  struct Stream {
    /// @dev Reward per second, scaled by 1e27.
    uint256 rate;
    /// @dev Reward per staked token so far, scaled by 1e27.
    uint256 perToken;
    /// @dev Reward that streamed while nobody was staked, scaled by 1e27, waiting for the next stream.
    uint256 carry;
    uint64 periodFinish;
    uint64 lastUpdate;
    /// @dev Streamed reward, scaled by 1e27, that did not divide evenly among the stakers: added to
    ///      the next update, so rounding delays a reward but never loses it.
    uint256 dust;
  }

  // --- Events ---

  /// @notice Emitted when the factory creates a vault.
  event VaultCreated(address indexed vault, address indexed token, uint32 rewardPeriod, address[] rewardCurrencies);

  /// @notice Emitted when rewards that arrived start streaming to stakers.
  event RewardAdded(address indexed currency, uint256 amount, uint64 periodFinish);

  event Staked(address indexed account, uint256 amount);

  event Unstaked(address indexed account, uint256 amount);

  event RewardPaid(address indexed currency, address indexed account, uint256 amount);

  // --- Errors ---

  error InvalidConfig();
  error InvalidAmount();
  error TransferFailed();
  /// @notice A claim named a currency the vault does not pay in.
  error UnknownCurrency();
  /// @notice Too little gas to read a reward token's balance with its whole allowance.
  error InsufficientGas();
}
