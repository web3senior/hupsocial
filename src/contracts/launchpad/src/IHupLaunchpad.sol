// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

/**
 * @title IHupLaunchpad
 * @author Hup Labs
 * @notice Shared structs, events and errors of the Hup Launchpad factory.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🚀
 */
interface IHupLaunchpad {
  // --- Structs ---

  /// @notice What every chain of a launch is signed with. Identical on every chain: the params
  ///         decide the addresses.
  struct LaunchParams {
    string name;
    string symbol;
    /// @dev Every chain of this factory, strictly ascending.
    uint64[] chainSelectors;
    /// @dev Each chain's pair asset, matched by position: address(0) for that chain's native coin, or an ERC20.
    address[] quotes;
    /// @dev Each chain's value of the whole worldwide supply at the opening price, in that
    ///      chain's pair asset base units, matched by position.
    uint128[] openingValues;
    /// @dev SUPPLY_SPLIT: each chain's share of the supply unit, matched by position, summing to
    ///      10_000. SUPPLY_PER_CHAIN: empty.
    uint16[] shareBps;
    /// @dev SUPPLY_SPLIT or SUPPLY_PER_CHAIN.
    uint8 supplyMode;
    /// @dev The end of the coin's launch window: every chain launches in the launchWindowSeconds
    ///      before it, or never. Part of the salt, so it is the same on every chain.
    uint64 launchBy;
    bytes32 nonce;
  }

  /// @notice A launch as recorded on this chain.
  struct Launch {
    address creator;
    address cell;
    address pool;
    bytes32 poolId;
    uint256 positionTokenId;
    /// @dev Minted on this chain at launch.
    uint256 localSupply;
    /// @dev In use worldwide at all times, summed over every chain.
    uint256 totalSupply;
    /// @dev This chain's pair asset: address(0) for its native coin.
    address quote;
    /// @dev In the pair asset's base units.
    uint128 openingValue;
    /// @dev When this chain's market opened.
    uint64 createdAt;
    bytes32 salt;
  }

  /// @notice The economics a deployment runs with: chosen at construction, fixed afterwards.
  struct Settings {
    /// @dev The worldwide supply of a split launch, and each market's supply in a per-chain launch.
    uint256 supplyUnit;
    /// @dev The Uniswap v4 fee tier of every curve, in hundredths of a bip (10_000 = 1%).
    uint24 launchFee;
    int24 tickSpacing;
    /// @dev The protocol's share of every trading fee; the creator earns the rest.
    uint16 protocolShareBps;
    /// @dev The cap on the creator's opening buy, in bps of the chain's own market supply.
    uint16 maxOpeningBuyBps;
    /// @dev How long a coin's launch window lasts: its chains all launch within this span.
    uint32 launchWindowSeconds;
    /// @dev Each CCIP bucket, in bps of the worldwide supply. The receiving side is 10% larger.
    uint16 rateLimitBps;
    /// @dev The fast-transfer bucket, in bps of the worldwide supply.
    uint16 fastRateLimitBps;
    /// @dev How long an empty bucket takes to refill.
    uint32 rateLimitRefillSeconds;
    /// @dev The fast finality pools accept, in CCIP's FinalityCodec encoding (0 for none).
    bytes4 allowedFinality;
  }

  /// @notice What one chain's factory is constructed with.
  struct Config {
    /// @dev Initial holder of the protocol's fee claim in the locker.
    address protocolRecipient;
    address poolManager;
    address positionManager;
    address permit2;
    address ccipRouter;
    address rmnProxy;
    address tokenAdminRegistry;
    address registryModule;
    /// @dev Code store holding Chainlink's published CrossChainToken 2.0.0 creation code.
    address tokenCode;
    /// @dev Code store holding Chainlink's published BurnMintTokenPool 2.0.0 creation code.
    address poolCode;
    /// @dev This chain's CCIP selector.
    uint64 localSelector;
    /// @dev This chain's native coin, as its symbol in bytes32 ("ETH", "BNB").
    bytes32 localNativeAsset;
    /// @dev Every other chain of the factory at deployment; the admin can add more later.
    uint64[] remoteSelectors;
    /// @dev Each remote chain's native coin, matched by position with remoteSelectors.
    bytes32[] remoteNativeAssets;
    /// @dev May add chains for new coins, and nothing else. Zero: the chain list is fixed.
    address admin;
    Settings settings;
  }

  // --- Events ---

  /// @notice Emitted when a chain new coins can list is added, with its native coin.
  event ChainAdded(uint64 indexed selector, bytes32 nativeAsset);

  /// @notice Emitted when an admin handover is proposed, and when it is accepted.
  event AdminTransferStarted(address indexed admin, address indexed pendingAdmin);
  event AdminTransferred(address indexed previousAdmin, address indexed admin);

  /// @notice Emitted when a coin's side of a launch opens on this chain.
  event Launched(
    address indexed token,
    address indexed creator,
    address indexed pool,
    address cell,
    bytes32 poolId,
    uint256 positionTokenId,
    uint256 localSupply,
    uint256 totalSupply,
    address quote,
    uint128 openingValue,
    bytes32 salt,
    string name,
    string symbol
  );

  // --- Errors ---

  error Unauthorized();
  error InvalidAddress();
  error InvalidConfig();
  error InvalidCode();
  error TokenInfoRequired();
  error InvalidShareBps();
  error InvalidSupplyMode();
  error InvalidChainTable();
  error InvalidOpeningValue();
  error InvalidQuote();
  error InvalidPayment(uint256 sent, uint256 expected);
  error AddressMismatch(address expected, address actual);
  error LaunchNotFound();
  error OpeningBuyTooLarge(uint256 bought, uint256 cap);
  error NotAHookAddress();
  error ChainAlreadyListed(uint64 selector);
  error LaunchNotOpen(uint64 opensAt);
  error LaunchClosed(uint64 launchBy);
}
