// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title IHupLaunchpadLocker
 * @author Hup Labs
 * @notice Shared struct, events and errors of the Hup Launchpad locker.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔒
 */
interface IHupLaunchpadLocker {
  // --- Structs ---

  /// @notice One locked position's fee routing.
  struct LockedPosition {
    address creator;
    /// @dev Where the creator's share is credited. The creator's own address unless they
    ///      pointed it somewhere else, which they may do at any time.
    address feeRecipient;
    /// @dev True when the quote asset sorts as the pool's currency0
    bool quoteIsCurrency0;
    bool registered;
  }

  // --- Events ---

  /// @notice Emitted when a creator locks where their fee is paid, for good.
  event FeeRecipientLocked(uint256 indexed tokenId, address indexed feeRecipient);

  /// @notice Emitted when the factory locks a freshly minted position here.
  event PositionRegistered(uint256 indexed tokenId, address indexed creator, address indexed feeRecipient);

  /// @notice Emitted when a creator repoints where their share of fees is paid.
  event FeeRecipientUpdated(uint256 indexed tokenId, address indexed from, address indexed to);

  /// @notice Emitted on a collect: what the creator and protocol were credited in each currency.
  event FeesCollected(
    uint256 indexed tokenId,
    address indexed caller,
    uint256 creatorQuote,
    uint256 protocolQuote,
    uint256 creatorToken,
    uint256 protocolToken
  );

  /// @notice Emitted when an account withdraws accrued fees.
  event FeesClaimed(address indexed account, address indexed currency, address indexed receiver, uint256 amount);

  /// @notice Emitted when an account sells its accrued token fees for the quote asset.
  event FeesSold(address indexed account, address indexed token, address indexed receiver, uint256 sold, uint256 received);

  /// @notice Emitted when the protocol claim is handed to a successor.
  event ProtocolRecipientTransferred(address indexed from, address indexed to);

  // --- Errors ---

  error Unauthorized();
  error InvalidAddress();
  error InvalidShareBps();
  error NotRegistered();
  error AlreadyRegistered();
  error NothingToClaim();
  error InsufficientOutput(uint256 received, uint256 minimum);
  error FeeRecipientIsLocked();
}
