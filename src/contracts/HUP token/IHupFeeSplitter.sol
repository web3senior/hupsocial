// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title IHupFeeSplitter
 * @author Hup Labs
 * @notice Shared events and errors of the Hup fee splitter.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji ⚖️
 */
interface IHupFeeSplitter {
  // --- Events ---

  /// @notice Emitted when protocol fees are split: the treasury's share paid, the buyback share held.
  event Split(address indexed currency, uint256 toTreasury, uint256 toBuyback);

  /// @notice Emitted when the keeper sells a launch's coin fees for its pair asset.
  event Converted(uint256 indexed tokenId, address indexed currency, uint256 received);

  /// @notice Emitted once, when the treasury names the buyback vault.
  event BuybackVaultSet(address indexed vault);

  /// @notice Emitted when the treasury replaces the keeper.
  event KeeperSet(address indexed previousKeeper, address indexed keeper);

  /// @notice Emitted when held buyback funds are sent to the buyback vault.
  event Funded(address indexed vault, address indexed currency, uint256 amount);

  // --- Errors ---

  error Unauthorized();
  error InvalidConfig();
  error NothingToClaim();
  error NothingToFund();
  error LaunchCoin();
  error NotAVault();
  error VaultAlreadySet();
  error VaultNotSet();
  error WrongCurrency();
}
