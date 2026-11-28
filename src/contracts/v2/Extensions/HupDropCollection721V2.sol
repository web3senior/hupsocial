// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721Burnable.sol";
import "@openzeppelin/contracts/token/common/ERC2981.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/// @notice ERC-5192 minimal soulbound interface: marketplaces read `locked` to hide transfers.
interface IERC5192 {
  event Locked(uint256 tokenId);
  event Unlocked(uint256 tokenId);

  function locked(uint256 tokenId) external view returns (bool);
}

/**
 * @title Hup Drop Collection V2 (ERC721)
 * @author Hup Labs
 * @notice A numbered collection launched through Hup Drops, for tokenized things as well as
 *         art: tickets, certificates, physical-item claims. Everything HupDropCollection721 does,
 *         plus three terms the creator fixes at launch and can never change: whether tokens can
 *         move between wallets, whether the creator can take one back, and (as before) whether
 *         holders can burn them. The creator can also mint straight to wallets — an airdrop —
 *         without going through a public phase.
 * @dev Token ids are allocated here, from `totalMinted + 1`, for both mint paths. The engine
 *      still passes the range it derived from its own counter, but that counter does not see
 *      creator mints, so following it after an airdrop would re-mint an existing id and revert
 *      every later public mint. The engine's `Minted` event therefore reports its own range,
 *      which matches the real ids only until the first airdrop; indexers read `Transfer`.
 *      Creator mints and revocations take no fee and touch no funds.
 *      Non-transferable tokens still mint and burn: only wallet-to-wallet moves revert.
 * @custom:version 2.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 💧
 */
