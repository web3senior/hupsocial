// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { LSP8IdentifiableDigitalAsset } from "@lukso/lsp8-contracts/contracts/LSP8IdentifiableDigitalAsset.sol";
import { _LSP8_TOKENID_FORMAT_NUMBER, _LSP8_TOKEN_METADATA_BASE_URI } from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import { _LSP4_METADATA_KEY, _LSP4_TOKEN_TYPE_COLLECTION } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/security/ReentrancyGuard.sol";

/**
 * @title Hup Radio Frequencies
 * @author Hup Labs
 * @notice The Hup Radio dial on LUKSO: one LSP8 token per FM frequency from 88.0 to 108.0, 201 in
 *         all. Whoever holds a frequency's token runs its station on Hup, and can sell or give it
 *         away like any NFT. A frequency is held a year at a time: anyone can renew it, and once a
 *         year and its grace period run out unrenewed, anyone can claim it by paying the mint
 *         price, which moves the token to them.
 * @dev Token ids are the frequency in tenths of a megahertz as a NUMBER (999 is 99.9 FM). Prices
 *      are in LYX and set by the owner; payments stay in the contract until the owner withdraws.
 *      Every account is taken as `msg.sender`, so a Universal Profile calling through ERC725X
 *      `execute()` mints, renews and receives exactly as a wallet does. Tokens are minted and
 *      claimed with `force = true`, so an EOA without LSP1 can hold one. A token whose year and
 *      grace have both ended cannot be transferred, only claimed, so nobody buys a lapsed
 *      frequency on a marketplace by mistake.
 * @custom:version 1.0.0
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 📻
 */
