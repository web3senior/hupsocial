// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { LSP8IdentifiableDigitalAsset } from "@lukso/lsp8-contracts/contracts/LSP8IdentifiableDigitalAsset.sol";
import { LSP8Burnable } from "@lukso/lsp8-contracts/contracts/extensions/LSP8Burnable/LSP8Burnable.sol";
import { LSP8Enumerable } from "@lukso/lsp8-contracts/contracts/extensions/LSP8Enumerable/LSP8Enumerable.sol";
import { _LSP8_TOKENID_FORMAT_NUMBER, _LSP8_TOKEN_METADATA_BASE_URI } from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import { IERC165 } from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import { ERC165Checker } from "@openzeppelin/contracts/utils/introspection/ERC165Checker.sol";
import { ILSP1UniversalReceiver } from "@lukso/lsp1-contracts/contracts/ILSP1UniversalReceiver.sol";
import { _INTERFACEID_LSP1 } from "@lukso/lsp1-contracts/contracts/LSP1Constants.sol";
import { _TYPEID_LSP8_TOKENSSENDER } from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import { _LSP4_CREATORS_ARRAY_KEY, _LSP4_CREATORS_MAP_KEY_PREFIX } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";
import { _LSP4_METADATA_KEY, _LSP4_TOKEN_TYPE_NFT, _LSP4_TOKEN_TYPE_COLLECTION } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";

/**
 * @title Hup Drop Collection V2 (LSP8)
 * @author Hup Labs
 * @notice A numbered collection launched through Hup Drops on LUKSO, for tokenized things as
 *         well as art: tickets, certificates, physical-item claims. Everything
 *         HupDropCollectionLSP8 does, plus three terms fixed at launch — whether tokens can move
 *         between profiles, whether the creator can take one back, and (as before) whether
 *         holders can burn them — and creator mints straight to profiles, with no public phase.
 * @dev The LUKSO twin of HupDropCollection721V2. Token ids are allocated here, from
 *      `totalMinted + 1`, for both mint paths: the engine's own counter does not see creator
 *      mints, so following its id range after an airdrop would re-mint an existing id. The
 *      transfer rule sits in `_beforeTokenTransfer`, which LSP8 runs for mints, burns and
 *      transfers alike. Creator mints and revocations take no fee and touch no funds.
 * @custom:version 2.0.0
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 💧
 */
