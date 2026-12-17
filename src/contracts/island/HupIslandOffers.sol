// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

/**
 * @title HupIslandOffers
 * @notice Escrowed offers on Hup Islands, in LYX: a buyer's offer holds its full price here until
 * the island's owner accepts it (and is paid at once, less Hup's fee), the owner declines it, the
 * buyer withdraws it, or it expires. Every offer is fully funded, so an offer can always be paid.
 * @dev Island ownership lives offchain (Hup's island_plots table), so this contract can't see who
 * owns an island. Accepting or declining takes a ticket: an EIP-712 note from Hup's `signer`
 * saying the caller owns the island now, valid for one offer, one caller and a few minutes. The
 * server reads the `OfferAccepted` log and moves the island to the buyer.
 *
 * Each island has an epoch that every accepted offer moves on, and a ticket names the epoch it was
 * issued in, so two tickets for the same island can never both be paid out. Funds held for an
 * offer only ever go to its buyer (refunds) or to a seller with a valid ticket: the owner of this
 * contract can pause new offers and accepts, set the fee for new offers (at most 10%), the
 * treasury and the signer, and can't touch escrow. Withdrawing, declining and refunding expired
 * offers work even while paused.
 *
 * Works the same for MetaMask accounts and LUKSO Universal Profiles: every role is `msg.sender`
 * (a UP acts through its ERC725X `execute`), never `tx.origin`, and payouts go out with `.call`, so
 * a UP with LSP1 receive logic is paid past the 2300 gas stipend. A refund the buyer's account
 * refuses is kept for them to withdraw to another address, so it can never block anyone.
 */