contract HupRadioFrequencies is LSP8IdentifiableDigitalAsset, ReentrancyGuard {
  // --- Storage ---

  /// @notice The lowest frequency on the dial, in tenths of a megahertz (88.0 FM).
  uint256 public constant FREQ_MIN = 880;

  /// @notice The highest frequency on the dial, in tenths of a megahertz (108.0 FM).
  uint256 public constant FREQ_MAX = 1080;

  /// @notice How long one payment holds a frequency.
  uint256 public constant TERM = 365 days;

  /// @notice After a year ends, how long only a renewal (not a claim) is possible.
  uint256 public constant GRACE = 7 days;

  /// @notice LYX to mint a free frequency, or to claim a lapsed one, for its first year.
  uint256 public mintPrice;

  /// @notice LYX for one more year of a held frequency.
  uint256 public renewPrice;

  /// @notice When each frequency's paid year ends, in unix seconds. 0 for never minted.
  mapping(bytes32 => uint256) public expiresAt;

  /// @dev Set only while `mint` moves a lapsed token to its claimant, the one transfer allowed then.
  bool private _claiming;

  // --- Events ---

  event FrequencyMinted(uint256 indexed freq, address indexed holder, uint256 expiresAt, uint256 paid);
  event FrequencyClaimed(uint256 indexed freq, address indexed previousHolder, address indexed holder, uint256 expiresAt, uint256 paid);
  event FrequencyRenewed(uint256 indexed freq, address indexed payer, uint256 expiresAt, uint256 paid);
  event PricesUpdated(uint256 mintPrice, uint256 renewPrice);
  event Withdrawn(address indexed to, uint256 amount);

  // --- Errors ---

  error InvalidFrequency(uint256 freq);
  error InsufficientPayment(uint256 required, uint256 paid);
  error FrequencyHeld(uint256 freq, uint256 expiresAt);
  error FrequencyLapsed(uint256 freq);
  error FrequencyNotMinted(uint256 freq);
  error RefundFailed();
  error WithdrawFailed();
  error InvalidAddress();

  // --- Modifiers ---

  modifier onDial(uint256 freq) {
    if (freq < FREQ_MIN || freq > FREQ_MAX) revert InvalidFrequency(freq);
    _;
  }

  // --- Logic ---

  /**
   * @param owner_ Sets prices, metadata and withdraws payments.
   * @param mintPrice_ LYX for a first year, in wei.
   * @param renewPrice_ LYX for each further year, in wei.
   * @param lsp4MetadataValue_ Pre-encoded VerifiableURI for the collection's `LSP4Metadata`. Empty to set later.
   * @param baseURIValue_ Pre-encoded `LSP8TokenMetadataBaseURI`, the prefix each token id is appended to. Empty to set later.
   */
  constructor(
    address owner_,
    uint256 mintPrice_,
    uint256 renewPrice_,
    bytes memory lsp4MetadataValue_,
    bytes memory baseURIValue_
  ) LSP8IdentifiableDigitalAsset("Hup Radio Frequencies", "HUPFM", owner_, _LSP4_TOKEN_TYPE_COLLECTION, _LSP8_TOKENID_FORMAT_NUMBER) {
    if (owner_ == address(0)) revert InvalidAddress();
    mintPrice = mintPrice_;
    renewPrice = renewPrice_;
    if (lsp4MetadataValue_.length > 0) _setData(_LSP4_METADATA_KEY, lsp4MetadataValue_);
    if (baseURIValue_.length > 0) _setData(_LSP8_TOKEN_METADATA_BASE_URI, baseURIValue_);
    emit PricesUpdated(mintPrice_, renewPrice_);
  }

  /// @notice A frequency's token id: the frequency in tenths of a megahertz, as a NUMBER.
  function tokenIdOf(uint256 freq) public pure returns (bytes32) {
    return bytes32(freq);
  }

  /**
   * @notice Where a frequency's year stands.
   * @return 0 free (never minted, or lapsed past its grace), 1 held and paid up, 2 in grace.
   */
  function statusOf(uint256 freq) public view onDial(freq) returns (uint8) {
    uint256 expiry = expiresAt[tokenIdOf(freq)];
    if (expiry == 0 || block.timestamp > expiry + GRACE) return 0;
    if (block.timestamp <= expiry) return 1;
    return 2;
  }

  /**
   * @notice Mints a free frequency to the caller for a year, or claims one whose year and grace
   *         have both run out, moving its token from the lapsed holder. Pays `mintPrice`; any
   *         excess is refunded.
   */
  function mint(uint256 freq) external payable nonReentrant onDial(freq) {
    _takePayment(mintPrice);
    bytes32 tokenId = tokenIdOf(freq);
    uint256 expiry = expiresAt[tokenId];
    if (expiry != 0 && block.timestamp <= expiry + GRACE) revert FrequencyHeld(freq, expiry);

    uint256 nextExpiry = block.timestamp + TERM;
    expiresAt[tokenId] = nextExpiry;

    if (expiry == 0) {
      _mint(msg.sender, tokenId, true, "");
      emit FrequencyMinted(freq, msg.sender, nextExpiry, mintPrice);
    } else {
      address previous = tokenOwnerOf(tokenId);
      _claiming = true;
      _transfer(previous, msg.sender, tokenId, true, "");
      _claiming = false;
      emit FrequencyClaimed(freq, previous, msg.sender, nextExpiry, mintPrice);
    }

    _refundExcess(mintPrice);
  }

  /**
   * @notice Adds a year to a held frequency, on top of whatever is left. Anyone may pay, so a
   *         listener can keep a favourite station alive; the token does not move. Only possible
   *         while held or in grace; a lapsed frequency is claimed through `mint` instead.
   */
  function renew(uint256 freq) external payable nonReentrant onDial(freq) {
    _takePayment(renewPrice);
    bytes32 tokenId = tokenIdOf(freq);
    uint256 expiry = expiresAt[tokenId];
    if (expiry == 0) revert FrequencyNotMinted(freq);
    if (block.timestamp > expiry + GRACE) revert FrequencyLapsed(freq);

    uint256 nextExpiry = (expiry > block.timestamp ? expiry : block.timestamp) + TERM;
    expiresAt[tokenId] = nextExpiry;
    emit FrequencyRenewed(freq, msg.sender, nextExpiry, renewPrice);

    _refundExcess(renewPrice);
  }

  /// @notice Sets the LYX prices for a first year and for each renewal. Owner only.
  function setPrices(uint256 mintPrice_, uint256 renewPrice_) external onlyOwner {
    mintPrice = mintPrice_;
    renewPrice = renewPrice_;
    emit PricesUpdated(mintPrice_, renewPrice_);
  }

  /// @notice Sends collected LYX to `to`. Owner only. `.call`, so a Universal Profile can receive it.
  function withdraw(address payable to, uint256 amount) external onlyOwner nonReentrant {
    if (to == address(0)) revert InvalidAddress();
    (bool sent, ) = to.call{ value: amount }("");
    if (!sent) revert WithdrawFailed();
    emit Withdrawn(to, amount);
  }

  /// @dev Reverts unless the call carries at least `price`.
  function _takePayment(uint256 price) private view {
    if (msg.value < price) revert InsufficientPayment(price, msg.value);
  }

  /// @dev Returns anything paid above `price`, last, after every state change.
  function _refundExcess(uint256 price) private {
    uint256 excess = msg.value - price;
    if (excess == 0) return;
    (bool sent, ) = payable(msg.sender).call{ value: excess }("");
    if (!sent) revert RefundFailed();
  }

  /// @dev A lapsed frequency moves only by being claimed, so a marketplace can't sell a dead one.
  function _beforeTokenTransfer(address from, address to, bytes32 tokenId, bool force, bytes memory data) internal virtual override {
    if (from != address(0) && !_claiming) {
      uint256 expiry = expiresAt[tokenId];
      if (block.timestamp > expiry + GRACE) revert FrequencyLapsed(uint256(tokenId));
    }
    super._beforeTokenTransfer(from, to, tokenId, force, data);
  }
}
