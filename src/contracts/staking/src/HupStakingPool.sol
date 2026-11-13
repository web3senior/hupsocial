// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import "./IHupStakingPool.sol";

/// @dev The consensus deposit contract, the same interface as Ethereum's.
interface IDepositContract {
  function deposit(
    bytes calldata pubkey,
    bytes calldata withdrawal_credentials,
    bytes calldata signature,
    bytes32 deposit_data_root
  ) external payable;

  function get_deposit_root() external view returns (bytes32);
}

/**
 * @title Hup Staking Pool
 * @author Hup Labs
 * @notice Stake any amount of LYX. The pool gathers stakes into 32 LYX validators run by Hup, and
 *         the validators' rewards come back to the pool and are shared by every staker. Unstaking
 *         is paid at once while the pool holds free LYX, and from a first-come queue otherwise.
 * @dev Uses IHupStakingPool for its structs, events and errors.
 *
 *      Every validator is deposited with exactly 32 LYX and 0x01 withdrawal credentials naming
 *      this contract, so the chain itself sweeps whatever a validator holds above 32 LYX here, and
 *      an exit returns the 32. Nothing reports validator balances: the pool counts 32 LYX per
 *      active validator and whatever arrives. Arrivals do not run code, so `_sync` notices them
 *      as balance the books do not explain yet:
 *        - while validators are exiting, an arrival first repays their principal;
 *        - one arrival of 16 LYX or more beyond that is quarantined, since it is more likely an
 *          exit the operator has not marked than a reward, and counting principal as reward
 *          would count it twice;
 *        - the rest is reward, released to stakers over RELEASE_PERIOD, so staking just before a
 *          sweep lands and leaving right after earns almost nothing.
 *      The books always balance: totalPooled + queued + feesOwed + pending + quarantined
 *      == held + 32 LYX * activeValidators + exitingPrincipal.
 *
 *      A validator that returns less than 32 LYX leaves principal outstanding. Later rewards
 *      repay it before reaching stakers, or the owner writes it off at once with `reportLoss`.
 *
 *      Trust: the operator holds the validator keys, so it can be offline or be slashed, and it
 *      could deposit a key it has already registered elsewhere under other credentials; the
 *      deposit root check only stops that being raced in the mempool. Keep operator and owner
 *      Hup's own multisigs. Stakers do not depend on the operator to leave: when the queue is not
 *      covered, anyone may ask the chain to exit a validator through this contract (EIP-7002).
 *      Smart contract accounts are paid with `.call`; identity is always msg.sender.
 * @custom:version 1.0.0
 * @custom:chain LUKSO
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🥩
 */
