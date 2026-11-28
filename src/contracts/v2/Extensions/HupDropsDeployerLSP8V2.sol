// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { IHupDropsDeployer } from "./IHupDrops.sol";
import { HupDropCollectionLSP8V2 } from "./HupDropCollectionLSP8V2.sol";

/**
 * @title Hup Drops Deployer V2 (LSP8)
 * @author Hup Labs
 * @notice The satellite holding HupDropCollectionLSP8V2's creation code. Registered in the
 *         HupDrops engine as standard id 8 on LUKSO, beside the V1 deployer at id 4, so V1 drops
 *         and the clients that launch them keep working untouched.
 * @dev Stateless and admin-free, like V1: one job, one caller. Like V1 there is no
 *      tokenIdFormat field: the collection only ever mints `bytes32(n)`, so it always declares
 *      NUMBER.
 * @custom:version 2.0.0
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 💧
 */
contract HupDropsDeployerLSP8V2 is IHupDropsDeployer {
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
   * @notice Deploys a HupDropCollectionLSP8V2 owned by `_creator`.
   * @param _params abi.encode(string name, string symbol, uint256 tokenType,
   *        bytes lsp4MetadataValue, bytes baseURIValue, address royaltyReceiver,
   *        uint96 royaltyBps, uint8 flags) — flags: bit 0 burnable, bit 1 transferable,
   *        bit 2 revocable.
   */
  function deploy(address _creator, uint256 _maxSupply, bytes calldata _params) external returns (address collection) {
    if (msg.sender != drops) revert OnlyDrops();

    (
      string memory name,
      string memory symbol,
      uint256 tokenType,
      bytes memory lsp4MetadataValue,
      bytes memory baseURIValue,
      address royaltyReceiver,
      uint96 royaltyBps,
      uint8 flags
    ) = abi.decode(_params, (string, string, uint256, bytes, bytes, address, uint96, uint8));

    collection = address(
      new HupDropCollectionLSP8V2(
        drops,
        _creator,
        _maxSupply,
        name,
        symbol,
        tokenType,
        lsp4MetadataValue,
        baseURIValue,
        royaltyReceiver,
        royaltyBps,
        flags
      )
    );
  }
}
