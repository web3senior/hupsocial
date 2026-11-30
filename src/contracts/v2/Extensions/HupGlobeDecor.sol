// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { LSP8IdentifiableDigitalAsset } from "@lukso/lsp8-contracts/contracts/LSP8IdentifiableDigitalAsset.sol";
import { _LSP8_TOKENID_FORMAT_NUMBER, _LSP8_TOKEN_METADATA_BASE_URI } from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import { _LSP4_METADATA_KEY, _LSP4_TOKEN_TYPE_COLLECTION } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/security/ReentrancyGuard.sol";

/**
 * @title Hup Globe Decor
 * @author Hup Labs
 * @notice Things to put in a Hup globe (props, pets, floating pieces, seasonal sets), sold for LYX
 *         as tradable LSP8 tokens. The owner defines item types, each with a price, a supply cap
 *         (every item is a limited edition) and an optional sale window; each purchase mints one
 *         numbered token of that type, to the buyer or to a friend as a gift.
 * @dev Token ids are sequential NUMBERs starting at 1; `itemTypeOf` maps each to its type, and the
 *      metadata base URI serves a token's look from its type. Where a piece sits in a globe is
 *      offchain: the globe scene draws whatever decor its owner holds. Payments stay in the
 *      contract until the owner withdraws. Resales pay an ERC2981 royalty to `royaltyReceiver`
 *      on marketplaces that honour it.
 *
 *      Tokens of an inscribable type (Sand Writing) carry a short text their holder writes, which
 *      the globe scene traces into the sand. A transfer wipes it, so nobody receives someone
 *      else's words; the owner can also wipe one, since every globe page shows it publicly. Every account is `msg.sender`, so a Universal Profile
 *      calling through ERC725X `execute()` buys exactly as a wallet does; tokens are minted with
 *      `force = true` so an EOA without LSP1 can receive one.
 * @custom:version 1.3.0
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🦩
 */
