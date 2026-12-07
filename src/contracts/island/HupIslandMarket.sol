// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

/**
 * @title HupIslandMarket
 * @notice Pays for a Hup Island bought from another player, in one transaction: the seller gets
 * the price less Hup's fee, the treasury gets the fee, and a `Paid` event records the order.
 * @dev Island ownership lives offchain (Hup's island_plots table). Hup's server quotes an order
 * (its id, the seller and the price), the buyer calls `pay`, and the server moves the island once
 * it reads the `Paid` log in the receipt. The contract holds nothing between calls.
 *
 * Works the same for MetaMask accounts and LUKSO Universal Profiles: the buyer is `msg.sender`
 * (a UP pays through its ERC725X `execute`), never `tx.origin`, and every payout goes out with
 * `.call`, so a UP seller with LSP1 receive logic gets paid past the 2300 gas stipend.
 */
contract HupIslandMarket {
  // --- Storage ---

  /// @notice The fee is in basis points of the price, and can never go above this (10%).
  uint16 public constant MAX_FEE_BPS = 1000;
  uint16 private constant BPS = 10_000;

  /// @notice Who can change the fee, the treasury and the owner.
  address public owner;
  /// @notice Where Hup's fee goes.
  address public treasury;
  /// @notice Hup's fee, in basis points of the price.
  uint16 public feeBps;

  uint256 private locked = 1;

  // --- Events ---

  /// @notice An island order paid: `amount` in all, `fee` of it to the treasury, the rest to `seller`.
  event Paid(bytes32 indexed orderId, address indexed buyer, address indexed seller, uint256 amount, uint256 fee);
  event FeeChanged(uint16 feeBps);
  event TreasuryChanged(address treasury);
  event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

  error NotOwner();
  error ZeroAddress();
  error FeeTooHigh();
  error NothingPaid();
  error OwnIsland();
  error PayoutFailed();
  error Reentrant();

  // --- Modifiers ---

  modifier onlyOwner() {
    if (msg.sender != owner) revert NotOwner();
    _;
  }

  modifier nonReentrant() {
    if (locked != 1) revert Reentrant();
    locked = 2;
    _;
    locked = 1;
  }

  // --- Logic ---

  constructor(address owner_, address treasury_, uint16 feeBps_) {
    if (owner_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
    if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
    owner = owner_;
    treasury = treasury_;
    feeBps = feeBps_;
    emit OwnershipTransferred(address(0), owner_);
    emit TreasuryChanged(treasury_);
    emit FeeChanged(feeBps_);
  }

  /// @notice What a version of this contract is, for the admin to check.
  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /// @notice The fee taken from a price of `amount`.
  function feeOf(uint256 amount) public view returns (uint256) {
    return (amount * feeBps) / BPS;
  }

  /**
   * @notice Pays for island order `orderId`: everything sent, less the fee, goes to `seller`.
   * @dev Hup's server checks the order's id, seller and price against the `Paid` log, so a payment
   * that doesn't match an order moves nothing; the seller and treasury are still paid what was sent.
   */
  function pay(bytes32 orderId, address seller) external payable nonReentrant {
    if (msg.value == 0) revert NothingPaid();
    if (seller == address(0)) revert ZeroAddress();
    if (seller == msg.sender) revert OwnIsland();
    uint256 fee = feeOf(msg.value);
    (bool sent, ) = seller.call{ value: msg.value - fee }("");
    if (!sent) revert PayoutFailed();
    if (fee > 0) {
      (sent, ) = treasury.call{ value: fee }("");
      if (!sent) revert PayoutFailed();
    }
    emit Paid(orderId, msg.sender, seller, msg.value, fee);
  }

  /// @notice Sets Hup's fee, at most MAX_FEE_BPS.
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

  /// @notice Hands the owner's rights to `newOwner`.
  function transferOwnership(address newOwner) external onlyOwner {
    if (newOwner == address(0)) revert ZeroAddress();
    emit OwnershipTransferred(owner, newOwner);
    owner = newOwner;
  }

  /// @dev Plain transfers aren't payments for anything: refuse them, so nothing is ever stuck here.
  receive() external payable {
    revert NothingPaid();
  }
}
