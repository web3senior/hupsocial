// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import {BaseERC20} from "@chainlink/contracts-ccip/contracts/tokens/BaseERC20.sol";
import {CrossChainToken} from "@chainlink/contracts-ccip/contracts/tokens/CrossChainToken.sol";
import {ITokenAdminRegistry} from "@chainlink/contracts-ccip/contracts/interfaces/ITokenAdminRegistry.sol";
import {TokenPool} from "@chainlink/contracts-ccip/contracts/pools/TokenPool.sol";
import {RateLimiter} from "@chainlink/contracts-ccip/contracts/libraries/RateLimiter.sol";
import {RegistryModuleOwnerCustom} from
  "@chainlink/contracts-ccip/contracts/tokenAdminRegistry/RegistryModuleOwnerCustom.sol";

import "./HupLaunchpadCell.sol";

/**
 * @title Hup Launchpad CCIP
 * @author Hup Labs
 * @notice Puts one launch's coin on Chainlink CCIP: Chainlink's own CrossChainToken and
 *         BurnMintTokenPool, both deployed from their published 2.0.0 creation code unchanged,
 *         registered through Chainlink's self-serve registry and connected to every other chain.
 * @dev An external library: the factory delegatecalls it, so every call here is made as the
 *      factory, which keeps the factory under the 24KB code size limit. Only Chainlink's functions
 *      are used; the library decides the arguments, never the behaviour.
 *
 *      The token is minted on this chain to the factory, capped at the launch's worldwide supply,
 *      and has no usable admin: its default admin is the dead address, and the factory grants
 *      the pool the mint and burn roles and then renounces the only role that could change them.
 *      So the pool, and only for CCIP, can ever mint or burn. The factory is the token's CCIP
 *      admin, claims the registry role with it and registers the pool. The cell owns the pool and
 *      sets its lanes, rate limits and fast finality inside the launch; nobody can change them
 *      afterwards.
 * @custom:version 1.0.0
 * @custom:chain multichain
 * @custom:website https://hup.social
 * @custom:security-contact security@hup.social
 * @custom:emoji 🔗
 */
