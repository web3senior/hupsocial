// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IPositionManager} from "v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "v4-periphery/src/libraries/Actions.sol";

import "./IHupLaunchpadLocker.sol";

/**
 * @title Hup Launchpad Locker
 * @author Hup Labs
 * @notice Holds every launch's Uniswap position forever. "Liquidity locked forever" is not a
 *         timelock or a promise — this contract simply has no function that decreases liquidity
 *         or transfers a position out, so the principal is unreachable by construction.
 * @dev Uses IHupLaunchpadLocker for shared structs, events and errors.
 *
 *      Every trading fee is split the same way, on buys and sells alike: the creator earns
 *      everything but the protocol's fixed share (80% / 20% at Hup's setting). Uniswap
 *      charges the fee on a swap's input, so buys pay in the quote asset and sells pay in the
 *      launch token; both are credited to the same ledger, and claimAsNative sells a token
 *      balance into the coin's own pool so every fee can be taken in the quote asset.
 *
 *      The creator's share goes to their fee recipient: any wallet or contract, such as a staking
 *      vault, a buyback vault or a split. They may repoint it until they lock it, after which it
 *      never changes, so a recipient holders rely on stays theirs.
 *
 *      Every share is immutable: the protocol's at deployment, and the creator's is the rest.
 *      There are no roles, no pause, and no rescue. The only thing anyone may change is where
 *      their own claim is delivered — the protocol recipient can hand its claim to a successor,
 *      and a creator can repoint theirs — which moves no money that was already earned. There is
 *      nothing to rug because there is nothing anyone, including the deployer, can reach.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔒
 */
