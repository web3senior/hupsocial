# Published CCIP artifacts

Both are copied unchanged from `@chainlink/contracts-ccip@2.0.0` on npm (`bytecode/v2_0_0/` and `abi/v2_0_0/`). They are published builds, not recompiled locally, and are deployed exactly as published.

- `burn_mint_token_pool`: BurnMintTokenPool 2.0.0, every coin's CCIP pool. Copied October 25, 2026. On October 28, 2026 it was checked byte for byte against the unpacked package.
- `cross_chain_token`: CrossChainToken 2.0.0, every coin. Copied October 28, 2026.

`HupLaunchpad.sol` pins each one's code-store hash (`POOL_CODE_CODEHASH`, `TOKEN_CODE_CODEHASH`), and `scripts/launchpad-contracts.mjs` refuses to export if the pin and the file here disagree.

`npm pack @chainlink/contracts-ccip@2.0.0` retrieves the original release. The license and its additional use grants are included. `CrossChainToken.sol` itself is MIT. The pool falls under the grant for operating token pools for CCIP.
