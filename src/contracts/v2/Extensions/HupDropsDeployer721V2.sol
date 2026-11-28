// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { IHupDropsDeployer } from "./IHupDrops.sol";
import { HupDropCollection721V2 } from "./HupDropCollection721V2.sol";

/**
 * @title Hup Drops Deployer V2 (ERC721)
 * @author Hup Labs
 * @notice The satellite holding HupDropCollection721V2's creation code. Registered in the
 *         HupDrops engine as standard id 5 on non-LUKSO chains, beside the V1 deployer at id 1,
 *         so V1 drops and the clients that launch them keep working untouched.
 * @dev Stateless and admin-free, like V1: one job, one caller.
 * @custom:version 2.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 💧
 */
contract HupDropsDeployer721V2 is IHupDropsDeployer {
  // --- Storage ---

  /// @notice The HupDrops engine — the only address allowed to deploy through this satellite.
  address public immutable drops;

  // --- Errors ---

  error OnlyDrops();
  error InvalidAddress();

  // --- Logic ---

  constructor(address drops_) {
    if (drops_ == address(0)) revert InvalidAddress();

    drops = drops_;
  }

  /**
   * @notice Deploys a HupDropCollection721V2 owned by `_creator`.
   * @param _params abi.encode(string name, string symbol, string baseURI, string uriSuffix,
   *        string contractURI, address royaltyReceiver, uint96 royaltyBps, uint8 flags) —
   *        flags: bit 0 burnable, bit 1 transferable, bit 2 revocable.
   */
  function deploy(address _creator, uint256 _maxSupply, bytes calldata _params) external returns (address collection) {
    if (msg.sender != drops) revert OnlyDrops();

    (
      string memory name,
      string memory symbol,
      string memory baseURI,
      string memory uriSuffix,
      string memory contractURI,
      address royaltyReceiver,
      uint96 royaltyBps,
      uint8 flags
    ) = abi.decode(_params, (string, string, string, string, string, address, uint96, uint8));

    collection = address(new HupDropCollection721V2(drops, _creator, _maxSupply, name, symbol, baseURI, uriSuffix, contractURI, royaltyReceiver, royaltyBps, flags));
  }
}
