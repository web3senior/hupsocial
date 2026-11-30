// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { LSP8IdentifiableDigitalAsset } from "@lukso/lsp8-contracts/contracts/LSP8IdentifiableDigitalAsset.sol";
import { _LSP8_TOKENID_FORMAT_NUMBER, _LSP8_TOKEN_METADATA_BASE_URI } from "@lukso/lsp8-contracts/contracts/LSP8Constants.sol";
import { _LSP4_METADATA_KEY, _LSP4_TOKEN_TYPE_COLLECTION } from "@lukso/lsp4-contracts/contracts/LSP4Constants.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/security/ReentrancyGuard.sol";

/**
 * @title Hup Globes
 * @author Hup Labs
 * @notice A collection of 4,000 glass globes on LUKSO, as tradable LSP8 tokens. Minting pays a LYX
 *         fee and commits each new globe to a future block; once that block exists anyone (the
 *         owner, a visitor or Hup's backend) reveals it, fixing its seed from its token id and that
 *         block's hash. The little world inside (biome, props, rarity) is rolled offchain from the
 *         seed by lib/globeSeed, under the generator version stored with it. A revealed globe's
 *         seed never changes, so its look and rarity travel with it when it is sold or given away.
 *         Resales pay an ERC2981 royalty to `royaltyReceiver` on marketplaces that honour it.
 * @dev Why commit-reveal: the outcome depends on a block hash nobody knows at commit time, so no
 *      minter can pick a Legendary. A commit nobody reveals within 256 blocks loses its block hash;
 *      its owner can then commit again for another fee (anyone revealing in time avoids this).
 *
 *      Token ids are sequential NUMBERs from 1 to MAX_SUPPLY. Every account is `msg.sender`, so a
 *      Universal Profile calling through ERC725X `execute()` mints exactly as a wallet does; tokens
 *      are minted with `force = true` so an EOA without LSP1 can hold one, and refunds and
 *      withdrawals go out with `.call` so a UP's receive logic has gas.
 * @custom:version 2.0.0
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔮
 */