library HupLaunchpadCcip {
  // --- Storage ---

  uint256 private constant BPS = 10_000;

  /// @dev The token's default admin, which nobody controls.
  address private constant DEAD = 0x000000000000000000000000000000000000dEaD;

  /// @notice What wiring one launch takes from the factory.
  struct Wiring {
    address tokenCode;
    address poolCode;
    address rmnProxy;
    address ccipRouter;
    address registryModule;
    address tokenAdminRegistry;
    uint16 rateLimitBps;
    uint16 fastRateLimitBps;
    uint32 rateLimitRefillSeconds;
    bytes4 allowedFinality;
  }

  // --- Events ---
  // None: the factory's Launched event covers the launch.

  error AddressMismatch(address expected, address actual);

  // --- Modifiers ---
  // None: only reachable by delegatecall from the factory's launch.

  // --- Logic ---

  /**
   * @notice Deploys the coin and its pool through the cell, then registers and connects them.
   * @param _cell This launch's cell: its first CREATE is the token, its second the pool.
   * @param _wiring The factory's CCIP settings.
   * @param _remoteSelectors The coin's other chains: its pool is connected to these alone.
   * @param _localSupply This chain's market supply, minted to the factory.
   * @param _totalSupply The launch's worldwide supply: the token's cap, and the rate limits' base.
   */
  function deploy(
    HupLaunchpadCell _cell,
    Wiring memory _wiring,
    uint64[] memory _remoteSelectors,
    string memory _name,
    string memory _symbol,
    uint256 _localSupply,
    uint256 _totalSupply
  ) external returns (address token, address pool) {
    token = _cell.create(
      abi.encodePacked(
        _storedCode(_wiring.tokenCode),
        abi.encode(
          BaseERC20.ConstructorParams({
            name: _name,
            symbol: _symbol,
            maxSupply: _totalSupply,
            preMint: _localSupply,
            preMintRecipient: address(this),
            decimals: 18,
            ccipAdmin: address(this)
          }),
          address(this),
          DEAD
        )
      )
    );
    _expect(_createAddress(address(_cell), 1), token);

    pool = _cell.create(
      abi.encodePacked(
        _storedCode(_wiring.poolCode), abi.encode(token, uint8(18), address(0), _wiring.rmnProxy, _wiring.ccipRouter)
      )
    );
    _expect(_createAddress(address(_cell), 2), pool);

    // The pool becomes the only minter and burner, for good
    CrossChainToken(token).grantMintAndBurnRoles(pool);
    CrossChainToken(token).renounceRole(CrossChainToken(token).BURN_MINT_ADMIN_ROLE(), address(this));

    RegistryModuleOwnerCustom(_wiring.registryModule).registerAdminViaGetCCIPAdmin(token);
    ITokenAdminRegistry(_wiring.tokenAdminRegistry).acceptAdminRole(token);
    ITokenAdminRegistry(_wiring.tokenAdminRegistry).setPool(token, pool);

    _connect(_cell, _wiring, _remoteSelectors, token, pool, _totalSupply);
  }

  /// @dev Opens a lane to the same token and pool addresses on every other chain, with a standard
  ///      bucket and a smaller fast-transfer bucket each way, and the allowed fast finality.
  function _connect(
    HupLaunchpadCell _cell,
    Wiring memory _wiring,
    uint64[] memory _remoteSelectors,
    address _token,
    address _pool,
    uint256 _totalSupply
  ) private {
    uint256 count = _remoteSelectors.length;
    (RateLimiter.Config memory outbound, RateLimiter.Config memory inbound) =
      _buckets(_totalSupply, _wiring.rateLimitBps, _wiring.rateLimitRefillSeconds);
    (RateLimiter.Config memory fastOutbound, RateLimiter.Config memory fastInbound) =
      _buckets(_totalSupply, _wiring.fastRateLimitBps, _wiring.rateLimitRefillSeconds);

    TokenPool.ChainUpdate[] memory updates = new TokenPool.ChainUpdate[](count);
    TokenPool.RateLimitConfigArgs[] memory fast = new TokenPool.RateLimitConfigArgs[](count);
    for (uint256 i = 0; i < count; i++) {
      bytes[] memory remotePools = new bytes[](1);
      remotePools[0] = abi.encode(_pool);
      updates[i] = TokenPool.ChainUpdate({
        remoteChainSelector: _remoteSelectors[i],
        remotePoolAddresses: remotePools,
        remoteTokenAddress: abi.encode(_token),
        outboundRateLimiterConfig: outbound,
        inboundRateLimiterConfig: inbound
      });
      fast[i] = TokenPool.RateLimitConfigArgs({
        remoteChainSelector: _remoteSelectors[i],
        fastFinality: true,
        outboundRateLimiterConfig: fastOutbound,
        inboundRateLimiterConfig: fastInbound
      });
    }

    _cell.call(_pool, abi.encodeCall(TokenPool.applyChainUpdates, (new uint64[](0), updates)));
    _cell.call(_pool, abi.encodeCall(TokenPool.setRateLimitConfig, (fast)));
    _cell.call(_pool, abi.encodeCall(TokenPool.setAllowedFinalityConfig, (_wiring.allowedFinality)));
  }

  /// @dev One bucket each way: `bps` of the worldwide supply, refilled over `refill` seconds, the
  ///      receiving side 10% larger, as Chainlink recommends.
  function _buckets(uint256 _totalSupply, uint16 _bps, uint32 _refill)
    private
    pure
    returns (RateLimiter.Config memory outbound, RateLimiter.Config memory inbound)
  {
    uint128 capacity = uint128((_totalSupply * _bps) / BPS);
    uint128 rate = uint128(capacity / _refill);
    outbound = RateLimiter.Config({isEnabled: true, capacity: capacity, rate: rate});
    inbound = RateLimiter.Config({isEnabled: true, capacity: (capacity * 11) / 10, rate: (rate * 11) / 10});
  }

  /// @dev Published creation code, which each code store holds after one leading zero byte.
  function _storedCode(address _store) private view returns (bytes memory code) {
    uint256 size = _store.code.length - 1;
    code = new bytes(size);
    assembly ("memory-safe") {
      extcodecopy(_store, add(code, 32), 1, size)
    }
  }

  function _expect(address _expected, address _actual) private pure {
    if (_actual != _expected) revert AddressMismatch(_expected, _actual);
  }

  /// @dev CREATE address for a deployer with a nonce below 128.
  function _createAddress(address _deployer, uint8 _nonce) private pure returns (address) {
    return address(uint160(uint256(keccak256(abi.encodePacked(hex"d694", _deployer, bytes1(_nonce))))));
  }
}
