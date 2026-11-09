// SPDX-License-Identifier: MIT
pragma solidity ^0.8.36;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title Test Stock
 * @author Hup Labs
 * @notice A testnet stand-in for a tokenized stock, so stock-paired launches can be tried on Base
 *         Sepolia and Arbitrum Sepolia, where no issuer lists equities. Never deploy it on a
 *         mainnet: anyone may mint.
 * @dev Shaped like the equities the launchpad accepts: 8 decimals as Coinbase's B20 tokens, a
 *      fixed `balanceOf`, and corporate actions exposed through a WAD `multiplier()` that never
 *      touches a balance (here always 1e18). A token whose balance moves on its own cannot sit
 *      under a locked Uniswap position, which is why rebasing equities are kept out of the app.
 * @custom:version 1.0.0
 * @custom:chain multichain
 */
contract TestStock is ERC20 {
  // --- Storage ---

  /// @notice What one faucet call mints: 100 shares.
  uint256 public constant FAUCET_AMOUNT = 100e8;

  /// @notice The ticker of the real company this stands in for, which the app prices it as.
  string public ticker;

  // --- Logic ---

  constructor(string memory _name, string memory _symbol, string memory _ticker) ERC20(_name, _symbol) {
    ticker = _ticker;
  }

  function decimals() public pure override returns (uint8) {
    return 8;
  }

  /// @notice Corporate-action multiplier in WAD, read the way Coinbase's B20 tokens expose it.
  function multiplier() external pure returns (uint256) {
    return 1e18;
  }

  /// @notice Mints FAUCET_AMOUNT to the caller, an EOA or a smart contract account alike.
  function faucet() external {
    _mint(msg.sender, FAUCET_AMOUNT);
  }
}
