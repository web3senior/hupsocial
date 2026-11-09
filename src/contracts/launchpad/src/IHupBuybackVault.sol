// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";

/**
 * @title IHupBuybackVault
 * @author Hup Labs
 * @notice Shared events and errors of Hup buyback vaults and the factory that makes them.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔥
 */
interface IHupBuybackVault {
  // --- Events ---

  /// @notice Emitted when the factory creates a vault.
  event VaultCreated(address indexed vault, address indexed coin, address indexed poolManager, PoolKey key, uint16 maxImpactBps);

  /// @notice Emitted when a buyback spends what the vault holds and burns what it bought.
  event BoughtBack(address indexed caller, uint256 spent, uint256 burned);

  /// @notice Emitted when coins the vault received directly are burned.
  event Burned(uint256 amount);

  // --- Errors ---

  error InvalidConfig();
  error Unauthorized();
  error NothingToDo();
  error AlreadyRan();
  error NotALaunchPool();
}
