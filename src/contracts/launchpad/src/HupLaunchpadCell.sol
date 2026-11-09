// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title Hup Launchpad Cell
 * @author Hup Labs
 * @notice One per launch, at the same address on every chain. Its first CREATE is the token and its
 *         second the CCIP pool, so both land at the same addresses everywhere, whatever their
 *         constructor arguments.
 * @dev The factory places it with CREATE2 under the launch salt; the init code takes no arguments,
 *      so the address depends on the factory and the salt alone. Chainlink's pool takes its owner
 *      from msg.sender, which makes this cell the pool's permanent owner. Only the factory may use
 *      it, and the factory calls it only inside the launch transaction, so the pool's owner
 *      functions (chain removal, rate limits, router) are unreachable afterwards.
 *
 *      Deliberate, and accepted for mainnet (2026-10-29): every pool owner power (setRouter,
 *      applyChainUpdates, rate limits, the registry's setPool) decides who may mint the coin, so an
 *      owner able to repair the CCIP configuration could also mint it. No one holds that power, Hup
 *      included. The cost is that a coin's lanes, finality policy and rate limits stay as launched:
 *      it cannot add a chain later, and if Chainlink ever retires these pool versions its transfers
 *      stop while trading on each chain carries on.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🧬
 */
contract HupLaunchpadCell {
  // --- Storage ---

  /// @notice The factory that placed this cell: its only caller.
  address public immutable factory;

  // --- Events ---
  // None: the factory's Launched event covers the launch.

  error Unauthorized();
  error DeployFailed();
  error CallFailed(bytes reason);

  // --- Modifiers ---

  modifier onlyFactory() {
    if (msg.sender != factory) revert Unauthorized();
    _;
  }

  constructor() {
    factory = msg.sender;
  }

  // --- Logic ---

  /// @notice CREATEs `_initCode`: the token first (nonce 1), then the pool (nonce 2).
  function create(bytes memory _initCode) external onlyFactory returns (address deployed) {
    assembly ("memory-safe") {
      deployed := create(0, add(_initCode, 32), mload(_initCode))
    }
    if (deployed == address(0)) revert DeployFailed();
  }

  /// @notice Calls the pool as its owner, inside the launch transaction only.
  function call(address _target, bytes calldata _data) external onlyFactory returns (bytes memory result) {
    bool ok;
    (ok, result) = _target.call(_data);
    if (!ok) revert CallFailed(result);
  }
}
