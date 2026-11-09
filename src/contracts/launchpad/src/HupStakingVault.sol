// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import "./IHupStakingVault.sol";

/**
 * @title Hup Staking Vault
 * @author Hup Labs
 * @notice Holders stake one token and share whatever rewards reach the vault: native coin and the
 *         ERC20s it was made for, from any source. A Hup launchpad coin's creator points their fee
 *         share here, and the coin's trading fees flow to its stakers. Stake and unstake any time;
 *         nobody can touch a stake but its owner.
 * @dev Uses IHupStakingVault for its struct, events and errors. Made by HupStakingVaultFactory, one per
 *      token, reward period and currency list. Rewards are noticed by `sync`, which anyone may
 *      call (and every stake, unstake and claim calls first): whatever the vault holds beyond what
 *      it already owes starts streaming out evenly over the reward period, the Synthetix
 *      StakingRewards accounting, so staking just before rewards arrive and leaving right after
 *      earns almost nothing. An arrival never slows a stream already running, so nobody can delay
 *      rewards by trickling dust in. What streams while nobody is staked is carried into the next stream.
 *      When the staked token is also a reward currency, staked principal is never counted as
 *      reward. No admin, no fee, no pause. Smart contract accounts are paid with `.call`.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🥩
 */
contract HupStakingVault is IHupStakingVault, ReentrancyGuard {
  using SafeERC20 for IERC20;

  // --- Storage ---

  /// @dev Rewards are counted scaled by this, and every remainder is kept: a stream divided among
  ///      many staked tokens, or updated every second, still pays out in full.
  uint256 private constant PRECISION = 1e27;

  /// @dev Arrivals above this are ignored: no real token reaches it, and scaling one by PRECISION
  ///      would overflow and revert every sync.
  uint256 private constant MAX_ARRIVAL = type(uint128).max;

  /// @dev Gas a reward token's balanceOf may use: far above any real token's, low enough that a
  ///      token burning all it is given cannot starve the rest of the call.
  uint256 private constant BALANCE_GAS = 100_000;

  /// @notice The token staked here.
  IERC20 public immutable token;

  /// @notice How long each arrival of rewards takes to stream out.
  uint32 public immutable rewardPeriod;

  address[] internal _rewardCurrencies;

  /// @notice Staked tokens, per account and in all.
  mapping(address => uint256) public stakedOf;
  uint256 public totalStaked;

  /// @notice Each reward currency's stream, and what the vault still owes in it.
  mapping(address => Stream) public streams;
  mapping(address => uint256) public reserved;

  /// @notice Per currency and account: reward per staked token already counted, and reward owed
  ///         scaled by 1e27 (claims pay whole units and keep the rest owed).
  mapping(address => mapping(address => uint256)) public paidPerToken;
  mapping(address => mapping(address => uint256)) public owed;

  // --- Events ---
  // Declared in IHupStakingVault, with the struct and errors.

  // --- Modifiers ---
  // None beyond ReentrancyGuard's nonReentrant: there is no admin to guard.

  /// @param _token The token staked.
  /// @param _rewardPeriod How long each arrival of rewards streams out, in seconds.
  /// @param _currencies The reward currencies: address(0) for the native coin, or ERC20s.
  constructor(address _token, uint32 _rewardPeriod, address[] memory _currencies) {
    token = IERC20(_token);
    rewardPeriod = _rewardPeriod;
    _rewardCurrencies = _currencies;
  }

  /// @notice Native rewards arrive as plain transfers.
  receive() external payable {}

  // --- Logic ---

  /// @notice Starts streaming whatever rewards arrived since the last look. Anyone may call.
  /// @dev Guarded: reentered from a staked token's transfer hook mid-stake, it would count the
  ///      incoming stake as reward before totalStaked records it.
  function sync() external nonReentrant {
    _sync();
  }

  /// @dev A reward token that reverts, returns nothing, burns its gas allowance or reports an
  ///      absurd balance is skipped, so one broken reward token never blocks the others.
  function _sync() internal {
    for (uint256 i = 0; i < _rewardCurrencies.length; i++) {
      _syncOne(_rewardCurrencies[i]);
    }
  }

  /// @dev Starts streaming what arrived in one currency since the last look.
  function _syncOne(address _currency) internal {
    uint256 held;
    if (_currency == address(0)) {
      held = address(this).balance;
    } else {
      bool ok;
      (ok, held) = _balanceOf(_currency);
      if (!ok) return;
    }
    uint256 kept = reserved[_currency] + (_currency == address(token) ? totalStaked : 0);
    if (held > kept && held - kept <= MAX_ARRIVAL) {
      uint256 arrived = held - kept;
      reserved[_currency] += arrived;
      _restream(_currency, arrived);
    }
  }

  /// @dev The vault's balance of an ERC20, read with at most BALANCE_GAS and at most one word of
  ///      return data copied, so a hostile token can neither drain the caller's gas nor bloat its
  ///      memory. The caller must hold enough gas to forward the whole allowance (63/64 rule), or
  ///      a caller could make an honest token look broken and skip its arrivals on purpose.
  function _balanceOf(address _currency) internal view returns (bool ok, uint256 held) {
    if (gasleft() < (BALANCE_GAS * 64) / 63 + 5_000) revert InsufficientGas();
    bytes memory data = abi.encodeCall(IERC20.balanceOf, (address(this)));
    uint256 gasAllowance = BALANCE_GAS;
    assembly ("memory-safe") {
      ok := staticcall(gasAllowance, _currency, add(data, 0x20), mload(data), 0x00, 0x20)
      ok := and(ok, gt(returndatasize(), 0x1f))
      held := mload(0x00)
    }
  }

  /// @notice Stakes tokens. Rewards start accruing at once.
  function stake(uint256 _amount) external nonReentrant {
    if (_amount == 0) revert InvalidAmount();
    _sync();
    _settle(msg.sender);

    bool wasEmpty = totalStaked == 0;
    // Counted as received, so a token that takes a fee on transfer is credited what arrived
    uint256 before = token.balanceOf(address(this));
    token.safeTransferFrom(msg.sender, address(this), _amount);
    uint256 received = token.balanceOf(address(this)) - before;
    stakedOf[msg.sender] += received;
    totalStaked += received;

    // Rewards that streamed while nobody staked start again for the first staker
    if (wasEmpty) {
      for (uint256 i = 0; i < _rewardCurrencies.length; i++) {
        if (streams[_rewardCurrencies[i]].carry > 0) _restream(_rewardCurrencies[i], 0);
      }
    }

    emit Staked(msg.sender, received);
  }

  /// @notice Takes back staked tokens. Rewards earned so far stay owed.
  /// @dev Never calls a reward token, so no reward currency can hold a stake in: rewards that
  ///      arrived since the last sync are not lost, they start streaming at the next one (when the
  ///      staked token is also a reward, its balance and totalStaked fall by the same amount).
  function unstake(uint256 _amount) public nonReentrant {
    if (_amount == 0 || _amount > stakedOf[msg.sender]) revert InvalidAmount();
    _settle(msg.sender);

    stakedOf[msg.sender] -= _amount;
    totalStaked -= _amount;
    token.safeTransfer(msg.sender, _amount);

    emit Unstaked(msg.sender, _amount);
  }

  /// @notice Pays everything the caller has earned, in every reward currency.
  function claim() public nonReentrant {
    _sync();
    _settle(msg.sender);
    for (uint256 i = 0; i < _rewardCurrencies.length; i++) {
      _payOwed(_rewardCurrencies[i]);
    }
  }

  /// @notice Pays what the caller has earned in one currency: a paused, blocklisting or hostile
  ///         reward token cannot hold up the others, since only this currency is synced and paid.
  function claimCurrency(address _currency) external nonReentrant {
    if (!_isRewardCurrency(_currency)) revert UnknownCurrency();
    _syncOne(_currency);
    _settle(msg.sender);
    _payOwed(_currency);
  }

  /// @notice Unstakes everything and claims every reward.
  function exit() external {
    uint256 staked = stakedOf[msg.sender];
    if (staked > 0) unstake(staked);
    claim();
  }

  function rewardCurrencies() external view returns (address[] memory) {
    return _rewardCurrencies;
  }

  /// @notice What an account could claim in one currency, counting only rewards already synced.
  function earned(address _currency, address _account) external view returns (uint256) {
    Stream memory stream = streams[_currency];
    uint256 perToken = stream.perToken;
    uint256 until = _until(stream);
    if (totalStaked > 0 && until > stream.lastUpdate) perToken += ((until - stream.lastUpdate) * stream.rate + stream.dust) / totalStaked;
    return (owed[_currency][_account] + stakedOf[_account] * (perToken - paidPerToken[_currency][_account])) / PRECISION;
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /// @dev Starts a fresh stream of `_amount` plus whatever was still streaming or carried. A live
  ///      stream never slows: an arrival too small to keep its rate over a whole period joins it at
  ///      that rate and ends it a little later instead. Otherwise anyone could send one base unit
  ///      and sync, over and over, each time spreading what was left over a whole new period.
  function _restream(address _currency, uint256 _amount) internal {
    Stream storage stream = streams[_currency];
    _update(stream);

    // All scaled: the new arrival, what was carried, and what was still to stream
    uint256 total = _amount * PRECISION + stream.carry;
    stream.carry = 0;
    bool live = block.timestamp < stream.periodFinish;
    if (live) total += (stream.periodFinish - block.timestamp) * stream.rate;

    uint256 rate = total / rewardPeriod;
    uint256 duration = rewardPeriod;
    // What is left of a live stream alone covers at least a second at its rate, so duration >= 1
    if (live && rate < stream.rate) {
      rate = stream.rate;
      duration = total / rate;
    }
    stream.rate = rate;
    // What the rate cannot carry evenly is shared at the next update instead
    stream.dust += total - rate * duration;
    stream.lastUpdate = uint64(block.timestamp);
    stream.periodFinish = uint64(block.timestamp + duration);

    emit RewardAdded(_currency, _amount, stream.periodFinish);
  }

  /// @dev Brings a stream up to now: shared out per staked token, or carried while nobody stakes.
  function _update(Stream storage _stream) internal {
    uint256 until = _until(_stream);
    if (until > _stream.lastUpdate) {
      uint256 streamed = (until - _stream.lastUpdate) * _stream.rate;
      if (totalStaked == 0) {
        _stream.carry += streamed;
      } else {
        uint256 shared = streamed + _stream.dust;
        _stream.perToken += shared / totalStaked;
        _stream.dust = shared % totalStaked;
      }
      _stream.lastUpdate = uint64(until);
    }
  }

  /// @dev Books what an account earned in every currency up to now.
  function _settle(address _account) internal {
    uint256 staked = stakedOf[_account];
    for (uint256 i = 0; i < _rewardCurrencies.length; i++) {
      address currency = _rewardCurrencies[i];
      Stream storage stream = streams[currency];
      _update(stream);
      if (staked > 0) owed[currency][_account] += staked * (stream.perToken - paidPerToken[currency][_account]);
      paidPerToken[currency][_account] = stream.perToken;
    }
  }

  function _isRewardCurrency(address _currency) internal view returns (bool) {
    for (uint256 i = 0; i < _rewardCurrencies.length; i++) {
      if (_rewardCurrencies[i] == _currency) return true;
    }
    return false;
  }

  function _until(Stream memory _stream) internal view returns (uint256) {
    return block.timestamp < _stream.periodFinish ? block.timestamp : _stream.periodFinish;
  }

  /// @dev Pays the caller's whole units owed in one currency; the remainder stays owed.
  function _payOwed(address _currency) internal {
    uint256 amount = owed[_currency][msg.sender] / PRECISION;
    if (amount == 0) return;
    owed[_currency][msg.sender] -= amount * PRECISION;
    reserved[_currency] -= amount;
    _pay(_currency, msg.sender, amount);
    emit RewardPaid(_currency, msg.sender, amount);
  }

  /// @dev Native value with all gas, so a smart contract account's receive logic runs.
  function _pay(address _currency, address _to, uint256 _amount) internal {
    if (_currency == address(0)) {
      (bool ok,) = _to.call{value: _amount}("");
      if (!ok) revert TransferFailed();
    } else {
      IERC20(_currency).safeTransfer(_to, _amount);
    }
  }
}
