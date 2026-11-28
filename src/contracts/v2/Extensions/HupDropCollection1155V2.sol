// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Burnable.sol";
import "@openzeppelin/contracts/token/common/ERC2981.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title Hup Drop Collection V2 (ERC1155)
 * @author Hup Labs
 * @notice An edition collection launched through Hup Drops, for tokenized things as well as
 *         art: tickets, passes, loyalty points, time slots. Everything HupDropCollection1155
 *         does, plus three terms fixed at launch: whether editions can move between wallets,
 *         whether the creator can take them back, and (as before) whether holders can burn
 *         them. The creator can also mint straight to wallets — an airdrop — with no public phase.
 * @dev One token id, 0, as before. Creator mints and revocations take no fee and touch no
 *      funds. Non-transferable editions still mint and burn: only wallet-to-wallet moves revert.
 *      ERC1155's `_mint` calls `onERC1155Received` on contract recipients, airdrops included;
 *      that is the standard's own constraint.
 * @custom:version 2.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 💧
 */
contract HupDropCollection1155V2 is ERC1155Burnable, ERC2981, Ownable {
  // --- Storage ---

  uint96 public constant MAX_ROYALTY_BPS = 1_000;

  /// @notice The one token id this collection ever mints.
  uint256 public constant TOKEN_ID = 0;

  /// @notice Most recipients one `creatorMint` call may name, so a batch fits in a block.
  uint256 public constant MAX_AIRDROP_RECIPIENTS = 200;

  /// @notice The HupDrops engine, the only minter besides the creator's own airdrops.
  address public immutable drops;

  /// @notice Total mintable editions, fixed forever. 0 = open edition.
  uint256 public immutable maxSupply;

  /// @notice Whether holders can destroy their own editions. A term of the sale, fixed at launch.
  bool public immutable burnable;

  /// @notice Whether editions can move between wallets. False makes them soulbound: points,
  ///         memberships, certificates. Fixed at launch.
  bool public immutable transferable;

  /// @notice Whether the creator can take editions back (burn them from a holder): points
  ///         spent at the counter, an expired pass. Fixed at launch.
  bool public immutable revocable;

  /// @notice Editions destroyed so far, by holders or by revocation.
  uint256 public totalBurned;

  /// @notice Editions minted so far, by either path.
  uint256 public totalMinted;

  /// @notice Once true, the token URI can never change again.
  bool public metadataFrozen;

  /// @notice Collection name (ERC1155 has none natively; marketplaces read this).
  string public name;

  /// @notice Collection symbol.
  string public symbol;

  string private _tokenURI;
  string private _contractURI;

  // --- Events ---

  event TokenURIUpdated(string tokenURI);
  event ContractURIUpdated(string contractURI);
  event MetadataFrozen();
  event RoyaltyUpdated(address receiver, uint96 royaltyBps);
  event CreatorMinted(address indexed to, uint256 quantity);
  event Revoked(address indexed holder, uint256 amount);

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
   * @param maxSupply_ Total mintable editions (0 = open edition).
   * @param name_ Collection name.
   * @param symbol_ Collection symbol.
   * @param tokenURI_ Metadata URI of the edition.
   * @param contractURI_ Collection-level metadata URI.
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
    string memory tokenURI_,
    string memory contractURI_,
    address royaltyReceiver_,
    uint96 royaltyBps_,
    uint8 flags_
  ) ERC1155("") Ownable(creator_) {
    if (drops_ == address(0)) revert InvalidAddress();

    drops = drops_;
    maxSupply = maxSupply_;
    burnable = flags_ & 1 != 0;
    transferable = flags_ & 2 != 0;
    revocable = flags_ & 4 != 0;
    name = name_;
    symbol = symbol_;
    _tokenURI = tokenURI_;
    _contractURI = contractURI_;

    if (royaltyBps_ > 0) {
      if (royaltyBps_ > MAX_ROYALTY_BPS) revert InvalidRoyalty();
      if (royaltyReceiver_ == address(0)) revert InvalidAddress();
      _setDefaultRoyalty(royaltyReceiver_, royaltyBps_);
    }
  }

  /// @notice Mints `_quantity` editions to `_to` for a public phase. Engine only.
  function engineMint(address _to, uint256, uint256 _quantity) external onlyDrops {
    _mintEditions(_to, _quantity);
  }

  /**
   * @notice Mints straight to wallets: points after a purchase, passes to members. Owner only,
   *         no fee, bounded by `maxSupply` like any mint.
   * @param _recipients Wallets to mint to, at most MAX_AIRDROP_RECIPIENTS.
   * @param _quantities Editions per wallet, same length.
   */
  function creatorMint(address[] calldata _recipients, uint256[] calldata _quantities) external onlyOwner {
    uint256 count = _recipients.length;
    if (count == 0 || count > MAX_AIRDROP_RECIPIENTS || count != _quantities.length) revert InvalidBatch();

    for (uint256 i = 0; i < count; i++) {
      if (_recipients[i] == address(0) || _quantities[i] == 0) revert InvalidBatch();
      _mintEditions(_recipients[i], _quantities[i]);
      emit CreatorMinted(_recipients[i], _quantities[i]);
    }
  }

  /**
   * @notice Takes `_amount` editions back from `_holder`, burning them. Owner only, and only on
   *         a collection launched revocable.
   */
  function revoke(address _holder, uint256 _amount) external onlyOwner {
    if (!revocable) revert NotRevocable();
    if (_amount == 0) revert InvalidBatch();

    totalBurned += _amount;
    _burn(_holder, TOKEN_ID, _amount);

    emit Revoked(_holder, _amount);
  }

  /// @notice Destroys `value` of `account`'s editions, if launched burnable. Holder or operator.
  function burn(address account, uint256 id, uint256 value) public virtual override {
    if (!burnable) revert BurningDisabled();

    totalBurned += value;
    super.burn(account, id, value);
  }

  function burnBatch(address account, uint256[] memory ids, uint256[] memory values) public virtual override {
    if (!burnable) revert BurningDisabled();

    for (uint256 i = 0; i < values.length; i++) {
      totalBurned += values[i];
    }

    super.burnBatch(account, ids, values);
  }

  /// @notice Points the edition at new metadata. Owner only, until frozen.
  function setTokenURI(string calldata tokenURI_) external onlyOwner {
    if (metadataFrozen) revert MetadataIsFrozen();

    _tokenURI = tokenURI_;

    emit TokenURIUpdated(tokenURI_);
  }

  /// @notice Locks the token URI forever. Irreversible.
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

  /// @dev One edition, one URI — every id resolves to the same metadata.
  function uri(uint256) public view override returns (string memory) {
    return _tokenURI;
  }

  /// @notice Collection-level metadata (OpenSea `contractURI` convention).
  function contractURI() external view returns (string memory) {
    return _contractURI;
  }

  /// @notice Editions currently in circulation.
  function totalSupply() external view returns (uint256) {
    return totalMinted - totalBurned;
  }

  function supportsInterface(bytes4 _interfaceId) public view override(ERC1155, ERC2981) returns (bool) {
    return super.supportsInterface(_interfaceId);
  }

  function _mintEditions(address _to, uint256 _quantity) private {
    if (maxSupply != 0 && totalMinted + _quantity > maxSupply) revert SupplyExceeded();

    totalMinted += _quantity;
    _mint(_to, TOKEN_ID, _quantity, "");
  }

  /// @dev Blocks wallet-to-wallet moves on a non-transferable collection; mints and burns pass.
  function _update(address _from, address _to, uint256[] memory _ids, uint256[] memory _values) internal override {
    if (!transferable && _from != address(0) && _to != address(0)) revert NonTransferable();
    super._update(_from, _to, _ids, _values);
  }
}