contract HupGlobeDecor is LSP8IdentifiableDigitalAsset, ReentrancyGuard {
  // --- Storage ---

  /// @notice Most tokens one `buy` may mint, so a single call stays well inside the block gas limit.
  uint256 public constant MAX_PER_BUY = 20;

  /// @notice The highest royalty the owner may set on resales: 10%.
  uint96 public constant MAX_ROYALTY_BPS = 1_000;

  bytes4 private constant _INTERFACEID_ERC2981 = 0x2a55205a;

  /// @notice Longest text an inscribable token may carry, in bytes.
  uint256 public constant MAX_INSCRIPTION_BYTES = 24;

  struct ItemType {
    uint128 price; // LYX per token, in wei
    uint32 maxSupply; // always set: every item is a limited edition
    uint32 minted;
    uint32 saleStartsAt; // unix seconds; 0 for at once
    uint32 saleEndsAt; // unix seconds; 0 for never
    bool active;
  }

  /// @notice Item types by id, starting at 1.
  mapping(uint256 => ItemType) public itemTypes;

  /// @notice The item type each token is.
  mapping(bytes32 => uint256) public itemTypeOf;

  /// @notice Item types defined so far.
  uint256 public itemTypeCount;

  /// @notice Tokens minted so far; also the last token id.
  uint256 public totalMinted;

  /// @notice ERC2981 royalty receiver (address(0) = no royalty).
  address public royaltyReceiver;

  /// @notice ERC2981 royalty share in basis points.
  uint96 public royaltyBps;

  /// @notice Item types whose tokens take an inscription.
  mapping(uint256 => bool) public inscribable;

  /// @notice Each token's inscription; empty when none.
  mapping(bytes32 => string) public inscriptionOf;

  // --- Events ---

  event ItemTypeCreated(uint256 indexed typeId, uint256 price, uint256 maxSupply, uint256 saleStartsAt, uint256 saleEndsAt);
  event ItemTypeUpdated(uint256 indexed typeId, uint256 price, uint256 maxSupply, uint256 saleStartsAt, uint256 saleEndsAt, bool active);
  event DecorBought(uint256 indexed typeId, address indexed buyer, address indexed to, uint256 firstTokenId, uint256 amount, uint256 paid);
  event Withdrawn(address indexed to, uint256 amount);
  event RoyaltyUpdated(address receiver, uint96 royaltyBps);
  event InscribableUpdated(uint256 indexed typeId, bool inscribable);
  event Inscribed(bytes32 indexed tokenId, address indexed by, string text);

  // --- Errors ---

  error UnknownItemType(uint256 typeId);
  error NotOnSale(uint256 typeId);
  error SoldOut(uint256 typeId, uint256 remaining);
  error InvalidAmount();
  error InvalidSupply();
  error InvalidWindow();
  error InsufficientPayment(uint256 required, uint256 paid);
  error RefundFailed();
  error WithdrawFailed();
  error InvalidAddress();
  error InvalidRoyalty();
  error NotInscribable(uint256 typeId);
  error NotTokenOwner();
  error InscriptionTooLong();

  // --- Modifiers ---

  modifier knownType(uint256 typeId) {
    if (typeId == 0 || typeId > itemTypeCount) revert UnknownItemType(typeId);
    _;
  }

  // --- Logic ---

  /**
   * @param owner_ Defines item types, sets metadata and withdraws payments.
   * @param lsp4MetadataValue_ Pre-encoded VerifiableURI for the collection's `LSP4Metadata`. Empty to set later.
   * @param baseURIValue_ Pre-encoded `LSP8TokenMetadataBaseURI`, the prefix each token id is appended to. Empty to set later.
   * @param royaltyReceiver_ ERC2981 receiver (address(0) with 0 bps to skip).
   * @param royaltyBps_ ERC2981 royalty, capped at MAX_ROYALTY_BPS.
   */
  constructor(
    address owner_,
    bytes memory lsp4MetadataValue_,
    bytes memory baseURIValue_,
    address royaltyReceiver_,
    uint96 royaltyBps_
  ) LSP8IdentifiableDigitalAsset("Hup Globe Decor", "DECOR", owner_, _LSP4_TOKEN_TYPE_COLLECTION, _LSP8_TOKENID_FORMAT_NUMBER) {
    if (owner_ == address(0)) revert InvalidAddress();
    _setRoyalty(royaltyReceiver_, royaltyBps_);
    if (lsp4MetadataValue_.length > 0) _setData(_LSP4_METADATA_KEY, lsp4MetadataValue_);
    if (baseURIValue_.length > 0) _setData(_LSP8_TOKEN_METADATA_BASE_URI, baseURIValue_);
  }

  /// @notice One item type for `createItemTypes`.
  struct ItemTypeInput {
    uint128 price;
    uint32 maxSupply;
    uint32 saleStartsAt;
    uint32 saleEndsAt;
    bool inscribable;
  }

  /// @notice Whether an item type can be bought right now (active, inside its window, not sold out).
  function onSale(uint256 typeId) public view knownType(typeId) returns (bool) {
    ItemType storage item = itemTypes[typeId];
    if (!item.active) return false;
    if (item.saleStartsAt != 0 && block.timestamp < item.saleStartsAt) return false;
    if (item.saleEndsAt != 0 && block.timestamp > item.saleEndsAt) return false;
    if (item.minted >= item.maxSupply) return false;
    return true;
  }

  /**
   * @notice Buys `amount` tokens of an item type for `to`, which may be the caller or a friend.
   *         Pays `price * amount`; any excess is refunded.
   */
  function buy(uint256 typeId, address to, uint256 amount) external payable nonReentrant {
    if (to == address(0)) revert InvalidAddress();
    if (amount == 0 || amount > MAX_PER_BUY) revert InvalidAmount();
    uint256 cost = _sell(typeId, to, amount);
    if (msg.value < cost) revert InsufficientPayment(cost, msg.value);
    _refundExcess(cost);
  }

  /**
   * @notice Buys one token of each listed item type for `to`, in one payment: a whole basket
   *         from the shop in a single transaction. Pays the sum of their prices; any excess is
   *         refunded. A type may appear more than once.
   */
  function buyBatch(uint256[] calldata typeIds, address to) external payable nonReentrant {
    if (to == address(0)) revert InvalidAddress();
    if (typeIds.length == 0 || typeIds.length > MAX_PER_BUY) revert InvalidAmount();
    uint256 cost;
    for (uint256 i = 0; i < typeIds.length; i++) cost += _sell(typeIds[i], to, 1);
    if (msg.value < cost) revert InsufficientPayment(cost, msg.value);
    _refundExcess(cost);
  }

  /// @notice Defines a new item type, with a supply cap above zero. Owner only.
  function createItemType(uint128 price, uint32 maxSupply, uint32 saleStartsAt, uint32 saleEndsAt) external onlyOwner returns (uint256 typeId) {
    typeId = _createItemType(price, maxSupply, saleStartsAt, saleEndsAt);
  }

  /**
   * @notice Defines several item types in one transaction, in order, so a whole catalog lands with
   *         the ids the app expects. Returns the first new id. Owner only.
   */
  function createItemTypes(ItemTypeInput[] calldata items) external onlyOwner returns (uint256 firstTypeId) {
    if (items.length == 0) revert InvalidAmount();
    firstTypeId = itemTypeCount + 1;
    for (uint256 i = 0; i < items.length; i++) {
      ItemTypeInput calldata input = items[i];
      uint256 typeId = _createItemType(input.price, input.maxSupply, input.saleStartsAt, input.saleEndsAt);
      if (input.inscribable) {
        inscribable[typeId] = true;
        emit InscribableUpdated(typeId, true);
      }
    }
  }

  /**
   * @notice Changes an item type's sale terms. Owner only. Supply may only be lowered (never
   *         below what is already minted, never to zero), so a limited edition stays limited.
   */
  function updateItemType(
    uint256 typeId,
    uint128 price,
    uint32 maxSupply,
    uint32 saleStartsAt,
    uint32 saleEndsAt,
    bool active
  ) external onlyOwner knownType(typeId) {
    _checkWindow(saleStartsAt, saleEndsAt);
    ItemType storage item = itemTypes[typeId];
    if (maxSupply == 0 || maxSupply < item.minted || maxSupply > item.maxSupply) revert InvalidSupply();
    item.price = price;
    item.maxSupply = maxSupply;
    item.saleStartsAt = saleStartsAt;
    item.saleEndsAt = saleEndsAt;
    item.active = active;
    emit ItemTypeUpdated(typeId, price, maxSupply, saleStartsAt, saleEndsAt, active);
  }

  /// @notice Sends collected LYX to `to`. Owner only. `.call`, so a Universal Profile can receive it.
  function withdraw(address payable to, uint256 amount) external onlyOwner nonReentrant {
    if (to == address(0)) revert InvalidAddress();
    (bool sent, ) = to.call{ value: amount }("");
    if (!sent) revert WithdrawFailed();
    emit Withdrawn(to, amount);
  }

  /**
   * @notice Writes the text a token carries, replacing any before it. Only the token's holder,
   *         and only on an inscribable type. An empty text clears it.
   */
  function inscribe(bytes32 tokenId, string calldata text) external {
    if (tokenOwnerOf(tokenId) != msg.sender) revert NotTokenOwner();
    uint256 typeId = itemTypeOf[tokenId];
    if (!inscribable[typeId]) revert NotInscribable(typeId);
    if (bytes(text).length > MAX_INSCRIPTION_BYTES) revert InscriptionTooLong();
    inscriptionOf[tokenId] = text;
    emit Inscribed(tokenId, msg.sender, text);
  }

  /// @notice Wipes a token's inscription, for text that breaks the rules. Owner only.
  function clearInscription(bytes32 tokenId) external onlyOwner {
    delete inscriptionOf[tokenId];
    emit Inscribed(tokenId, msg.sender, "");
  }

  /// @notice Marks an item type's tokens as taking inscriptions, or not. Owner only.
  function setInscribable(uint256 typeId, bool value) external onlyOwner knownType(typeId) {
    inscribable[typeId] = value;
    emit InscribableUpdated(typeId, value);
  }

  /// @notice Updates the ERC2981 royalty. 0 bps clears it. Owner only.
  function setRoyalty(address receiver, uint96 bps) external onlyOwner {
    _setRoyalty(receiver, bps);
  }

  /// @notice ERC2981 royalty info, the same for every token.
  function royaltyInfo(uint256, uint256 salePrice) external view returns (address receiver, uint256 royaltyAmount) {
    receiver = royaltyReceiver;
    royaltyAmount = receiver == address(0) ? 0 : (salePrice * royaltyBps) / 10_000;
  }

  function supportsInterface(bytes4 interfaceId) public view virtual override returns (bool) {
    return interfaceId == _INTERFACEID_ERC2981 || super.supportsInterface(interfaceId);
  }

  /// @dev A token changing hands loses its inscription, so nobody receives someone else's words.
  function _beforeTokenTransfer(address from, address to, bytes32 tokenId, bool force, bytes memory data) internal virtual override {
    if (from != address(0) && bytes(inscriptionOf[tokenId]).length > 0) {
      delete inscriptionOf[tokenId];
      emit Inscribed(tokenId, from, "");
    }
    super._beforeTokenTransfer(from, to, tokenId, force, data);
  }

  /// @dev 0 bps clears the royalty; anything else needs a receiver and stays under the cap.
  function _setRoyalty(address receiver, uint96 bps) private {
    if (bps > MAX_ROYALTY_BPS) revert InvalidRoyalty();
    if (bps > 0 && receiver == address(0)) revert InvalidAddress();
    royaltyReceiver = bps == 0 ? address(0) : receiver;
    royaltyBps = bps;
    emit RoyaltyUpdated(royaltyReceiver, bps);
  }

  /// @dev Mints `amount` tokens of a type to `to` and returns their price. The caller checks payment.
  function _sell(uint256 typeId, address to, uint256 amount) private knownType(typeId) returns (uint256 cost) {
    if (!onSale(typeId)) revert NotOnSale(typeId);
    ItemType storage item = itemTypes[typeId];
    if (item.minted + amount > item.maxSupply) revert SoldOut(typeId, item.maxSupply - item.minted);
    cost = uint256(item.price) * amount;

    item.minted += uint32(amount);
    uint256 first = totalMinted + 1;
    totalMinted += amount;
    for (uint256 i = 0; i < amount; i++) {
      bytes32 tokenId = bytes32(first + i);
      itemTypeOf[tokenId] = typeId;
      _mint(to, tokenId, true, "");
    }
    emit DecorBought(typeId, msg.sender, to, first, amount, cost);
  }

  /// @dev Stores one item type; every type needs a cap and a sane window.
  function _createItemType(uint128 price, uint32 maxSupply, uint32 saleStartsAt, uint32 saleEndsAt) private returns (uint256 typeId) {
    if (maxSupply == 0) revert InvalidSupply();
    _checkWindow(saleStartsAt, saleEndsAt);
    typeId = ++itemTypeCount;
    itemTypes[typeId] = ItemType({ price: price, maxSupply: maxSupply, minted: 0, saleStartsAt: saleStartsAt, saleEndsAt: saleEndsAt, active: true });
    emit ItemTypeCreated(typeId, price, maxSupply, saleStartsAt, saleEndsAt);
  }

  /// @dev A window's end, when set, must come after its start.
  function _checkWindow(uint32 saleStartsAt, uint32 saleEndsAt) private pure {
    if (saleEndsAt != 0 && saleEndsAt <= saleStartsAt) revert InvalidWindow();
  }

  /// @dev Returns anything paid above `price`, last, after every state change.
  function _refundExcess(uint256 price) private {
    uint256 excess = msg.value - price;
    if (excess == 0) return;
    (bool sent, ) = payable(msg.sender).call{ value: excess }("");
    if (!sent) revert RefundFailed();
  }
}
