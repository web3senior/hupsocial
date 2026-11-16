// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { HupStockRouter } from "../../v2/Extensions/HupStockRouter.sol";

/**
 * @dev Checks HupStockRouter against live Aerodrome pools without deploying anything: sent as the
 *      data of a read-only eth_call with no `to`, the constructor deploys a router inside that
 *      simulation, asks it for a quote and returns (amountOut, fee) as its result. Test tooling
 *      only; never deployed.
 */
contract StockRouterProbe {
  constructor(address factory, address[] memory tokens, int24[] memory tickSpacings, uint256 amountIn, address feeToken) {
    address[] memory feeTokens = new address[](1);
    feeTokens[0] = feeToken;
    HupStockRouter router = new HupStockRouter(factory, address(this), address(this), 25, feeTokens);
    (uint256 amountOut, uint256 fee) = router.quoteExactIn(tokens, tickSpacings, amountIn);
    bytes memory result = abi.encode(amountOut, fee);
    assembly {
      return(add(result, 32), mload(result))
    }
  }
}
