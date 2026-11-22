// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import "./../IHup.sol";

/**
 * @title Hup Up or Down
 * @author Hup Labs
 * @notice Back-to-back price rounds on top coins, staked in the chain's native coin (LYX on
 *         LUKSO). Each market is one coin at one round length (BTC every 5 minutes). Bettors
 *         pick Up or Down for the next round; when it ends, the side that called it splits the
 *         whole pot minus the protocol fee. Up wins ties.
 * @dev One price per market per round boundary: the keeper posts the price at time
 *      `epoch * duration`, which is both the close of round `epoch - 1` and the price to beat of
 *      round `epoch`. Prices are 8-decimal USD, the keeper's 60 second average of several
 *      exchanges' spot prices ending at the boundary; the raw quotes behind each post are kept
 *      offchain and committed to here through `sourcesHash`. A round with an empty side, or one
 *      whose price never arrives within `postWindow`, refunds every stake in full. Once anyone
 *      claims a refund the round is locked to refunding, so a late price can never pay winners
 *      out of stakes that already left. All payouts are pull-based via claim().
 * @custom:version 2.0.0 (rounds up to 30 days: weekly and monthly markets)
 * @custom:chain lukso
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 📈
 */
contract HupUpDown is Pausable, ReentrancyGuard, AccessControl, ERC2771Context {
  // --- Storage ---

  bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
  bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");
  uint256 public constant FEE_DENOMINATOR = 10_000;
  uint256 public constant MAX_FEE_BPS = 1_000;
  uint256 public constant MIN_DURATION = 1 minutes;
  uint256 public constant MAX_DURATION = 30 days;
  uint256 public constant MIN_POST_WINDOW = 1 minutes;
  uint256 public constant MAX_POST_WINDOW = 1 hours;
  uint256 public constant MAX_ROUNDS_PER_READ = 100;

  enum RoundStatus {
    Pending, // not started yet; betting runs until betLockSeconds before the start
    Live, // started, waiting for its closing price
    Settled, // both prices posted and both sides staked
    Refunding // an empty side, a missing price, or a refund already claimed
  }

  struct Market {
    bytes32 symbol;
    uint32 duration;
    uint16 maxMoveBps;
    bool active;
    uint64 firstEpoch;
    uint128 minBet;
    uint128 maxWalletBet;
    uint128 maxRoundPool;
  }

  struct Round {
    uint128 upPool;
    uint128 downPool;
    uint16 feeBps;
    bool feeAccrued;
    bool refundLocked;
  }

  struct Position {
    uint128 up;
    uint128 down;
    bool claimed;
  }

  struct RoundView {
    uint256 epoch;
    uint256 startsAt;
    uint256 endsAt;
    uint256 upPool;
    uint256 downPool;
    uint256 openPrice;
    uint256 closePrice;
    uint256 feeBps;
    RoundStatus status;
  }

  /// @notice Hup Core, read only to resolve burner session keys to their primary wallet
  IHup public hupContract;

  /// @notice Markets by id; ids start at 1
  mapping(uint256 => Market) private _markets;
  uint256 public marketCount;

  /// @notice keccak256(symbol, duration) to market id, so a coin runs once per round length
  mapping(bytes32 => uint256) public marketIdOf;

  /// @notice Market id to epoch to that round's pools
  mapping(uint256 => mapping(uint256 => Round)) private _rounds;

  /// @notice Market id to epoch to the 8-decimal price at `epoch * duration`; 0 = not posted
  mapping(uint256 => mapping(uint256 => uint256)) public boundaryPrice;

  /// @notice Market id to epoch to account to stake
  mapping(uint256 => mapping(uint256 => mapping(address => Position))) private _positions;

  /// @notice Market id to account to every epoch it staked in, oldest first
  mapping(uint256 => mapping(address => uint256[])) private _userEpochs;

  /// @notice Protocol fees taken from settled pots, withdrawable by the admin
  uint256 public accruedFees;

  /// @notice Fee in basis points, snapshotted into a round with its first stake (100 = 1%)
  uint256 public feeBps = 100;

  /// @notice How long after a boundary the keeper may still post its price
  uint256 public postWindow = 5 minutes;

  /// @notice Betting on a round closes this many seconds before it starts
  uint256 public betLockSeconds = 10;

  mapping(address => bool) public trustedForwarders;

  // --- Events ---

  event MarketAdded(uint256 indexed marketId, bytes32 indexed symbol, uint256 duration, uint256 firstEpoch);
  event MarketLimitsUpdated(uint256 indexed marketId, uint256 minBet, uint256 maxWalletBet, uint256 maxRoundPool, uint256 maxMoveBps);
  event MarketActiveUpdated(uint256 indexed marketId, bool active);
  event BetPlaced(uint256 indexed marketId, uint256 indexed epoch, address indexed account, bool up, uint256 amount, uint256 upPool, uint256 downPool);
  event PricePosted(uint256 indexed marketId, uint256 indexed epoch, uint256 price, bytes32 sourcesHash);
  event PriceRejected(uint256 indexed marketId, uint256 indexed epoch, uint256 price, uint8 reason);
  event Claimed(uint256 indexed marketId, uint256 indexed epoch, address indexed account, uint256 amount, bool refund);
  event FeeBpsUpdated(uint256 oldValue, uint256 newValue);
  event PostWindowUpdated(uint256 oldValue, uint256 newValue);
  event BetLockUpdated(uint256 oldValue, uint256 newValue);
  event FeesWithdrawn(address indexed receiver, uint256 amount);
  event TrustedForwarderUpdated(address indexed forwarder, bool trusted);
  event HupContractUpdated(address indexed hupContract);

  // PriceRejected reasons
  uint8 public constant REJECT_UNKNOWN_MARKET = 1;
  uint8 public constant REJECT_ALREADY_POSTED = 2;
  uint8 public constant REJECT_TOO_EARLY = 3;
  uint8 public constant REJECT_TOO_LATE = 4;
  uint8 public constant REJECT_ZERO_PRICE = 5;
  uint8 public constant REJECT_MOVE_TOO_LARGE = 6;
  uint8 public constant REJECT_BEFORE_MARKET = 7;

  error Unauthorized();
  error InvalidAddress();
  error InvalidValue();
  error InvalidLength();
  error MarketNotFound();
  error MarketExists();
  error MarketInactive();
  error BettingClosed();
  error BetTooSmall();
  error WalletCapExceeded();
  error RoundCapExceeded();
  error NothingToClaim();
  error TransferFailed();
  error SessionExpired();
  error UnexpectedNativePayment();

  // --- Modifiers ---

  modifier onlyDirectAdmin() {
    if (!hasRole(ADMIN_ROLE, msg.sender)) revert Unauthorized();
    _;
  }

  modifier onlyKeeper() {
    if (!hasRole(KEEPER_ROLE, msg.sender)) revert Unauthorized();
    _;
  }

  // --- Logic ---

  /**
   * @param _hupAddress Hup Core, for burner session lookups.
   * @param _trustedForwarder Initial ERC2771 forwarder, or address(0) for none.
   * @param _admin Receives DEFAULT_ADMIN_ROLE and ADMIN_ROLE.
   */
  constructor(address _hupAddress, address _trustedForwarder, address _admin) ERC2771Context(_trustedForwarder) {
    if (_hupAddress == address(0) || _admin == address(0)) revert InvalidAddress();

    hupContract = IHup(_hupAddress);

    _grantRole(DEFAULT_ADMIN_ROLE, _admin);
    _grantRole(ADMIN_ROLE, _admin);

    if (_trustedForwarder != address(0)) {
      trustedForwarders[_trustedForwarder] = true;
      emit TrustedForwarderUpdated(_trustedForwarder, true);
    }
  }

  /**
   * @notice Stakes the sent native coin on Up or Down for the next round of a market.
   * @param _owner The primary wallet a burner session key bets for, or address(0) for the caller.
   * @param _marketId The market.
   * @param _epoch The round; must be the next one (currentEpoch + 1).
   * @param _up True for Up, false for Down.
   */
  function placeBet(address _owner, uint256 _marketId, uint256 _epoch, bool _up) external payable whenNotPaused nonReentrant {
    Market storage market = _market(_marketId);
    if (!market.active) revert MarketInactive();

    uint256 startsAt = _epoch * market.duration;
    if (_epoch < market.firstEpoch || _epoch != block.timestamp / market.duration + 1) revert BettingClosed();
    if (block.timestamp + betLockSeconds >= startsAt) revert BettingClosed();

    uint256 amount = msg.value;
    if (amount == 0 || amount < market.minBet) revert BetTooSmall();
    if (amount > type(uint128).max) revert InvalidValue();

    address account = _resolveActor(_owner);
    Position storage position = _positions[_marketId][_epoch][account];
    Round storage round = _rounds[_marketId][_epoch];

    uint256 walletStake = uint256(position.up) + position.down;
    if (market.maxWalletBet != 0 && walletStake + amount > market.maxWalletBet) revert WalletCapExceeded();

    uint256 pot = uint256(round.upPool) + round.downPool;
    if (market.maxRoundPool != 0 && pot + amount > market.maxRoundPool) revert RoundCapExceeded();

    // The fee a bettor saw when staking is the fee the round settles with
    if (pot == 0) round.feeBps = uint16(feeBps);
    if (walletStake == 0) _userEpochs[_marketId][account].push(_epoch);

    if (_up) {
      position.up += uint128(amount);
      round.upPool += uint128(amount);
    } else {
      position.down += uint128(amount);
      round.downPool += uint128(amount);
    }

    emit BetPlaced(_marketId, _epoch, account, _up, amount, round.upPool, round.downPool);
  }

  /**
   * @notice Posts boundary prices. A price that fails a check is skipped with PriceRejected
   *         rather than reverting, so one bad market never holds back the others.
   * @dev Deliberately not pausable: rounds already staked must still settle during a pause.
   * @param _marketIds Markets, one entry per price.
   * @param _epochs Boundaries; the price is the one at `epoch * duration`.
   * @param _prices 8-decimal USD prices.
   * @param _sourcesHashes keccak256 of the raw exchange quotes the keeper averaged.
   */
  function postPrices(
    uint256[] calldata _marketIds,
    uint256[] calldata _epochs,
    uint256[] calldata _prices,
    bytes32[] calldata _sourcesHashes
  ) external onlyKeeper {
    uint256 count = _marketIds.length;
    if (_epochs.length != count || _prices.length != count || _sourcesHashes.length != count) revert InvalidLength();

    for (uint256 i = 0; i < count; i++) {
      uint8 reason = _postPrice(_marketIds[i], _epochs[i], _prices[i]);
      if (reason == 0) {
        emit PricePosted(_marketIds[i], _epochs[i], _prices[i], _sourcesHashes[i]);
      } else {
        emit PriceRejected(_marketIds[i], _epochs[i], _prices[i], reason);
      }
    }
  }

  /**
   * @notice Pays out winnings and refunds for the listed rounds of one market. Rounds that are
   *         still running, already claimed, or lost are skipped.
   * @dev Deliberately not pausable: a pause can never strand stakes.
   */
  function claim(address _owner, uint256 _marketId, uint256[] calldata _epochs) external nonReentrant {
    Market storage market = _market(_marketId);
    address account = _resolveActor(_owner);

    uint256 total;
    for (uint256 i = 0; i < _epochs.length; i++) {
      total += _claimRound(_marketId, market, _epochs[i], account);
    }
    if (total == 0) revert NothingToClaim();

    (bool success, ) = account.call{ value: total }("");
    if (!success) revert TransferFailed();
  }

  // --- Admin ---

  /**
   * @notice Opens a market. Its round length is fixed for life — to change it, deactivate this
   *         market and add the coin again at the new length. Betting starts with the next round.
   * @param _symbol Coin ticker, e.g. "BTC".
   * @param _duration Round length in seconds. Up to a day it must divide a day, so rounds line up
   *        with the clock; longer rounds must be whole days, up to 30 (7 days = weekly, rounds
   *        changing Thursday 00:00 UTC; 30 days = monthly).
   */
  function addMarket(
    bytes32 _symbol,
    uint256 _duration,
    uint256 _minBet,
    uint256 _maxWalletBet,
    uint256 _maxRoundPool,
    uint256 _maxMoveBps
  ) external onlyDirectAdmin returns (uint256 marketId) {
    if (_symbol == bytes32(0)) revert InvalidValue();
    if (_duration < MIN_DURATION || _duration > MAX_DURATION) revert InvalidValue();
    if (_duration <= 1 days ? 1 days % _duration != 0 : _duration % 1 days != 0) revert InvalidValue();

    bytes32 key = keccak256(abi.encode(_symbol, _duration));
    if (marketIdOf[key] != 0) revert MarketExists();

    marketId = ++marketCount;
    marketIdOf[key] = marketId;

    Market storage market = _markets[marketId];
    market.symbol = _symbol;
    market.duration = uint32(_duration);
    market.active = true;
    market.firstEpoch = uint64(block.timestamp / _duration + 1);
    _setLimits(marketId, market, _minBet, _maxWalletBet, _maxRoundPool, _maxMoveBps);

    emit MarketAdded(marketId, _symbol, _duration, market.firstEpoch);
  }

  /// @notice Updates a market's caps; applies to bets placed from now on.
  function setMarketLimits(
    uint256 _marketId,
    uint256 _minBet,
    uint256 _maxWalletBet,
    uint256 _maxRoundPool,
    uint256 _maxMoveBps
  ) external onlyDirectAdmin {
    _setLimits(_marketId, _market(_marketId), _minBet, _maxWalletBet, _maxRoundPool, _maxMoveBps);
  }

  /// @notice Stops or resumes new bets on a market; staked rounds still settle either way.
  function setMarketActive(uint256 _marketId, bool _active) external onlyDirectAdmin {
    _market(_marketId).active = _active;
    emit MarketActiveUpdated(_marketId, _active);
  }

  function setFeeBps(uint256 _feeBps) external onlyDirectAdmin {
    if (_feeBps > MAX_FEE_BPS) revert InvalidValue();
    emit FeeBpsUpdated(feeBps, _feeBps);
    feeBps = _feeBps;
  }

  function setPostWindow(uint256 _postWindow) external onlyDirectAdmin {
    if (_postWindow < MIN_POST_WINDOW || _postWindow > MAX_POST_WINDOW) revert InvalidValue();
    emit PostWindowUpdated(postWindow, _postWindow);
    postWindow = _postWindow;
  }

  /// @dev Capped at a minute so the shortest market (one minute) always has an open window.
  function setBetLockSeconds(uint256 _seconds) external onlyDirectAdmin {
    if (_seconds > 1 minutes) revert InvalidValue();
    emit BetLockUpdated(betLockSeconds, _seconds);
    betLockSeconds = _seconds;
  }

  /// @notice Withdraws only the fee ledger; staked pools are never reachable.
  function withdrawFees(address _receiver) external onlyDirectAdmin nonReentrant {
    if (_receiver == address(0)) revert InvalidAddress();
    uint256 amount = accruedFees;
    if (amount == 0) revert NothingToClaim();
    accruedFees = 0;

    (bool success, ) = _receiver.call{ value: amount }("");
    if (!success) revert TransferFailed();

    emit FeesWithdrawn(_receiver, amount);
  }

  function pause() external onlyDirectAdmin {
    _pause();
  }

  function unpause() external onlyDirectAdmin {
    _unpause();
  }

  function setTrustedForwarder(address _forwarder, bool _trusted) external onlyDirectAdmin {
    if (_forwarder == address(0)) revert InvalidAddress();
    trustedForwarders[_forwarder] = _trusted;
    emit TrustedForwarderUpdated(_forwarder, _trusted);
  }

  function setHupContract(address _hupAddress) external onlyDirectAdmin {
    if (_hupAddress == address(0)) revert InvalidAddress();
    hupContract = IHup(_hupAddress);
    emit HupContractUpdated(_hupAddress);
  }

  function grantRole(bytes32 role, address account) public override {
    if (!hasRole(getRoleAdmin(role), msg.sender)) revert Unauthorized();
    _grantRole(role, account);
  }

  function revokeRole(bytes32 role, address account) public override {
    if (!hasRole(getRoleAdmin(role), msg.sender)) revert Unauthorized();
    _revokeRole(role, account);
  }

  function renounceRole(bytes32 role, address callerConfirmation) public override {
    if (callerConfirmation != msg.sender) revert Unauthorized();
    _revokeRole(role, callerConfirmation);
  }

  // --- Views ---

  function version() external pure returns (string memory) {
    return "2.0.0";
  }

  function getMarket(uint256 _marketId) external view returns (Market memory) {
    return _markets[_marketId];
  }

  /// @notice The round running now; bets go to currentEpoch + 1.
  function currentEpoch(uint256 _marketId) external view returns (uint256) {
    return block.timestamp / _market(_marketId).duration;
  }

  function getRound(uint256 _marketId, uint256 _epoch) public view returns (RoundView memory view_) {
    Market storage market = _market(_marketId);
    Round storage round = _rounds[_marketId][_epoch];

    view_.epoch = _epoch;
    view_.startsAt = _epoch * market.duration;
    view_.endsAt = view_.startsAt + market.duration;
    view_.upPool = round.upPool;
    view_.downPool = round.downPool;
    view_.openPrice = boundaryPrice[_marketId][_epoch];
    view_.closePrice = boundaryPrice[_marketId][_epoch + 1];
    view_.feeBps = round.upPool + round.downPool == 0 ? feeBps : round.feeBps;
    view_.status = _status(_marketId, market, _epoch);
  }

  /// @notice `_count` consecutive rounds starting at `_fromEpoch`, for history strips.
  function getRounds(uint256 _marketId, uint256 _fromEpoch, uint256 _count) external view returns (RoundView[] memory rounds) {
    if (_count > MAX_ROUNDS_PER_READ) revert InvalidValue();
    rounds = new RoundView[](_count);
    for (uint256 i = 0; i < _count; i++) {
      rounds[i] = getRound(_marketId, _fromEpoch + i);
    }
  }

  function getPosition(uint256 _marketId, uint256 _epoch, address _account) external view returns (Position memory) {
    return _positions[_marketId][_epoch][_account];
  }

  function userEpochCount(uint256 _marketId, address _account) external view returns (uint256) {
    return _userEpochs[_marketId][_account].length;
  }

  function getUserEpochs(uint256 _marketId, address _account, uint256 _offset, uint256 _limit) external view returns (uint256[] memory epochs) {
    uint256[] storage all = _userEpochs[_marketId][_account];
    if (_offset >= all.length) return new uint256[](0);
    uint256 end = _offset + _limit > all.length ? all.length : _offset + _limit;
    epochs = new uint256[](end - _offset);
    for (uint256 i = _offset; i < end; i++) {
      epochs[i - _offset] = all[i];
    }
  }

  /// @notice What claim() would pay for these rounds right now.
  function claimable(uint256 _marketId, address _account, uint256[] calldata _epochs) external view returns (uint256 total) {
    Market storage market = _market(_marketId);
    for (uint256 i = 0; i < _epochs.length; i++) {
      Position storage position = _positions[_marketId][_epochs[i]][_account];
      if (position.claimed) continue;
      (uint256 amount, ) = _payoutOf(_marketId, market, _epochs[i], position);
      total += amount;
    }
  }

  function isTrustedForwarder(address forwarder) public view override returns (bool) {
    return trustedForwarders[forwarder];
  }

  // --- Internal ---

  function _market(uint256 _marketId) internal view returns (Market storage market) {
    market = _markets[_marketId];
    if (market.duration == 0) revert MarketNotFound();
  }

  function _setLimits(
    uint256 _marketId,
    Market storage _m,
    uint256 _minBet,
    uint256 _maxWalletBet,
    uint256 _maxRoundPool,
    uint256 _maxMoveBps
  ) internal {
    if (_minBet > type(uint128).max || _maxWalletBet > type(uint128).max || _maxRoundPool > type(uint128).max) revert InvalidValue();
    if (_maxWalletBet != 0 && _maxWalletBet < _minBet) revert InvalidValue();
    if (_maxRoundPool != 0 && _maxRoundPool < _minBet) revert InvalidValue();
    if (_maxMoveBps > FEE_DENOMINATOR) revert InvalidValue();

    _m.minBet = uint128(_minBet);
    _m.maxWalletBet = uint128(_maxWalletBet);
    _m.maxRoundPool = uint128(_maxRoundPool);
    _m.maxMoveBps = uint16(_maxMoveBps);

    emit MarketLimitsUpdated(_marketId, _minBet, _maxWalletBet, _maxRoundPool, _maxMoveBps);
  }

  /// @dev Returns 0 when stored, otherwise the PriceRejected reason.
  function _postPrice(uint256 _marketId, uint256 _epoch, uint256 _price) internal returns (uint8) {
    Market storage market = _markets[_marketId];
    if (market.duration == 0) return REJECT_UNKNOWN_MARKET;
    if (_epoch < market.firstEpoch) return REJECT_BEFORE_MARKET;
    if (_price == 0) return REJECT_ZERO_PRICE;
    if (boundaryPrice[_marketId][_epoch] != 0) return REJECT_ALREADY_POSTED;

    uint256 boundaryAt = _epoch * market.duration;
    if (block.timestamp < boundaryAt) return REJECT_TOO_EARLY;
    if (block.timestamp > boundaryAt + postWindow) return REJECT_TOO_LATE;
    // No refund check needed: a round that paid a refund is refundLocked, and _status reads that
    // before any price, so a late price can no longer settle it.

    uint256 previous = boundaryPrice[_marketId][_epoch - 1];
    if (previous != 0 && market.maxMoveBps != 0) {
      uint256 move = _price > previous ? _price - previous : previous - _price;
      if (move * FEE_DENOMINATOR > previous * market.maxMoveBps) return REJECT_MOVE_TOO_LARGE;
    }

    boundaryPrice[_marketId][_epoch] = _price;
    return 0;
  }

  function _status(uint256 _marketId, Market storage _m, uint256 _epoch) internal view returns (RoundStatus) {
    uint256 startsAt = _epoch * _m.duration;
    if (block.timestamp < startsAt) return RoundStatus.Pending;

    Round storage round = _rounds[_marketId][_epoch];
    if (round.refundLocked) return RoundStatus.Refunding;
    // Betting closed before the start, so an empty side stays empty
    if (round.upPool == 0 || round.downPool == 0) return RoundStatus.Refunding;

    uint256 openPrice = boundaryPrice[_marketId][_epoch];
    uint256 closePrice = boundaryPrice[_marketId][_epoch + 1];
    // Checked before any timeout, so a settled round can never flip to refunding later
    if (openPrice != 0 && closePrice != 0) return RoundStatus.Settled;

    if (openPrice == 0 && block.timestamp > startsAt + postWindow) return RoundStatus.Refunding;
    if (closePrice == 0 && block.timestamp > startsAt + _m.duration + postWindow) return RoundStatus.Refunding;
    return RoundStatus.Live;
  }

  /// @dev What a position is owed now, and whether that is a refund. Zero while still running or lost.
  function _payoutOf(uint256 _marketId, Market storage _m, uint256 _epoch, Position storage _p) internal view returns (uint256 amount, bool refund) {
    uint256 stake = uint256(_p.up) + _p.down;
    if (stake == 0) return (0, false);

    RoundStatus status = _status(_marketId, _m, _epoch);
    if (status == RoundStatus.Refunding) return (stake, true);
    if (status != RoundStatus.Settled) return (0, false);

    Round storage round = _rounds[_marketId][_epoch];
    bool upWon = boundaryPrice[_marketId][_epoch + 1] >= boundaryPrice[_marketId][_epoch];
    uint256 winningStake = upWon ? _p.up : _p.down;
    if (winningStake == 0) return (0, false);

    uint256 pot = uint256(round.upPool) + round.downPool;
    uint256 distributable = pot - (pot * round.feeBps) / FEE_DENOMINATOR;
    amount = (winningStake * distributable) / (upWon ? round.upPool : round.downPool);
  }

  /// @dev Marks one round claimed and returns what it pays; 0 (and untouched) while still running.
  function _claimRound(uint256 _marketId, Market storage _m, uint256 _epoch, address _account) internal returns (uint256) {
    Position storage position = _positions[_marketId][_epoch][_account];
    if (position.claimed || uint256(position.up) + position.down == 0) return 0;

    RoundStatus status = _status(_marketId, _m, _epoch);
    if (status != RoundStatus.Settled && status != RoundStatus.Refunding) return 0;

    (uint256 amount, bool refund) = _payoutOf(_marketId, _m, _epoch, position);
    position.claimed = true;

    Round storage round = _rounds[_marketId][_epoch];
    if (refund) {
      round.refundLocked = true;
    } else if (!round.feeAccrued) {
      round.feeAccrued = true;
      uint256 pot = uint256(round.upPool) + round.downPool;
      accruedFees += (pot * round.feeBps) / FEE_DENOMINATOR;
    }

    if (amount != 0) emit Claimed(_marketId, _epoch, _account, amount, refund);
    return amount;
  }

  /// @dev The wallet acting: the sender, or the primary wallet whose live burner session sent it.
  function _resolveActor(address _owner) internal view returns (address) {
    address sender = _msgSender();
    if (sender == address(0)) revert InvalidAddress();
    if (_owner == address(0) || _owner == sender) return sender;

    (address burnerKey, uint256 expiresAt) = hupContract.userSessions(_owner);
    if (burnerKey != sender) revert Unauthorized();
    if (block.timestamp >= expiresAt) revert SessionExpired();
    return _owner;
  }

  function _msgSender() internal view override(Context, ERC2771Context) returns (address) {
    return ERC2771Context._msgSender();
  }

  function _msgData() internal view override(Context, ERC2771Context) returns (bytes calldata) {
    return ERC2771Context._msgData();
  }

  function _contextSuffixLength() internal view override(Context, ERC2771Context) returns (uint256) {
    return ERC2771Context._contextSuffixLength();
  }

  /// @dev Stakes only enter through placeBet; a plain transfer is a mistake, so refuse it.
  receive() external payable {
    revert UnexpectedNativePayment();
  }
}