contract HupGlobes is LSP8IdentifiableDigitalAsset, ReentrancyGuard {
  // --- Storage ---

  /// @notice The most globes there will ever be.
  uint256 public constant MAX_SUPPLY = 4_000;

  /// @notice Most globes one `mint` may make, so a single call stays well inside the block gas limit.
  uint256 public constant MAX_PER_MINT = 10;

  /// @notice How many blocks after the commit block its hash stays readable (EVM limit).
  uint256 public constant REVEAL_WINDOW = 256;

  /// @notice The highest royalty the owner may set on resales: 10%.
  uint96 public constant MAX_ROYALTY_BPS = 1_000;

  bytes4 private constant _INTERFACEID_ERC2981 = 0x2a55205a;

  struct Globe {
    uint64 commitBlock; // block the mint (or re-commit) landed in; the seed uses the next one
    uint32 generator; // lib/globeSeed GENERATOR_VERSION the globe is rolled under
    bytes32 seed; // 0 until revealed
  }

  /// @notice LYX per globe minted, or per re-commit of one whose reveal window passed.
  uint256 public mintPrice;

  /// @notice Generator version new globes are minted under. Existing globes keep theirs.
  uint32 public generatorVersion;

  /// @notice Each globe by token id.
  mapping(bytes32 => Globe) public globes;

  /// @notice Globes minted so far; also the last token id.
  uint256 public totalMinted;

  /// @notice ERC2981 royalty receiver (address(0) = no royalty).
  address public royaltyReceiver;

  /// @notice ERC2981 royalty share in basis points.
  uint96 public royaltyBps;

  // --- Events ---

  event GlobeCommitted(bytes32 indexed tokenId, address indexed owner, uint256 commitBlock, uint32 generator, uint256 paid);
  event GlobeRevealed(bytes32 indexed tokenId, bytes32 seed, uint32 generator);
  event MintPriceUpdated(uint256 mintPrice);
  event GeneratorVersionUpdated(uint32 generatorVersion);
  event RoyaltyUpdated(address receiver, uint96 royaltyBps);
  event Withdrawn(address indexed to, uint256 amount);

  // --- Errors ---

  error InsufficientPayment(uint256 required, uint256 paid);
  error InvalidAmount();
  error SoldOut(uint256 remaining);
  error NotMinted(bytes32 tokenId);
  error AlreadyRevealed(bytes32 tokenId);
  error RevealTooEarly(bytes32 tokenId, uint256 revealableAt);
  error RevealExpired(bytes32 tokenId);
  error RevealStillOpen(bytes32 tokenId);
  error NotTokenOwner();
  error RefundFailed();
  error WithdrawFailed();
  error InvalidAddress();
  error InvalidGenerator();
  error InvalidRoyalty();

  // --- Logic ---

  /**
   * @param owner_ Sets the price, generator version, royalty and metadata, and withdraws fees.
   * @param mintPrice_ LYX per globe or re-commit, in wei.
   * @param generatorVersion_ lib/globeSeed GENERATOR_VERSION for new globes (1 to start).
   * @param royaltyReceiver_ ERC2981 receiver (address(0) with 0 bps to skip).
   * @param royaltyBps_ ERC2981 royalty, capped at MAX_ROYALTY_BPS.
   * @param lsp4MetadataValue_ Pre-encoded VerifiableURI for the collection's `LSP4Metadata`. Empty to set later.
   * @param baseURIValue_ Pre-encoded `LSP8TokenMetadataBaseURI`, the prefix each token id is appended to. Empty to set later.
   */
  constructor(
    address owner_,
    uint256 mintPrice_,
    uint32 generatorVersion_,
    address royaltyReceiver_,
    uint96 royaltyBps_,
    bytes memory lsp4MetadataValue_,
    bytes memory baseURIValue_
  ) LSP8IdentifiableDigitalAsset("Hup Globes", "GLOBE", owner_, _LSP4_TOKEN_TYPE_COLLECTION, _LSP8_TOKENID_FORMAT_NUMBER) {
    if (owner_ == address(0)) revert InvalidAddress();
    if (generatorVersion_ == 0) revert InvalidGenerator();
    mintPrice = mintPrice_;
    generatorVersion = generatorVersion_;
    _setRoyalty(royaltyReceiver_, royaltyBps_);
    if (lsp4MetadataValue_.length > 0) _setData(_LSP4_METADATA_KEY, lsp4MetadataValue_);
    if (baseURIValue_.length > 0) _setData(_LSP8_TOKEN_METADATA_BASE_URI, baseURIValue_);
    emit MintPriceUpdated(mintPrice_);
    emit GeneratorVersionUpdated(generatorVersion_);
  }

  /**
   * @notice Where a globe stands.
   * @return 0 none, 1 committed (waiting for its block), 2 revealable now, 3 expired (its owner may
   *         re-commit), 4 revealed.
   */
  function statusOf(bytes32 tokenId) public view returns (uint8) {
    Globe storage globe = globes[tokenId];
    if (globe.commitBlock == 0) return 0;
    if (globe.seed != bytes32(0)) return 4;
    uint256 target = uint256(globe.commitBlock) + 1;
    if (block.number <= target) return 1;
    if (block.number - target <= REVEAL_WINDOW) return 2;
    return 3;
  }

  /**
   * @notice Mints `amount` globes to the caller, each committed to the next block. Pays
   *         `mintPrice * amount`; any excess is refunded. They stay unrevealed until `reveal` runs.
   */
  function mint(uint256 amount) external payable nonReentrant {
    if (amount == 0 || amount > MAX_PER_MINT) revert InvalidAmount();
    if (totalMinted + amount > MAX_SUPPLY) revert SoldOut(MAX_SUPPLY - totalMinted);
    uint256 cost = mintPrice * amount;
    if (msg.value < cost) revert InsufficientPayment(cost, msg.value);

    for (uint256 i = 0; i < amount; i++) {
      bytes32 tokenId = bytes32(++totalMinted);
      globes[tokenId] = Globe({ commitBlock: uint64(block.number), generator: generatorVersion, seed: bytes32(0) });
      _mint(msg.sender, tokenId, true, "");
      emit GlobeCommitted(tokenId, msg.sender, block.number, generatorVersion, mintPrice);
    }

    _refundExcess(cost);
  }

  /**
   * @notice Fixes a globe's seed from its token id and the hash of the block after its commit.
   *         Anyone may call it, so a visitor or Hup's backend can reveal a globe without the owner
   *         signing again; the result is the same whoever calls.
   */
  function reveal(bytes32 tokenId) public {
    Globe storage globe = globes[tokenId];
    if (globe.commitBlock == 0) revert NotMinted(tokenId);
    if (globe.seed != bytes32(0)) revert AlreadyRevealed(tokenId);

    uint256 target = uint256(globe.commitBlock) + 1;
    if (block.number <= target) revert RevealTooEarly(tokenId, target + 1);
    bytes32 hash = blockhash(target);
    if (hash == bytes32(0)) revert RevealExpired(tokenId);

    bytes32 seed = keccak256(abi.encode("hup-globe", globe.generator, tokenId, hash));
    globe.seed = seed;
    emit GlobeRevealed(tokenId, seed, globe.generator);
  }

  /// @notice Reveals several globes at once, such as everything one `mint` made.
  function revealBatch(bytes32[] calldata tokenIds) external {
    for (uint256 i = 0; i < tokenIds.length; i++) reveal(tokenIds[i]);
  }

  /**
   * @notice Commits an unrevealed globe whose block hash has expired to the next block again,
   *         for another `mintPrice`. Only its owner, so nobody else spends their fee.
   */
  function recommit(bytes32 tokenId) external payable nonReentrant {
    if (tokenOwnerOf(tokenId) != msg.sender) revert NotTokenOwner();
    if (statusOf(tokenId) != 3) revert RevealStillOpen(tokenId);
    if (msg.value < mintPrice) revert InsufficientPayment(mintPrice, msg.value);
    Globe storage globe = globes[tokenId];
    globe.commitBlock = uint64(block.number);
    globe.generator = generatorVersion;
    emit GlobeCommitted(tokenId, msg.sender, block.number, generatorVersion, mintPrice);
    _refundExcess(mintPrice);
  }

  /// @notice Sets the LYX price per globe or re-commit. Owner only.
  function setMintPrice(uint256 mintPrice_) external onlyOwner {
    mintPrice = mintPrice_;
    emit MintPriceUpdated(mintPrice_);
  }

  /// @notice Sets the generator version new globes roll under. Owner only; never re-rolls minted ones.
  function setGeneratorVersion(uint32 generatorVersion_) external onlyOwner {
    if (generatorVersion_ == 0) revert InvalidGenerator();
    generatorVersion = generatorVersion_;
    emit GeneratorVersionUpdated(generatorVersion_);
  }

  /// @notice Updates the ERC2981 royalty. 0 bps clears it. Owner only.
  function setRoyalty(address receiver, uint96 bps) external onlyOwner {
    _setRoyalty(receiver, bps);
  }

  /// @notice ERC2981 royalty info, the same for every globe.
  function royaltyInfo(uint256, uint256 salePrice) external view returns (address receiver, uint256 royaltyAmount) {
    receiver = royaltyReceiver;
    royaltyAmount = receiver == address(0) ? 0 : (salePrice * royaltyBps) / 10_000;
  }

  function supportsInterface(bytes4 interfaceId) public view virtual override returns (bool) {
    return interfaceId == _INTERFACEID_ERC2981 || super.supportsInterface(interfaceId);
  }

  /// @notice Sends collected mint fees to `to`. Owner only. `.call`, so a Universal Profile can receive it.
  function withdraw(address payable to, uint256 amount) external onlyOwner nonReentrant {
    if (to == address(0)) revert InvalidAddress();
    (bool sent, ) = to.call{ value: amount }("");
    if (!sent) revert WithdrawFailed();
    emit Withdrawn(to, amount);
  }

  /// @dev 0 bps clears the royalty; anything else needs a receiver and stays under the cap.
  function _setRoyalty(address receiver, uint96 bps) private {
    if (bps > MAX_ROYALTY_BPS) revert InvalidRoyalty();
    if (bps > 0 && receiver == address(0)) revert InvalidAddress();
    royaltyReceiver = bps == 0 ? address(0) : receiver;
    royaltyBps = bps;
    emit RoyaltyUpdated(royaltyReceiver, bps);
  }

  /// @dev Returns anything paid above `price`, last, after every state change.
  function _refundExcess(uint256 price) private {
    uint256 excess = msg.value - price;
    if (excess == 0) return;
    (bool sent, ) = payable(msg.sender).call{ value: excess }("");
    if (!sent) revert RefundFailed();
  }
}
