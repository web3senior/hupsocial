// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "./IHupStakingVault.sol";
import "./HupStakingVault.sol";

/**
 * @title Hup Staking Vault Factory
 * @author Hup Labs
 * @notice The factory every Hup staking vault is born from, one address per chain. Hand it a token,
 *         a reward period and the reward currencies, and it makes the vault for them, or returns the
 *         one already there.
 * @dev Uses IHupStakingVault for its events and errors. CREATE2 with the settings in the salt, so a
 *      vault's address follows from what it is: anyone can compute it before it exists (a launchpad
 *      creator can point their fees at a coin's vault before launching), and the same settings
 *      always meet the same vault. Placed through the canonical CREATE2 deployer with no
 *      constructor arguments, so the factory, and every vault with the same settings, share an
 *      address on every chain. No admin, no fee.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🥩
 */
contract HupStakingVaultFactory is IHupStakingVault {
  // --- Storage ---

  /// @notice Bounds on a vault's reward period.
  uint32 public constant MIN_REWARD_PERIOD = 1 hours;
  uint32 public constant MAX_REWARD_PERIOD = 365 days;

  /// @notice The most reward currencies one vault pays in: each costs gas on every stake and claim.
  uint256 public constant MAX_REWARD_CURRENCIES = 4;

  /// @notice Whether this factory made an address.
  mapping(address => bool) public isVault;

  // --- Events ---
  // Declared in IHupStakingVault, with the errors.

  // --- Modifiers ---
  // None: making a vault is permissionless.

  // --- Logic ---

  /**
   * @notice Makes the vault for these settings, or returns the one already there.
   * @param _token The token staked.
   * @param _rewardPeriod How long each arrival of rewards streams out, in seconds.
   * @param _currencies The reward currencies, without repeats: address(0) for the native coin.
   */
  function create(address _token, uint32 _rewardPeriod, address[] calldata _currencies) external returns (address vault) {
    vault = predict(_token, _rewardPeriod, _currencies);
    if (vault.code.length > 0) return vault;

    if (_token == address(0) || _rewardPeriod < MIN_REWARD_PERIOD || _rewardPeriod > MAX_REWARD_PERIOD) revert InvalidConfig();
    if (_currencies.length == 0 || _currencies.length > MAX_REWARD_CURRENCIES) revert InvalidConfig();
    for (uint256 i = 0; i < _currencies.length; i++) {
      for (uint256 j = 0; j < i; j++) {
        if (_currencies[i] == _currencies[j]) revert InvalidConfig();
      }
    }

    vault = address(new HupStakingVault{salt: _salt(_token, _rewardPeriod, _currencies)}(_token, _rewardPeriod, _currencies));
    isVault[vault] = true;

    emit VaultCreated(vault, _token, _rewardPeriod, _currencies);
  }

  /// @notice Where the vault for these settings lives, made or not.
  function predict(address _token, uint32 _rewardPeriod, address[] calldata _currencies) public view returns (address) {
    bytes32 initHash =
      keccak256(abi.encodePacked(type(HupStakingVault).creationCode, abi.encode(_token, _rewardPeriod, _currencies)));
    return address(uint160(uint256(keccak256(abi.encodePacked(hex"ff", address(this), _salt(_token, _rewardPeriod, _currencies), initHash)))));
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  function _salt(address _token, uint32 _rewardPeriod, address[] calldata _currencies) internal pure returns (bytes32) {
    return keccak256(abi.encode(_token, _rewardPeriod, _currencies));
  }
}
