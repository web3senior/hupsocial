// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";

import "./IHupBuybackVault.sol";
import "./HupBuybackVault.sol";

/**
 * @title Hup Buyback Vault Factory
 * @author Hup Labs
 * @notice The factory every Hup buyback vault is born from, one address per chain. Hand it a Uniswap
 *         v4 pool, the coin to buy back on it and an impact limit, and it makes the vault for them,
 *         or returns the one already there.
 * @dev Uses IHupBuybackVault for its events and errors. CREATE2 with the settings in the salt, so a
 *      vault's address follows from what it is and can be computed before it exists. Placed through
 *      the canonical CREATE2 deployer with no constructor arguments, so it shares an address on
 *      every chain. The PoolManager is a setting, not a check: the app shows a vault as verified
 *      only when it names the chain's real PoolManager and the coin's real pool. No admin, no fee.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔥
 */
contract HupBuybackVaultFactory is IHupBuybackVault {
  // --- Storage ---

  uint256 private constant BPS = 10_000;

  /// @notice Bounds on a vault's impact limit: some movement, never more than 10% a run, and never
  ///         more than the pool's fee times the protocol's share of it (20 bps at a 1% fee and a
  ///         20% share).
  uint16 public constant MIN_IMPACT_BPS = 10;
  uint16 public constant MAX_IMPACT_BPS = 1_000;

  /// @notice Whether this factory made an address.
  mapping(address => bool) public isVault;

  // --- Events ---
  // Declared in IHupBuybackVault, with the errors.

  // --- Modifiers ---
  // None: making a vault is permissionless.

  // --- Logic ---

  /**
   * @notice Makes the vault for these settings, or returns the one already there.
   * @param _poolManager The chain's Uniswap v4 PoolManager.
   * @param _key The coin's pool.
   * @param _coin The coin bought back: one of the pool's currencies, never native.
   * @param _maxImpactBps The most one run may move the price, in bps.
   */
  function create(address _poolManager, PoolKey calldata _key, address _coin, uint16 _maxImpactBps)
    external
    returns (address vault)
  {
    vault = predict(_poolManager, _key, _coin, _maxImpactBps);
    if (vault.code.length > 0) return vault;

    bool inPool = Currency.unwrap(_key.currency0) == _coin || Currency.unwrap(_key.currency1) == _coin;
    // A run reads its spend cap from the launch pool's hook, the HupLaunchpad factory: a pool without
    // one could never run
    if (_poolManager.code.length == 0 || _coin == address(0) || !inPool || address(_key.hooks).code.length == 0) {
      revert InvalidConfig();
    }
    if (_maxImpactBps < MIN_IMPACT_BPS || _maxImpactBps > MAX_IMPACT_BPS) revert InvalidConfig();
    // Pushing the price and selling back costs the pool fee, and a run at the pushed price pays
    // the pusher half its impact. The creator gets all but the protocol's share of those fees
    // back, so the limit (in pips, 100 per bp) never exceeds the fee times the protocol's share:
    // one run then pays nobody, with room to spare. A dynamic fee can drop to zero, so those
    // pools are refused.
    if (LPFeeLibrary.isDynamicFee(_key.fee)) revert InvalidConfig();
    uint256 protocolShareBps = IHupLaunchpadLookup(address(_key.hooks)).protocolShareBps();
    if (uint256(_maxImpactBps) * 100 * BPS > uint256(_key.fee) * protocolShareBps) revert InvalidConfig();

    vault = address(new HupBuybackVault{salt: _salt(_poolManager, _key, _coin, _maxImpactBps)}(_poolManager, _key, _coin, _maxImpactBps));
    isVault[vault] = true;

    emit VaultCreated(vault, _coin, _poolManager, _key, _maxImpactBps);
  }

  /// @notice Where the vault for these settings lives, made or not.
  function predict(address _poolManager, PoolKey calldata _key, address _coin, uint16 _maxImpactBps)
    public
    view
    returns (address)
  {
    bytes32 initHash = keccak256(
      abi.encodePacked(type(HupBuybackVault).creationCode, abi.encode(_poolManager, _key, _coin, _maxImpactBps))
    );
    bytes32 salt = _salt(_poolManager, _key, _coin, _maxImpactBps);
    return address(uint160(uint256(keccak256(abi.encodePacked(hex"ff", address(this), salt, initHash)))));
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  function _salt(address _poolManager, PoolKey calldata _key, address _coin, uint16 _maxImpactBps)
    internal
    pure
    returns (bytes32)
  {
    return keccak256(abi.encode(_poolManager, _key, _coin, _maxImpactBps));
  }
}