contract HupDropCollectionLSP8V2 is LSP8Burnable, LSP8Enumerable {
  // --- Storage ---

  uint96 public constant MAX_ROYALTY_BPS = 1_000;

  /// @notice Most recipients one `creatorMint` call may name, so a batch fits in a block.
  uint256 public constant MAX_AIRDROP_RECIPIENTS = 200;

  /// @notice Most tokens one `creatorMint` call may mint in total, for the same reason.
  uint256 public constant MAX_AIRDROP_TOKENS = 500;

  /// @dev ERC2981 interface id, registered alongside the LSP8 ids.
  bytes4 private constant _INTERFACEID_ERC2981 = 0x2a55205a;

  /// @dev Gas the holder's sender notification gets during `revoke`, so it can never block one.
  uint256 private constant _REVOKE_NOTIFY_GAS = 100_000;

  /// @dev LSP0ERC725Account's ERC165 id, for the LSP4CreatorsMap entry.
  bytes4 private constant _INTERFACEID_LSP0 = 0x24871b3d;

  /// @notice The HupDrops engine, the only minter besides the creator's own airdrops.
  address public immutable drops;

  /// @notice Total mintable tokens, fixed forever. 0 = open edition.
  uint256 public immutable maxSupply;

  /// @notice Whether holders can destroy their own tokens. A term of the sale, fixed at launch.
  bool public immutable burnable;

  /// @notice Whether tokens can move between profiles. False makes them soulbound. Fixed at launch.
  bool public immutable transferable;

  /// @notice Whether the creator can take a token back (burn it from its holder). Fixed at launch.
  bool public immutable revocable;

  /// @notice Tokens minted so far by either path; ids are 1..totalMinted.
  uint256 public totalMinted;

  /// @notice Once true, the metadata data keys can never change again.
  bool public metadataFrozen;

  /// @notice ERC2981 royalty receiver (address(0) = no royalty).
  address public royaltyReceiver;

  /// @notice ERC2981 royalty share in basis points.
  uint96 public royaltyBps;

  /// @dev True only inside `revoke`, where the holder's sender notification is best effort.
  bool private _revoking;

  // --- Events ---

  event MetadataFrozen();
  event RoyaltyUpdated(address receiver, uint96 royaltyBps);
  event CreatorMinted(address indexed to, uint256 firstTokenId, uint256 quantity);
  event Revoked(address indexed holder, bytes32 indexed tokenId);

  // --- Errors ---

  error OnlyDrops();
  error SupplyExceeded();
  error MetadataIsFrozen();
  error InvalidTokenType();
  error InvalidRoyalty();
  error InvalidAddress();
  error BurningDisabled();
  error NonTransferable();
  error NotRevocable();
  error InvalidBatch();

  // --- Modifiers ---

  modifier onlyDrops() {
    if (msg.sender != drops) revert OnlyDrops();
    _;
  }

  // --- Logic ---

  /**
   * @param drops_ The HupDrops engine (mint authority for public phases).
   * @param creator_ The collection owner from block one.
   * @param maxSupply_ Total mintable tokens (0 = open edition).
   * @param name_ Collection name, immutable.
   * @param symbol_ Collection symbol, immutable.
   * @param tokenType_ `_LSP4_TOKEN_TYPE_COLLECTION` (2) or `_LSP4_TOKEN_TYPE_NFT` (1).
   * @param lsp4MetadataValue_ Pre-encoded VerifiableURI for `LSP4Metadata`. Empty to set later.
   * @param baseURIValue_ Pre-encoded VerifiableURI for `LSP8TokenMetadataBaseURI`. Empty for NFT type.
   * @param royaltyReceiver_ ERC2981 receiver (address(0) with 0 bps to skip).
   * @param royaltyBps_ ERC2981 royalty, capped at MAX_ROYALTY_BPS.
   * @param flags_ Launch terms, fixed forever: bit 0 burnable, bit 1 transferable, bit 2 revocable.
   */
  constructor(
    address drops_,
    address creator_,
    uint256 maxSupply_,
    string memory name_,
    string memory symbol_,
    uint256 tokenType_,
    bytes memory lsp4MetadataValue_,
    bytes memory baseURIValue_,
    address royaltyReceiver_,
    uint96 royaltyBps_,
    uint8 flags_
  ) LSP8IdentifiableDigitalAsset(name_, symbol_, creator_, tokenType_, _LSP8_TOKENID_FORMAT_NUMBER) {
    if (drops_ == address(0)) revert InvalidAddress();
    if (tokenType_ != _LSP4_TOKEN_TYPE_NFT && tokenType_ != _LSP4_TOKEN_TYPE_COLLECTION) revert InvalidTokenType();

    drops = drops_;
    maxSupply = maxSupply_;
    burnable = flags_ & 1 != 0;
    transferable = flags_ & 2 != 0;
    revocable = flags_ & 4 != 0;

    if (lsp4MetadataValue_.length > 0) {
      _setData(_LSP4_METADATA_KEY, lsp4MetadataValue_);
    }
    if (baseURIValue_.length > 0) {
      _setData(_LSP8_TOKEN_METADATA_BASE_URI, baseURIValue_);
    }

    _recordCreator(creator_);

    if (royaltyBps_ > 0) {
      if (royaltyBps_ > MAX_ROYALTY_BPS) revert InvalidRoyalty();
      if (royaltyReceiver_ == address(0)) revert InvalidAddress();
      royaltyReceiver = royaltyReceiver_;
      royaltyBps = royaltyBps_;
    }
  }

  /**
   * @notice Mints `_quantity` tokens to `_to` for a public phase. Engine only.
   * @dev The engine's id range is ignored on purpose; see the contract notes.
   */
  function engineMint(address _to, uint256, uint256 _quantity) external onlyDrops {
    _mintRun(_to, _quantity);
  }

  /**
   * @notice Mints straight to profiles: tickets to guests, certificates to graduates. Owner
   *         only, no fee, bounded by `maxSupply` like any mint.
   */
  function creatorMint(address[] calldata _recipients, uint256[] calldata _quantities) external onlyOwner {
    uint256 count = _recipients.length;
    if (count == 0 || count > MAX_AIRDROP_RECIPIENTS || count != _quantities.length) revert InvalidBatch();

    uint256 total;
    for (uint256 i = 0; i < count; i++) {
      if (_recipients[i] == address(0) || _quantities[i] == 0) revert InvalidBatch();
      total += _quantities[i];
    }
    if (total > MAX_AIRDROP_TOKENS) revert InvalidBatch();

    for (uint256 i = 0; i < count; i++) {
      uint256 first = totalMinted + 1;
      _mintRun(_recipients[i], _quantities[i]);
      emit CreatorMinted(_recipients[i], first, _quantities[i]);
    }
  }

  /**
   * @notice Takes a token back from whoever holds it, burning it. Owner only, and only on a
   *         collection launched revocable.
   * @dev The internal burn skips the operator-or-owner check the public `burn` applies: that is
   *      the power `revocable` discloses, and it does not depend on `burnable`.
   */
  function revoke(bytes32 _tokenId) external onlyOwner {
    if (!revocable) revert NotRevocable();

    address holder = tokenOwnerOf(_tokenId);
    // The holder is still notified, but a holder whose universalReceiver reverts can no longer refuse it
    _revoking = true;
    _burn(_tokenId, "");
    _revoking = false;

    emit Revoked(holder, _tokenId);
  }

  /// @notice The ILSP8CappedSupply getter marketplaces read. 0 = open edition.
  function tokenSupplyCap() public view returns (uint256) {
    return maxSupply;
  }

  /// @notice Destroys `tokenId`, if launched burnable. Operator or owner.
  function burn(bytes32 tokenId, bytes memory data) public virtual override {
    if (!burnable) revert BurningDisabled();

    super.burn(tokenId, data);
  }

  /// @notice Locks the metadata data keys forever. Irreversible.
  function freezeMetadata() external onlyOwner {
    metadataFrozen = true;

    emit MetadataFrozen();
  }

  /// @notice Updates the ERC2981 royalty. 0 bps clears it.
  function setRoyalty(address _receiver, uint96 _royaltyBps) external onlyOwner {
    if (_royaltyBps > MAX_ROYALTY_BPS) revert InvalidRoyalty();
    if (_royaltyBps > 0 && _receiver == address(0)) revert InvalidAddress();

    royaltyReceiver = _royaltyBps == 0 ? address(0) : _receiver;
    royaltyBps = _royaltyBps;

    emit RoyaltyUpdated(royaltyReceiver, _royaltyBps);
  }

  /// @notice ERC2981 royalty info, uniform across every Hup Drop collection on every chain.
  function royaltyInfo(uint256, uint256 _salePrice) external view returns (address receiver, uint256 royaltyAmount) {
    receiver = royaltyReceiver;
    royaltyAmount = receiver == address(0) ? 0 : (_salePrice * royaltyBps) / 10_000;
  }

  function supportsInterface(bytes4 _interfaceId) public view virtual override returns (bool) {
    return _interfaceId == _INTERFACEID_ERC2981 || super.supportsInterface(_interfaceId);
  }

  /// @dev The one mint path both entry points share: ids from this contract's own counter.
  function _mintRun(address _to, uint256 _quantity) private {
    if (maxSupply != 0 && totalMinted + _quantity > maxSupply) revert SupplyExceeded();

    uint256 first = totalMinted + 1;
    totalMinted += _quantity;

    for (uint256 i = 0; i < _quantity; i++) {
      _mint(_to, bytes32(first + i), true, "");
    }
  }

  /**
   * @dev Refuses profile-to-profile moves on a non-transferable collection; mints and burns pass.
   *      LSP8Enumerable and the base both define the hook, so it is named here as in V1, and
   *      `super` keeps the enumerable index correct.
   */
  function _beforeTokenTransfer(
    address from,
    address to,
    bytes32 tokenId,
    bool force,
    bytes memory data
  ) internal virtual override(LSP8IdentifiableDigitalAsset, LSP8Enumerable) {
    if (!transferable && from != address(0) && to != address(0)) revert NonTransferable();
    super._beforeTokenTransfer(from, to, tokenId, force, data);
  }

  /**
   * @dev During `revoke`, the holder's LSP1 notification gets a fixed gas allowance and its
   *      result is ignored, so a reverting (or gas-burning) receiver cannot block a revocation.
   *      A raw call with no return data copied, so a huge return cannot either. Every other
   *      burn and transfer notifies exactly as LSP8 does.
   */
  function _notifyTokenSender(address from, bytes memory lsp1Data) internal virtual override {
    if (!_revoking) return super._notifyTokenSender(from, lsp1Data);
    if (!ERC165Checker.supportsERC165InterfaceUnchecked(from, _INTERFACEID_LSP1)) return;

    bytes memory callData = abi.encodeCall(ILSP1UniversalReceiver.universalReceiver, (_TYPEID_LSP8_TOKENSSENDER, lsp1Data));
    assembly {
      pop(call(_REVOKE_NOTIFY_GAS, from, 0, add(callData, 0x20), mload(callData), 0, 0))
    }
  }

  /// @dev Publishes the creator into `LSP4Creators[]`, exactly as V1 does.
  function _recordCreator(address creator_) private {
    _setData(_LSP4_CREATORS_ARRAY_KEY, abi.encodePacked(bytes16(uint128(1))));

    _setData(
      bytes32(bytes.concat(bytes16(_LSP4_CREATORS_ARRAY_KEY), bytes16(uint128(0)))),
      abi.encodePacked(creator_)
    );

    _setData(
      bytes32(bytes.concat(_LSP4_CREATORS_MAP_KEY_PREFIX, bytes2(0), bytes20(creator_))),
      abi.encodePacked(_creatorInterfaceId(creator_), bytes16(uint128(0)))
    );
  }

  /// @dev LSP0ERC725Account when the creator is a Universal Profile, zero for an EOA. Code check first, as in V1.
  function _creatorInterfaceId(address creator_) private view returns (bytes4) {
    if (creator_.code.length == 0) return bytes4(0);

    try IERC165(creator_).supportsInterface(_INTERFACEID_LSP0) returns (bool supported) {
      return supported ? _INTERFACEID_LSP0 : bytes4(0);
    } catch {
      return bytes4(0);
    }
  }

  /// @dev Enforces the metadata freeze at the storage layer, as in V1.
  function _setData(bytes32 dataKey, bytes memory dataValue) internal virtual override {
    if (metadataFrozen && (dataKey == _LSP4_METADATA_KEY || dataKey == _LSP8_TOKEN_METADATA_BASE_URI)) revert MetadataIsFrozen();

    super._setData(dataKey, dataValue);
  }
}