contract HupIslandOffers {
  // --- Storage ---

  enum Status {
    None,
    Open,
    Accepted,
    Withdrawn,
    Declined,
    Expired
  }

  /// @notice What a ticket lets its holder do with an offer.
  enum Action {
    Accept,
    Decline
  }

  /// @dev `feeBps` is the fee when the offer was made: the terms a seller reads are the terms they
  /// get. `seller` and `settledBlock` are set once the offer is accepted.
  struct Offer {
    address buyer;
    uint16 plot;
    uint64 expiresAt;
    uint16 feeBps;
    Status status;
    uint128 price;
    address seller;
    uint64 settledBlock;
  }

  uint16 public constant MAX_FEE_BPS = 1000;
  uint16 private constant BPS = 10_000;
  /// @notice The smallest offer, so the lists can't be filled with dust.
  uint256 public constant MIN_PRICE = 0.01 ether;
  /// @notice The furthest an offer's expiry can be from the moment it's made.
  uint256 public constant MAX_LIFETIME = 90 days;
  /// @notice The longest a ticket may be valid for.
  uint256 public constant MAX_TICKET_LIFETIME = 1 hours;

  bytes32 private constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
  bytes32 public constant TICKET_TYPEHASH = keccak256("Ticket(uint8 action,uint256 offerId,uint256 plot,address seller,uint256 epoch,uint256 deadline)");
  bytes32 private constant NAME_HASH = keccak256("HupIslandOffers");
  bytes32 private constant VERSION_HASH = keccak256("1");
  /// @dev secp256k1n / 2: signatures with a higher s are the malleable twin of a valid one.
  uint256 private constant HALF_ORDER = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

  /// @notice Who can pause, and change the fee, the treasury, the signer and the owner.
  address public owner;
  /// @notice Hup's key that signs tickets: who owns an island right now.
  address public signer;
  /// @notice Where Hup's fee goes.
  address public treasury;
  /// @notice Hup's fee for offers made from now on, in basis points of the price.
  uint16 public feeBps;
  /// @notice True while new offers and accepts are stopped.
  bool public paused;

  /// @notice Offers made so far; offer ids are 1..offerCount.
  uint256 public offerCount;
  mapping(uint256 => Offer) private offers;
  /// @notice The buyer's open offer on an island (0 when none): one per buyer per island.
  mapping(uint256 => mapping(address => uint256)) public openOfferOf;
  /// @notice How many offers on each island have been accepted; tickets are for the current one.
  mapping(uint256 => uint256) public plotEpoch;
  /// @notice Refunds an account refused, kept for it to withdraw.
  mapping(address => uint256) public owed;
  mapping(address => uint256[]) private byBuyer;
  mapping(uint256 => uint256[]) private byPlot;

  uint256 private locked = 1;

  // --- Events ---

  event OfferMade(uint256 indexed offerId, address indexed buyer, uint256 indexed plot, uint256 price, uint256 expiresAt, uint256 feeBps);
  /// @notice The seller was paid `price - fee`, the treasury `fee`; the island is the buyer's.
  event OfferAccepted(uint256 indexed offerId, address indexed seller, address indexed buyer, uint256 plot, uint256 price, uint256 fee);
  /// @notice An offer ended unpaid and its price went back to the buyer: `status` says how.
  event OfferClosed(uint256 indexed offerId, address indexed buyer, uint256 indexed plot, Status status, uint256 refund);
  event RefundOwed(address indexed account, uint256 amount);
  event OwedWithdrawn(address indexed account, address to, uint256 amount);
  event FeeChanged(uint16 feeBps);
  event TreasuryChanged(address treasury);
  event SignerChanged(address signer);
  event PausedChanged(bool paused);
  event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

  error NotOwner();
  error ZeroAddress();
  error FeeTooHigh();
  error IsPaused();
  error PriceOutOfRange();
  error BadPlot();
  error BadExpiry();
  error NoSuchOffer();
  error OfferNotOpen();
  error OfferExpired();
  error OfferNotExpired();
  error NotBuyer();
  error OwnOffer();
  error TicketExpired();
  error BadTicket();
  error NothingOwed();
  error PayoutFailed();
  error Reentrant();

  // --- Modifiers ---

  modifier onlyOwner() {
    if (msg.sender != owner) revert NotOwner();
    _;
  }

  modifier whenNotPaused() {
    if (paused) revert IsPaused();
    _;
  }

  modifier nonReentrant() {
    if (locked != 1) revert Reentrant();
    locked = 2;
    _;
    locked = 1;
  }

  // --- Logic ---

  constructor(address owner_, address signer_, address treasury_, uint16 feeBps_) {
    if (owner_ == address(0) || signer_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
    if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
    owner = owner_;
    signer = signer_;
    treasury = treasury_;
    feeBps = feeBps_;
    emit OwnershipTransferred(address(0), owner_);
    emit SignerChanged(signer_);
    emit TreasuryChanged(treasury_);
    emit FeeChanged(feeBps_);
  }

  /// @notice What a version of this contract is, for the admin to check.
  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /**
   * @notice Offers everything sent for island `plot`, held here until `expiresAt` at the latest.
   * A buyer's earlier open offer on the same island is closed and refunded first: this one
   * replaces it.
   */
  function makeOffer(uint256 plot, uint256 expiresAt) external payable whenNotPaused nonReentrant returns (uint256 offerId) {
    if (plot == 0 || plot > type(uint16).max) revert BadPlot();
    if (msg.value < MIN_PRICE || msg.value > type(uint128).max) revert PriceOutOfRange();
    if (expiresAt <= block.timestamp || expiresAt > block.timestamp + MAX_LIFETIME) revert BadExpiry();

    uint256 previous = openOfferOf[plot][msg.sender];
    if (previous != 0) _close(previous, offers[previous], Status.Withdrawn);

    offerId = ++offerCount;
    offers[offerId] = Offer({
      buyer: msg.sender,
      plot: uint16(plot),
      expiresAt: uint64(expiresAt),
      feeBps: feeBps,
      status: Status.Open,
      price: uint128(msg.value),
      seller: address(0),
      settledBlock: 0
    });
    openOfferOf[plot][msg.sender] = offerId;
    byBuyer[msg.sender].push(offerId);
    byPlot[plot].push(offerId);
    emit OfferMade(offerId, msg.sender, plot, msg.value, expiresAt, feeBps);
  }

  /**
   * @notice Accepts offer `offerId` as the island's owner, with a ticket from Hup's signer: the
   * price, less the fee, is paid to the caller now, and the island goes to the buyer.
   */
  function acceptOffer(uint256 offerId, uint256 deadline, bytes calldata signature) external whenNotPaused nonReentrant {
    Offer storage offer = _open(offerId);
    if (block.timestamp >= offer.expiresAt) revert OfferExpired();
    if (msg.sender == offer.buyer) revert OwnOffer();
    uint256 plot = offer.plot;
    _checkTicket(Action.Accept, offerId, plot, plotEpoch[plot], deadline, signature);

    plotEpoch[plot] += 1;
    offer.status = Status.Accepted;
    offer.seller = msg.sender;
    offer.settledBlock = uint64(block.number);
    address buyer = offer.buyer;
    delete openOfferOf[plot][buyer];

    uint256 price = offer.price;
    uint256 fee = (price * offer.feeBps) / BPS;
    (bool sent, ) = msg.sender.call{ value: price - fee }("");
    if (!sent) revert PayoutFailed();
    if (fee > 0) {
      (sent, ) = treasury.call{ value: fee }("");
      if (!sent) revert PayoutFailed();
    }
    emit OfferAccepted(offerId, msg.sender, buyer, plot, price, fee);
  }

  /// @notice Declines offer `offerId` as the island's owner, with a ticket: the buyer is refunded.
  function declineOffer(uint256 offerId, uint256 deadline, bytes calldata signature) external nonReentrant {
    Offer storage offer = _open(offerId);
    uint256 plot = offer.plot;
    _checkTicket(Action.Decline, offerId, plot, plotEpoch[plot], deadline, signature);
    _close(offerId, offer, Status.Declined);
  }

  /// @notice The buyer takes back an open offer, expired or not, and its price is refunded.
  function withdrawOffer(uint256 offerId) external nonReentrant {
    Offer storage offer = _open(offerId);
    if (msg.sender != offer.buyer) revert NotBuyer();
    _close(offerId, offer, Status.Withdrawn);
  }

  /// @notice Refunds an expired offer to its buyer. Anyone may call it; the price only goes back.
  function refundExpired(uint256 offerId) external nonReentrant {
    Offer storage offer = _open(offerId);
    if (block.timestamp < offer.expiresAt) revert OfferNotExpired();
    _close(offerId, offer, Status.Expired);
  }

  /// @notice Sends a refund the caller's account refused earlier to `to`.
  function withdrawOwed(address to) external nonReentrant {
    if (to == address(0)) revert ZeroAddress();
    uint256 amount = owed[msg.sender];
    if (amount == 0) revert NothingOwed();
    owed[msg.sender] = 0;
    (bool sent, ) = to.call{ value: amount }("");
    if (!sent) revert PayoutFailed();
    emit OwedWithdrawn(msg.sender, to, amount);
  }

  // --- Views ---

  /// @notice Offer `offerId` (status None when there's no such offer).
  function getOffer(uint256 offerId) external view returns (Offer memory) {
    return offers[offerId];
  }

  /// @notice Several offers at once, in the order asked.
  function getOffers(uint256[] calldata offerIds) external view returns (Offer[] memory list) {
    list = new Offer[](offerIds.length);
    for (uint256 i = 0; i < offerIds.length; i++) list[i] = offers[offerIds[i]];
  }

  /// @notice Every offer `buyer` has made, oldest first.
  function offersByBuyer(address buyer) external view returns (uint256[] memory) {
    return byBuyer[buyer];
  }

  /// @notice Every offer made on island `plot`, oldest first.
  function offersOnPlot(uint256 plot) external view returns (uint256[] memory) {
    return byPlot[plot];
  }

  /// @notice The EIP-712 domain separator tickets are signed under.
  function domainSeparator() public view returns (bytes32) {
    return keccak256(abi.encode(DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, block.chainid, address(this)));
  }

  /// @notice The digest Hup's signer signs for a ticket.
  function ticketDigest(Action action, uint256 offerId, uint256 plot, address seller, uint256 epoch, uint256 deadline) public view returns (bytes32) {
    bytes32 structHash = keccak256(abi.encode(TICKET_TYPEHASH, uint8(action), offerId, plot, seller, epoch, deadline));
    return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
  }

  // --- Admin ---

  /// @notice Sets Hup's fee for offers made from now on, at most MAX_FEE_BPS.
  function setFee(uint16 feeBps_) external onlyOwner {
    if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
    feeBps = feeBps_;
    emit FeeChanged(feeBps_);
  }

  /// @notice Sets where Hup's fee goes.
  function setTreasury(address treasury_) external onlyOwner {
    if (treasury_ == address(0)) revert ZeroAddress();
    treasury = treasury_;
    emit TreasuryChanged(treasury_);
  }

  /// @notice Sets the key that signs tickets (rotating it voids every ticket out there).
  function setSigner(address signer_) external onlyOwner {
    if (signer_ == address(0)) revert ZeroAddress();
    signer = signer_;
    emit SignerChanged(signer_);
  }

  /// @notice Stops (or restarts) new offers and accepts. Ways out of escrow always stay open.
  function setPaused(bool paused_) external onlyOwner {
    paused = paused_;
    emit PausedChanged(paused_);
  }

  /// @notice Hands the owner's rights to `newOwner`.
  function transferOwnership(address newOwner) external onlyOwner {
    if (newOwner == address(0)) revert ZeroAddress();
    emit OwnershipTransferred(owner, newOwner);
    owner = newOwner;
  }

  /// @dev Plain transfers aren't offers: refuse them, so nothing is ever stuck here.
  receive() external payable {
    revert PriceOutOfRange();
  }

  // --- Internal ---

  function _open(uint256 offerId) private view returns (Offer storage offer) {
    offer = offers[offerId];
    if (offer.status == Status.None) revert NoSuchOffer();
    if (offer.status != Status.Open) revert OfferNotOpen();
  }

  /// @dev Ends an open offer unpaid and sends its price back to the buyer.
  function _close(uint256 offerId, Offer storage offer, Status status) private {
    offer.status = status;
    offer.settledBlock = uint64(block.number);
    address buyer = offer.buyer;
    uint256 plot = offer.plot;
    delete openOfferOf[plot][buyer];
    uint256 refund = offer.price;
    _refund(buyer, refund);
    emit OfferClosed(offerId, buyer, plot, status, refund);
  }

  /// @dev Pays a refund, or keeps it for the account to withdraw if it won't take it.
  function _refund(address to, uint256 amount) private {
    (bool sent, ) = to.call{ value: amount }("");
    if (!sent) {
      owed[to] += amount;
      emit RefundOwed(to, amount);
    }
  }

  /// @dev A ticket from Hup's signer for this action, offer, island, caller and epoch, unexpired.
  function _checkTicket(Action action, uint256 offerId, uint256 plot, uint256 epoch, uint256 deadline, bytes calldata signature) private view {
    if (deadline < block.timestamp) revert TicketExpired();
    if (deadline > block.timestamp + MAX_TICKET_LIFETIME) revert BadTicket();
    if (signature.length != 65) revert BadTicket();
    bytes32 r = bytes32(signature[0:32]);
    bytes32 s = bytes32(signature[32:64]);
    uint8 v = uint8(signature[64]);
    if (v < 27) v += 27;
    if (uint256(s) > HALF_ORDER || (v != 27 && v != 28)) revert BadTicket();
    address recovered = ecrecover(ticketDigest(action, offerId, plot, msg.sender, epoch, deadline), v, r, s);
    if (recovered == address(0) || recovered != signer) revert BadTicket();
  }
}