contract HupDropCollection721V2 is ERC721Burnable, ERC2981, Ownable, IERC5192 {
  using Strings for uint256;

  // --- Storage ---

  uint96 public constant MAX_ROYALTY_BPS = 1_000;

  /// @notice Most recipients one `creatorMint` call may name, so a batch fits in a block.
  uint256 public constant MAX_AIRDROP_RECIPIENTS = 200;

  /// @notice Most tokens one `creatorMint` call may mint in total, for the same reason.
  uint256 public constant MAX_AIRDROP_TOKENS = 500;

  /// @notice The HupDrops engine, the only minter besides the creator's own airdrops.
  address public immutable drops;

  /// @notice Total mintable tokens, fixed forever. 0 = open edition.
  uint256 public immutable maxSupply;

  /// @notice Whether holders can destroy their own tokens. A term of the sale, fixed at launch.
  bool public immutable burnable;

  /// @notice Whether tokens can move between wallets. False makes them soulbound (ERC-5192):
  ///         certificates, memberships, points. Fixed at launch.
  bool public immutable transferable;

  /// @notice Whether the creator can take a token back (burn it from its holder): a spent
  ///         ticket, an expired membership, a revoked certificate. Fixed at launch, so a holder
  ///         always knows before minting whether the issuer keeps that power.
  bool public immutable revocable;

  /// @notice Tokens destroyed so far, by holders or by revocation.
  uint256 public totalBurned;

  /// @notice Tokens minted so far by either path; ids are 1..totalMinted.
  uint256 public totalMinted;

  /// @notice Once true, base URI and suffix can never change again.
  bool public metadataFrozen;

  string private _baseTokenURI;
  string private _uriSuffix;
  string private _contractURI;

  // --- Events ---

  event BaseURIUpdated(string baseURI, string uriSuffix);
  event ContractURIUpdated(string contractURI);
  event MetadataFrozen();
  event RoyaltyUpdated(address receiver, uint96 royaltyBps);
  event CreatorMinted(address indexed to, uint256 firstTokenId, uint256 quantity);
  event Revoked(address indexed holder, uint256 indexed tokenId);

  // --- Errors ---

  error OnlyDrops();
  error SupplyExceeded();
  error MetadataIsFrozen();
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
   * @param baseURI_ Metadata base — the placeholder URI until reveal.
   * @param uriSuffix_ Appended after the token id (e.g. ".json", or empty).
   * @param contractURI_ Collection-level metadata URI (OpenSea `contractURI` convention).
   * @param royaltyReceiver_ ERC2981 default receiver (address(0) with 0 bps to skip).
   * @param royaltyBps_ ERC2981 royalty, capped at MAX_ROYALTY_BPS.
   * @param flags_ Launch terms, fixed forever: bit 0 burnable, bit 1 transferable, bit 2 revocable.
   */
  constructor(
    address drops_,
    address creator_,
    uint256 maxSupply_,
    string memory name_,
    string memory symbol_,
    string memory baseURI_,
    string memory uriSuffix_,
    string memory contractURI_,
    address royaltyReceiver_,
    uint96 royaltyBps_,
    uint8 flags_
  ) ERC721(name_, symbol_) Ownable(creator_) {
    if (drops_ == address(0)) revert InvalidAddress();

    drops = drops_;
    maxSupply = maxSupply_;
    burnable = flags_ & 1 != 0;
    transferable = flags_ & 2 != 0;
    revocable = flags_ & 4 != 0;
    _baseTokenURI = baseURI_;
    _uriSuffix = uriSuffix_;
    _contractURI = contractURI_;

    if (royaltyBps_ > 0) {
      if (royaltyBps_ > MAX_ROYALTY_BPS) revert InvalidRoyalty();
      if (royaltyReceiver_ == address(0)) revert InvalidAddress();
      _setDefaultRoyalty(royaltyReceiver_, royaltyBps_);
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
   * @notice Mints straight to wallets: tickets to guests, certificates to graduates. Owner only,
   *         no fee, bounded by `maxSupply` like any mint.
   * @param _recipients Wallets to mint to, at most MAX_AIRDROP_RECIPIENTS.
   * @param _quantities Tokens per wallet, same length; at most MAX_AIRDROP_TOKENS in total.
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
   */
  function revoke(uint256 _tokenId) external onlyOwner {
    if (!revocable) revert NotRevocable();

    address holder = _requireOwned(_tokenId);
    totalBurned += 1;
    _burn(_tokenId);

    emit Revoked(holder, _tokenId);
  }

  /**
   * @notice Destroys `tokenId`, if this collection was launched burnable. Owner or approved.
   * @dev `totalMinted` never moves: it is the id high-water mark, and decrementing it would
   *      re-issue a destroyed token's number.
   */
  function burn(uint256 tokenId) public virtual override {
    if (!burnable) revert BurningDisabled();

    totalBurned += 1;
    super.burn(tokenId);
  }

  /// @notice Points the collection at new metadata — the reveal, typically. Owner only, until frozen.
  function setBaseURI(string calldata baseURI_, string calldata uriSuffix_) external onlyOwner {
    if (metadataFrozen) revert MetadataIsFrozen();

    _baseTokenURI = baseURI_;
    _uriSuffix = uriSuffix_;

    emit BaseURIUpdated(baseURI_, uriSuffix_);
  }

  /// @notice Locks the base URI and suffix forever. Irreversible.
  function freezeMetadata() external onlyOwner {
    metadataFrozen = true;

    emit MetadataFrozen();
  }

  /// @notice Updates the collection-level metadata URI. Never frozen.
  function setContractURI(string calldata contractURI_) external onlyOwner {
    _contractURI = contractURI_;

    emit ContractURIUpdated(contractURI_);
  }

  /// @notice Updates the ERC2981 default royalty. 0 bps clears it.
  function setRoyalty(address _receiver, uint96 _royaltyBps) external onlyOwner {
    if (_royaltyBps > MAX_ROYALTY_BPS) revert InvalidRoyalty();

    if (_royaltyBps == 0) {
      _deleteDefaultRoyalty();
    } else {
      if (_receiver == address(0)) revert InvalidAddress();
      _setDefaultRoyalty(_receiver, _royaltyBps);
    }

    emit RoyaltyUpdated(_receiver, _royaltyBps);
  }

  function tokenURI(uint256 _tokenId) public view override returns (string memory) {
    _requireOwned(_tokenId);

    return string.concat(_baseTokenURI, _tokenId.toString(), _uriSuffix);
  }

  /// @notice Collection-level metadata (OpenSea `contractURI` convention).
  function contractURI() external view returns (string memory) {
    return _contractURI;
  }

  /// @notice ERC-5192: true for every existing token of a non-transferable collection.
  function locked(uint256 _tokenId) external view returns (bool) {
    _requireOwned(_tokenId);
    return !transferable;
  }

  /// @notice Tokens currently in circulation.
  function totalSupply() external view returns (uint256) {
    return totalMinted - totalBurned;
  }

  function supportsInterface(bytes4 _interfaceId) public view override(ERC721, ERC2981) returns (bool) {
    return _interfaceId == type(IERC5192).interfaceId || super.supportsInterface(_interfaceId);
  }

  /// @dev The one mint path both entry points share: ids from this contract's own counter.
  function _mintRun(address _to, uint256 _quantity) private {
    if (maxSupply != 0 && totalMinted + _quantity > maxSupply) revert SupplyExceeded();

    uint256 first = totalMinted + 1;
    totalMinted += _quantity;

    for (uint256 i = 0; i < _quantity; i++) {
      _mint(_to, first + i);
      if (!transferable) emit Locked(first + i);
    }
  }

  /// @dev Blocks wallet-to-wallet moves on a non-transferable collection; mints and burns pass.
  function _update(address _to, uint256 _tokenId, address _auth) internal override returns (address) {
    address from = _ownerOf(_tokenId);
    if (!transferable && from != address(0) && _to != address(0)) revert NonTransferable();
    return super._update(_to, _tokenId, _auth);
  }
}