contract HupLaunchpadLocker is IHupLaunchpadLocker, IUnlockCallback, ReentrancyGuard {
  using CurrencyLibrary for Currency;

  // --- Storage ---

  uint256 public constant FEE_DENOMINATOR = 10_000;

  IPositionManager public immutable positionManager;
  IPoolManager public immutable poolManager;

  /// @notice The HupLaunchpad factory that registers positions here. The only privileged caller,
  ///         and its only privilege is registration — never withdrawal.
  address public immutable launchpad;

  /// @notice Protocol share of every fee, in bps of fees. Fixed at deployment; the creator's
  ///         share is the rest.
  uint16 public immutable protocolShareBps;

  /// @notice Who may claim the protocol's share. Holds no other power, and may only ever hand
  ///         the claim to a successor.
  address public protocolRecipient;

  /// @notice Every address that has held the protocol claim: each claims only for itself, even after
  ///         handing the claim on, so `claimFor` never pushes funds outside its accounting.
  mapping(address => bool) public isProtocolRecipient;

  /// @notice Maps a position NFT id to its lock record
  mapping(uint256 => LockedPosition) public lockedPositions;

  /// @notice Positions whose creator fee recipient is locked for good
  mapping(uint256 => bool) public feeRecipientLocked;

  /// @notice Claimable fees per account, per currency: the quote asset from buys, each launch
  ///         token from sells. Creators and the protocol draw from the same ledger.
  mapping(address => mapping(address => uint256)) public claimable;

  // --- Events ---
  // Declared in IHupLaunchpadLocker, with the struct and errors.

  // --- Modifiers ---
  // None beyond ReentrancyGuard's nonReentrant: each check is inline, for its own caller.

  /// @param _positionManager The chain's Uniswap v4 PositionManager.
  /// @param _poolManager The chain's Uniswap v4 PoolManager.
  /// @param _protocolRecipient Initial holder of the protocol claim.
  /// @param _protocolShareBps Protocol share of every fee, fixed forever.
  constructor(address _positionManager, address _poolManager, address _protocolRecipient, uint16 _protocolShareBps) {
    if (_positionManager == address(0) || _poolManager == address(0) || _protocolRecipient == address(0)) {
      revert InvalidAddress();
    }
    if (_protocolShareBps > FEE_DENOMINATOR) revert InvalidShareBps();

    positionManager = IPositionManager(_positionManager);
    poolManager = IPoolManager(_poolManager);
    protocolRecipient = _protocolRecipient;
    isProtocolRecipient[_protocolRecipient] = true;
    protocolShareBps = _protocolShareBps;
    launchpad = msg.sender;
  }

  // --- Logic ---

  /// @notice ERC721 receive hook — accepts position NFTs from the position manager only.
  function onERC721Received(address, address, uint256, bytes calldata) external view returns (bytes4) {
    if (msg.sender != address(positionManager)) revert Unauthorized();
    return this.onERC721Received.selector;
  }

  /**
   * @notice Records a freshly locked position's fee routing. Factory-only, once per position.
   * @param _tokenId The position NFT id (already owned by this contract).
   * @param _creator The launch creator, primary wallet.
   * @param _feeRecipient Where the creator's share is credited.
   * @param _quoteIsCurrency0 True when the quote asset sorts as the pool's currency0.
   */
  function register(uint256 _tokenId, address _creator, address _feeRecipient, bool _quoteIsCurrency0) external {
    if (msg.sender != launchpad) revert Unauthorized();
    if (lockedPositions[_tokenId].registered) revert AlreadyRegistered();
    if (_creator == address(0) || _feeRecipient == address(0) || _feeRecipient == address(this)) {
      revert InvalidAddress();
    }

    lockedPositions[_tokenId] = LockedPosition({
      creator: _creator, feeRecipient: _feeRecipient, quoteIsCurrency0: _quoteIsCurrency0, registered: true
    });

    emit PositionRegistered(_tokenId, _creator, _feeRecipient);
  }

  /**
   * @notice Locks where a position's creator fee is paid, for good. Creator-only, and there is no
   *         unlock: a creator who sends their fees to a staking vault, a buyback vault or a split
   *         can promise holders it stays that way.
   */
  function lockFeeRecipient(uint256 _tokenId) external {
    LockedPosition storage locked = lockedPositions[_tokenId];
    if (!locked.registered) revert NotRegistered();
    if (msg.sender != locked.creator) revert Unauthorized();
    feeRecipientLocked[_tokenId] = true;

    emit FeeRecipientLocked(_tokenId, locked.feeRecipient);
  }

  /**
   * @notice Repoints where a launch's creator fee is paid. Creator-only, any number of times.
   * @dev The launch creator stays the authority forever — handing the fee to a splitter, a
   *      treasury or a co-founder is a payout instruction, never a transfer of control, so a
   *      creator can always take it back. Everything the position earned up to the switch is
   *      collected first and credited to the previous recipient, who can still claim it; only
   *      fees earned afterwards go to the new one.
   * @param _tokenId The locked position whose creator fee is being repointed.
   * @param _to The new recipient.
   */
  function setFeeRecipient(uint256 _tokenId, address _to) external nonReentrant {
    LockedPosition storage locked = lockedPositions[_tokenId];
    if (!locked.registered) revert NotRegistered();
    if (msg.sender != locked.creator) revert Unauthorized();
    if (feeRecipientLocked[_tokenId]) revert FeeRecipientIsLocked();
    // The locker's own ledger row could never be paid out: fees credited there would strand
    if (_to == address(0) || _to == address(this)) revert InvalidAddress();

    // Fees earned under the previous recipient are theirs: credit them before switching
    _collect(_tokenId);

    address from = locked.feeRecipient;
    locked.feeRecipient = _to;

    emit FeeRecipientUpdated(_tokenId, from, _to);
  }

  /**
   * @notice Pulls a position's accrued fees out of the pool and credits the creator and the
   *         protocol in both currencies.
   * @dev Permissionless, so a creator never waits on anyone; it pays the caller nothing.
   * @param _tokenId The locked position to collect for.
   */
  function collect(uint256 _tokenId) external nonReentrant {
    _collect(_tokenId);
  }

  /**
   * @notice Withdraws the caller's accrued fees in one currency.
   * @param _currency The asset to withdraw; address(0) for the chain native coin.
   * @param _receiver Where to send it.
   */
  function claim(address _currency, address _receiver) external nonReentrant {
    _claim(msg.sender, _currency, _receiver);
  }

  /**
   * @notice Pays an account its accrued fees, to itself.
   * @dev Permissionless, and deliberately without a receiver argument: it can only push what an
   *      account is already owed to that same account, so it redirects nothing. This is what
   *      lets a fee recipient be a contract that cannot call `claim` for itself — a payment
   *      split, a treasury — instead of a balance nobody can ever move.
   *
   *      Never for an address that has held the protocol claim, current or past, which always
   *      claims for itself: a fee splitter accounts for what it pulls (and sells launch-coin fees
   *      from this ledger), so a push from anyone else would land funds outside that accounting,
   *      stranded for good.
   * @param _account Whose ledger row to settle.
   * @param _currency The asset to withdraw; address(0) for the chain native coin.
   */
  function claimFor(address _account, address _currency) external nonReentrant {
    if (isProtocolRecipient[_account]) revert Unauthorized();
    _claim(_account, _currency, _account);
  }

  /**
   * @notice Collects a position, then sells the caller's whole balance of its launch token into
   *         the coin's own pool and pays the quote asset out. Sell fees arrive as tokens; this is
   *         how they are taken as ETH.
   * @dev The caller names the minimum it accepts, so the sale cannot be sandwiched below it.
   *      Whatever the pool cannot absorb at its price limit stays credited to the caller.
   * @param _tokenId The locked position whose token the caller holds fees in.
   * @param _receiver Where the quote asset goes.
   * @param _minOut Least quote asset accepted for the sale.
   * @return received Quote asset paid to the receiver.
   */
  function claimAsNative(uint256 _tokenId, address _receiver, uint256 _minOut)
    external
    nonReentrant
    returns (uint256 received)
  {
    if (_receiver == address(0)) revert InvalidAddress();
    _collect(_tokenId);

    LockedPosition memory locked = lockedPositions[_tokenId];
    (PoolKey memory key,) = positionManager.getPoolAndPositionInfo(_tokenId);
    address token = Currency.unwrap(locked.quoteIsCurrency0 ? key.currency1 : key.currency0);

    uint256 amount = claimable[msg.sender][token];
    if (amount == 0) revert NothingToClaim();
    claimable[msg.sender][token] = 0;

    uint256 sold;
    (sold, received) = abi.decode(
      poolManager.unlock(abi.encode(key, locked.quoteIsCurrency0, amount, _receiver)), (uint256, uint256)
    );
    if (received < _minOut) revert InsufficientOutput(received, _minOut);
    if (sold < amount) claimable[msg.sender][token] = amount - sold;

    emit FeesSold(msg.sender, token, _receiver, sold, received);
  }

  /// @notice The sale inside claimAsNative: exact-input token into the pool, quote asset out.
  function unlockCallback(bytes calldata _data) external returns (bytes memory) {
    if (msg.sender != address(poolManager)) revert Unauthorized();

    (PoolKey memory key, bool quoteIsCurrency0, uint256 amount, address receiver) =
      abi.decode(_data, (PoolKey, bool, uint256, address));

    // Selling the token moves the price toward the quote side
    bool zeroForOne = !quoteIsCurrency0;
    BalanceDelta delta = poolManager.swap(
      key,
      SwapParams({
        zeroForOne: zeroForOne,
        amountSpecified: -int256(amount),
        sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
      }),
      ""
    );

    (int128 quoteDelta, int128 tokenDelta) =
      quoteIsCurrency0 ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
    (Currency quote, Currency token) =
      quoteIsCurrency0 ? (key.currency0, key.currency1) : (key.currency1, key.currency0);

    uint256 sold = tokenDelta < 0 ? uint256(uint128(-tokenDelta)) : 0;
    uint256 received = quoteDelta > 0 ? uint256(uint128(quoteDelta)) : 0;

    if (sold > 0) {
      poolManager.sync(token);
      token.transfer(address(poolManager), sold);
      poolManager.settle();
    }
    if (received > 0) poolManager.take(quote, receiver, received);

    return abi.encode(sold, received);
  }

  /**
   * @notice Hands the protocol claim to a successor. Callable only by the current holder, and it
   *         confers no power beyond claiming the protocol share of future collects.
   */
  function transferProtocolRecipient(address _to) external {
    if (msg.sender != protocolRecipient) revert Unauthorized();
    if (_to == address(0)) revert InvalidAddress();

    protocolRecipient = _to;
    isProtocolRecipient[_to] = true;

    emit ProtocolRecipientTransferred(msg.sender, _to);
  }

  /// @dev Empties one ledger row and pays it out. Native transfers forward all gas, so a smart
  ///      contract account with receive logic is never broken by a stipend.
  function _claim(address _account, address _currency, address _receiver) internal {
    if (_receiver == address(0)) revert InvalidAddress();

    uint256 amount = claimable[_account][_currency];
    if (amount == 0) revert NothingToClaim();

    claimable[_account][_currency] = 0;
    Currency.wrap(_currency).transfer(_receiver, amount);

    emit FeesClaimed(_account, _currency, _receiver, amount);
  }

  /// @dev Collects a position's owed fees from the pool into this contract and splits both
  ///      currencies between the creator and the protocol.
  function _collect(uint256 _tokenId) internal {
    LockedPosition memory locked = lockedPositions[_tokenId];
    if (!locked.registered) revert NotRegistered();

    (PoolKey memory key,) = positionManager.getPoolAndPositionInfo(_tokenId);

    uint256 before0 = key.currency0.balanceOfSelf();
    uint256 before1 = key.currency1.balanceOfSelf();

    // A zero-liquidity decrease is how v4 says "pay me only what the position has earned"
    bytes memory actions = abi.encodePacked(uint8(Actions.DECREASE_LIQUIDITY), uint8(Actions.TAKE_PAIR));
    bytes[] memory params = new bytes[](2);
    params[0] = abi.encode(_tokenId, uint256(0), uint128(0), uint128(0), bytes(""));
    params[1] = abi.encode(key.currency0, key.currency1, address(this));

    positionManager.modifyLiquidities(abi.encode(actions, params), block.timestamp);

    uint256 collected0 = key.currency0.balanceOfSelf() - before0;
    uint256 collected1 = key.currency1.balanceOfSelf() - before1;
    (uint256 quoteCollected, uint256 tokenCollected) =
      locked.quoteIsCurrency0 ? (collected0, collected1) : (collected1, collected0);
    (Currency quote, Currency token) =
      locked.quoteIsCurrency0 ? (key.currency0, key.currency1) : (key.currency1, key.currency0);

    uint256 protocolQuote = (quoteCollected * protocolShareBps) / FEE_DENOMINATOR;
    uint256 protocolToken = (tokenCollected * protocolShareBps) / FEE_DENOMINATOR;
    uint256 creatorQuote = quoteCollected - protocolQuote;
    uint256 creatorToken = tokenCollected - protocolToken;

    _credit(locked.feeRecipient, quote, creatorQuote);
    _credit(protocolRecipient, quote, protocolQuote);
    _credit(locked.feeRecipient, token, creatorToken);
    _credit(protocolRecipient, token, protocolToken);

    emit FeesCollected(_tokenId, msg.sender, creatorQuote, protocolQuote, creatorToken, protocolToken);
  }

  function _credit(address _account, Currency _currency, uint256 _amount) internal {
    if (_amount > 0) claimable[_account][Currency.unwrap(_currency)] += _amount;
  }

  /// @dev Accepts native coin from the pool manager on collects.
  receive() external payable {}
}