contract HupStakingPool is IHupStakingPool, Ownable2Step, ReentrancyGuard {
  // --- Storage ---

  /// @notice LUKSO's deposit contract, the same address on mainnet and testnet.
  IDepositContract public constant DEPOSIT_CONTRACT = IDepositContract(0xCAfe00000000000000000000000000000000CAfe);

  /// @notice The EIP-7002 system contract that takes exit requests from a validator's withdrawal address.
  address public constant EXIT_REQUESTS = 0x00000961Ef480Eb55e80D19ad83579A64c007002;

  uint256 public constant VALIDATOR_STAKE = 32 ether;

  /// @notice How long rewards that arrived take to reach stakers.
  uint256 public constant RELEASE_PERIOD = 3 days;

  /// @notice One arrival this large, beyond principal the pool expects back, is quarantined.
  uint256 public constant QUARANTINE_THRESHOLD = 16 ether;

  uint16 public constant MAX_FEE_BPS = 2000;

  /// @dev Shares that exist only in the price formula, so the first staker cannot inflate the
  ///      price of a share and round the next staker's shares away.
  uint256 private constant VIRTUAL_SHARES = 1e3;

  /// @notice Deposits validators and marks the ones leaving outside the pool's own requests.
  address public operator;

  address public feeRecipient;

  /// @notice The protocol's share of rewards, in basis points. Never taken from principal.
  uint16 public feeBps;

  bool public depositsPaused;

  /// @notice The most LYX stakers may hold in the pool. Stakes that would pass it revert;
  ///         rewards may carry the pool above it.
  uint256 public stakeCap;

  /// @notice Validators the pool counts 32 LYX for.
  uint32 public activeValidators;

  uint64 public lastRelease;

  /// @notice Shares, per account and in all. Not transferable.
  mapping(address => uint256) public sharesOf;
  uint256 public totalShares;

  /// @notice LYX that belongs to stakers: stakes plus released rewards, less unstakes and losses.
  uint256 public totalPooled;

  /// @notice The contract's balance as last accounted.
  uint256 public held;

  /// @notice Rewards that arrived and are still being released.
  uint256 public pending;

  /// @notice Arrivals held back until the operator or owner classifies them.
  uint256 public quarantined;

  /// @notice Principal still expected back from validators that are exiting.
  uint256 public exitingPrincipal;

  /// @notice Protocol fees not yet claimed.
  uint256 public feesOwed;

  /// @notice Every LYX ever queued by an unstake, and every LYX paid to one.
  uint256 public requestedTotal;
  uint256 public paidOut;

  uint256 public nextWithdrawalId;
  mapping(uint256 => Withdrawal) public withdrawals;

  /// @notice A validator's status, by the keccak256 of its public key.
  mapping(bytes32 => ValidatorStatus) public validatorStatus;

  // --- Events ---
  // Declared in IHupStakingPool, with the structs and errors.

  // --- Modifiers ---

  modifier onlyOperator() {
    if (msg.sender != operator) revert NotOperator();
    _;
  }

  /// @param _owner Sets the operator, fee and fee recipient, pauses deposits, classifies quarantined arrivals.
  /// @param _operator Deposits validators.
  /// @param _feeRecipient Receives the protocol fee.
  /// @param _feeBps The protocol's share of rewards, at most MAX_FEE_BPS.
  /// @param _stakeCap The most LYX stakers may hold in the pool.
  constructor(address _owner, address _operator, address _feeRecipient, uint16 _feeBps, uint256 _stakeCap)
    Ownable(_owner)
  {
    if (_operator == address(0) || _feeRecipient == address(0) || _feeBps > MAX_FEE_BPS) revert InvalidConfig();
    operator = _operator;
    feeRecipient = _feeRecipient;
    feeBps = _feeBps;
    stakeCap = _stakeCap;
    lastRelease = uint64(block.timestamp);
  }

  /// @notice Priority fees and donations arrive as plain transfers and are shared as rewards.
  ///         Sending LYX here does not stake it: use `stake`.
  receive() external payable {}

  // --- Logic ---

  /// @notice Stakes the LYX sent. Rewards start accruing at once.
  function stake() external payable nonReentrant returns (uint256 shares) {
    if (depositsPaused) revert DepositsPaused();
    _sync(msg.value);
    if (totalPooled + msg.value > stakeCap) revert StakeCapExceeded();

    shares = (msg.value * (totalShares + VIRTUAL_SHARES)) / (totalPooled + 1);
    if (shares == 0) revert InvalidAmount();

    held += msg.value;
    totalPooled += msg.value;
    sharesOf[msg.sender] += shares;
    totalShares += shares;

    emit Staked(msg.sender, msg.value, shares);
  }

  /// @notice Burns shares for LYX at the current price. Paid at once when the pool holds enough
  ///         free LYX and nobody is queued ahead; otherwise queued, to `claim` later.
  /// @return withdrawalId The queued withdrawal.
  /// @return paid True when it was paid in this call.
  function unstake(uint256 _shares) external nonReentrant returns (uint256 withdrawalId, bool paid) {
    if (_shares == 0 || _shares > sharesOf[msg.sender]) revert InvalidAmount();
    _sync(0);

    uint256 amount = (_shares * (totalPooled + 1)) / (totalShares + VIRTUAL_SHARES);
    // After a loss the virtual shares can round the last staker's claim a hair above the pool
    if (amount > totalPooled) amount = totalPooled;
    if (amount == 0) revert InvalidAmount();

    sharesOf[msg.sender] -= _shares;
    totalShares -= _shares;
    totalPooled -= amount;
    requestedTotal += amount;
    // What rounding leaves behind when the last staker goes waits for the next one as a reward
    if (totalShares == 0 && totalPooled > 0) {
      pending += totalPooled;
      totalPooled = 0;
    }

    withdrawalId = nextWithdrawalId++;
    withdrawals[withdrawalId] = Withdrawal({owner: msg.sender, amount: amount, cumulativeEnd: requestedTotal});
    emit UnstakeRequested(msg.sender, withdrawalId, _shares, amount);

    if (_isClaimable(withdrawals[withdrawalId])) {
      _payWithdrawal(withdrawalId);
      paid = true;
    }
  }

  /// @notice Pays a queued withdrawal to its owner once the queue has reached it.
  function claim(uint256 _withdrawalId) external nonReentrant {
    _sync(0);
    Withdrawal memory withdrawal = withdrawals[_withdrawalId];
    if (withdrawal.owner != msg.sender) revert NotWithdrawalOwner();
    if (!_isClaimable(withdrawal)) revert NotClaimable();
    _payWithdrawal(_withdrawalId);
  }

  /// @notice Accounts for whatever arrived since the last look. Anyone may call.
  function sync() external nonReentrant {
    _sync(0);
  }

  /// @notice Deposits 32 LYX into each validator, with this contract as its withdrawal address.
  /// @dev Queued withdrawals and unclaimed fees are never spent on validators. Check every key's
  ///      deposit data offchain first: the deposit contract accepts a bad signature and the
  ///      chain then ignores the deposit, losing its 32 LYX for good.
  /// @param _expectedDepositRoot The deposit contract's root when the operator checked that none
  ///        of the keys was registered: the call reverts if any deposit landed since.
  function depositValidators(
    bytes[] calldata _pubkeys,
    bytes[] calldata _signatures,
    bytes32[] calldata _depositDataRoots,
    bytes32 _expectedDepositRoot
  ) external onlyOperator nonReentrant {
    uint256 count = _pubkeys.length;
    if (count == 0 || _signatures.length != count || _depositDataRoots.length != count) revert InvalidValidatorData();
    _sync(0);

    uint256 needed = count * VALIDATOR_STAKE;
    if (held < queued() + feesOwed + needed) revert InsufficientBuffer();
    if (DEPOSIT_CONTRACT.get_deposit_root() != _expectedDepositRoot) revert DepositRootChanged();

    held -= needed;
    activeValidators += uint32(count);

    bytes memory credentials = abi.encodePacked(bytes1(0x01), bytes11(0), address(this));
    for (uint256 i = 0; i < count; i++) {
      if (_pubkeys[i].length != 48 || _signatures[i].length != 96) revert InvalidValidatorData();
      bytes32 key = keccak256(_pubkeys[i]);
      if (validatorStatus[key] != ValidatorStatus.None) revert InvalidValidatorStatus();
      validatorStatus[key] = ValidatorStatus.Active;
      DEPOSIT_CONTRACT.deposit{value: VALIDATOR_STAKE}(_pubkeys[i], credentials, _signatures[i], _depositDataRoots[i]);
      emit ValidatorDeposited(_pubkeys[i]);
    }
  }

  /// @notice Asks the chain to exit one of the pool's validators, so its 32 LYX returns here.
  ///         The operator may always call; anyone else may while queued withdrawals are not
  ///         covered by the pool's LYX and the exits already under way. Send the chain's exit
  ///         fee (`exitFee`); anything above it is returned.
  /// @dev The chain drops a request for a validator that is not active yet or too young to
  ///      exit, without telling this contract, so a request for a validator already marked
  ///      exiting is simply sent again.
  function requestExit(bytes calldata _pubkey) external payable nonReentrant {
    _sync(msg.value);

    bytes32 key = keccak256(_pubkey);
    ValidatorStatus status = validatorStatus[key];
    if (status == ValidatorStatus.None) revert InvalidValidatorStatus();
    if (status == ValidatorStatus.Active) {
      if (msg.sender != operator && exitDeficit() == 0) revert ExitNotNeeded();
      _markExiting(key);
      emit ValidatorExiting(_pubkey, true);
    }

    uint256 fee = exitFee();
    if (msg.value < fee) revert InsufficientExitFee();
    (bool ok,) = EXIT_REQUESTS.call{value: fee}(abi.encodePacked(_pubkey, uint64(0)));
    if (!ok) revert ExitRequestFailed();

    if (msg.value > fee) {
      (bool refunded,) = msg.sender.call{value: msg.value - fee}("");
      if (!refunded) revert TransferFailed();
    }
  }

  /// @notice Marks validators that are leaving without the pool having asked: exited with their
  ///         own key, slashed, or ejected. Their principal is then expected back, not counted
  ///         as reward when it arrives. Call it before the exit pays out.
  function markExiting(bytes[] calldata _pubkeys) external onlyOperator nonReentrant {
    _sync(0);
    for (uint256 i = 0; i < _pubkeys.length; i++) {
      bytes32 key = keccak256(_pubkeys[i]);
      if (validatorStatus[key] != ValidatorStatus.Active) revert InvalidValidatorStatus();
      _markExiting(key);
      emit ValidatorExiting(_pubkeys[i], false);
    }
  }

  /// @notice Writes off principal an exited validator did not return, sharing the loss among
  ///         stakers now instead of letting later rewards repay it.
  function reportLoss(uint256 _amount) external onlyOwner nonReentrant {
    _sync(0);
    if (_amount == 0 || _amount > exitingPrincipal || _amount > totalPooled) revert InvalidAmount();
    exitingPrincipal -= _amount;
    totalPooled -= _amount;
    emit LossReported(_amount);
  }

  /// @notice Confirms a quarantined arrival was a reward or donation after all, and starts
  ///         releasing it to stakers.
  function releaseQuarantine(uint256 _amount) external onlyOwner nonReentrant {
    _sync(0);
    if (_amount == 0 || _amount > quarantined) revert InvalidAmount();
    quarantined -= _amount;
    pending += _amount;
    emit QuarantineReleased(_amount);
  }

  /// @notice Pays the protocol's unclaimed fees to the fee recipient. Anyone may call.
  /// @dev Queued withdrawals come first: fees are paid only from what the pool holds beyond them.
  function claimFees() external nonReentrant {
    _sync(0);
    uint256 owed = queued();
    uint256 free = held > owed ? held - owed : 0;
    uint256 amount = feesOwed < free ? feesOwed : free;
    if (amount == 0) revert InvalidAmount();
    feesOwed -= amount;
    _pay(feeRecipient, amount);
    emit FeesClaimed(feeRecipient, amount);
  }

  function setOperator(address _operator) external onlyOwner {
    if (_operator == address(0)) revert InvalidConfig();
    operator = _operator;
    emit OperatorChanged(_operator);
  }

  function setFeeRecipient(address _feeRecipient) external onlyOwner {
    if (_feeRecipient == address(0)) revert InvalidConfig();
    feeRecipient = _feeRecipient;
    emit FeeRecipientChanged(_feeRecipient);
  }

  /// @dev Rewards released so far are settled at the old fee first.
  function setFeeBps(uint16 _feeBps) external onlyOwner nonReentrant {
    if (_feeBps > MAX_FEE_BPS) revert InvalidConfig();
    _sync(0);
    feeBps = _feeBps;
    emit FeeChanged(_feeBps);
  }

  function setStakeCap(uint256 _stakeCap) external onlyOwner {
    stakeCap = _stakeCap;
    emit StakeCapChanged(_stakeCap);
  }

  /// @notice Stops new stakes. Unstaking, claiming and exits always stay open.
  function setDepositsPaused(bool _paused) external onlyOwner {
    depositsPaused = _paused;
    emit DepositsPausedChanged(_paused);
  }

  /// @notice LYX owed to unstakes that have not been paid yet.
  function queued() public view returns (uint256) {
    return requestedTotal - paidOut;
  }

  /// @notice Queued LYX covered neither by what the pool holds nor by exits already under way.
  ///         Above zero, anyone may `requestExit`.
  function exitDeficit() public view returns (uint256) {
    uint256 covered = held + exitingPrincipal;
    uint256 owed = queued();
    return owed > covered ? owed - covered : 0;
  }

  /// @notice The fee the chain charges for one exit request right now, in wei.
  function exitFee() public view returns (uint256 fee) {
    (bool ok, bytes memory data) = EXIT_REQUESTS.staticcall("");
    if (!ok || data.length != 32) revert ExitRequestFailed();
    fee = abi.decode(data, (uint256));
  }

  function isClaimable(uint256 _withdrawalId) external view returns (bool) {
    return _isClaimable(withdrawals[_withdrawalId]);
  }

  /// @notice What an account's shares are worth, counting only rewards already released.
  function assetsOf(address _account) external view returns (uint256) {
    return (sharesOf[_account] * (totalPooled + 1)) / (totalShares + VIRTUAL_SHARES);
  }

  function version() external pure returns (string memory) {
    return "1.0.0";
  }

  /// @dev Releases what streamed since the last look, then books new arrivals. `_incoming` is
  ///      value sent with the current call, already in the balance but not an arrival.
  function _sync(uint256 _incoming) internal {
    uint256 elapsed = block.timestamp - lastRelease;
    if (elapsed > 0) {
      lastRelease = uint64(block.timestamp);
      // While nobody is staked, rewards wait for the next staker instead of belonging to no one
      if (pending > 0 && totalShares > 0) {
        uint256 released = elapsed >= RELEASE_PERIOD ? pending : (pending * elapsed) / RELEASE_PERIOD;
        if (released > 0) {
          pending -= released;
          uint256 fee = (released * feeBps) / 10_000;
          feesOwed += fee;
          totalPooled += released - fee;
          emit RewardsReleased(released - fee, fee);
        }
      }
    }

    uint256 arrived = address(this).balance - _incoming - held;
    if (arrived == 0) return;
    held += arrived;

    uint256 principal = arrived < exitingPrincipal ? arrived : exitingPrincipal;
    exitingPrincipal -= principal;
    uint256 rest = arrived - principal;
    if (rest >= QUARANTINE_THRESHOLD) {
      quarantined += rest;
      emit ArrivalQuarantined(rest);
    } else {
      pending += rest;
    }
  }

  /// @dev Moves a validator from active to exiting. Whatever was quarantined repays its
  ///      principal first: that is the exit arriving before it was marked.
  function _markExiting(bytes32 _key) internal {
    validatorStatus[_key] = ValidatorStatus.Exiting;
    activeValidators -= 1;
    exitingPrincipal += VALIDATOR_STAKE;

    uint256 repaid = quarantined < exitingPrincipal ? quarantined : exitingPrincipal;
    quarantined -= repaid;
    exitingPrincipal -= repaid;
  }

  /// @dev First come, first paid: a withdrawal is claimable once everything queued up to and
  ///      including it is covered by what the pool holds. Withdrawals come before protocol fees,
  ///      and validators are only funded from what is left after both, so once claimable a
  ///      withdrawal stays claimable.
  function _isClaimable(Withdrawal memory _withdrawal) internal view returns (bool) {
    return _withdrawal.amount > 0 && _withdrawal.cumulativeEnd <= paidOut + held;
  }

  function _payWithdrawal(uint256 _withdrawalId) internal {
    Withdrawal memory withdrawal = withdrawals[_withdrawalId];
    delete withdrawals[_withdrawalId];
    paidOut += withdrawal.amount;
    _pay(withdrawal.owner, withdrawal.amount);
    emit WithdrawalClaimed(withdrawal.owner, _withdrawalId, withdrawal.amount);
  }

  /// @dev Native value with all gas, so a smart contract account's receive logic runs.
  function _pay(address _to, uint256 _amount) internal {
    held -= _amount;
    (bool ok,) = _to.call{value: _amount}("");
    if (!ok) revert TransferFailed();
  }
}
