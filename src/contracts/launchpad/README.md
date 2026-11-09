# Hup Launchpad contracts

These are the contracts behind `/launchpad`. A coin launches at the **same address on every launch chain**, with its own market on each, and Chainlink CCIP 2.0 burn and mint links the chains. The contracts were copied from `C:\xampp\htdocs\CCT` on 2026-10-28, and this folder is now the source of truth.

**Audited parts first.** Wherever Chainlink, Uniswap, CreateX or OpenZeppelin ship a contract or function, the launchpad uses theirs unchanged. Only the glue that none of them provides is ours.

| Contract | Whose | Role |
| --- | --- | --- |
| `CrossChainToken` 2.0.0 | Chainlink | Every coin, deployed from its published creation code. Each chain's token is capped at the launch's worldwide supply. Its default admin is the dead address, and only the coin's pool holds the mint and burn roles. |
| `BurnMintTokenPool` 2.0.0 | Chainlink | Every coin's CCIP pool, deployed from its published creation code. |
| CreateX | pcaversaccio (audited, already deployed) | Places the factory with CREATE3 at one address on every chain, even though its constructor arguments differ per chain. |
| PoolManager, PositionManager, Permit2, `LiquidityAmounts`, `TickMath` | Uniswap | The curve: a single-sided v4 range at the deployment's fee tier. |
| `HupLaunchpad` | Hup | The factory. Validates a launch and opens the market, all in one transaction. No admin, no pause, no fee setter. |
| `HupLaunchpadCcip` | Hup | External library the factory delegatecalls. It deploys Chainlink's token and pool, registers them through Chainlink's registry, and opens every lane. |
| `HupLaunchpadCell` | Hup | One per launch, CREATE2'd under a salt hashing the creator and every parameter. Its first CREATE is the token and its second the pool, so both match on every chain. It owns the pool and is used only inside the launch transaction. |
| `HupLaunchpadLocker` | Hup | Holds every curve position forever and splits each fee between the creator's recipient and the protocol recipient. |

Shared structs, events and errors live in `IHupLaunchpad` and `IHupLaunchpadLocker`. Chainlink's types (`TokenPool`, `RateLimiter`, `RegistryModuleOwnerCustom`, `ITokenAdminRegistry`) are imported from the package in `lib/` for their types only. No code of ours comes from them.

## Design in brief

- **Settings per deployment:** supply unit, fee tier and tick spacing, protocol share, opening-buy cap, launch window, CCIP rate limits and fast finality all come from the factory's constructor `Settings`. They're fixed once deployed. The app's copy is `LAUNCH_SETTINGS` in `src/config/launchpadChains.js`, and the address test checks that it matches the factory.
- **Pinned bytecode:** the token and pool code-store hashes stay constants, so a deployment can only use Chainlink's published builds.
- **Pairs:** each chain pairs with native ETH or any ERC20, chosen per chain. Every ETH-paired chain of a coin must carry the same opening value (each chain checks the whole table), so no chain can open cheaper and be bridged out of; ERC20 pairs can't be compared and stay the launcher's job. The app lists which ones (`src/config/launchpadStocks.js`): ETH only on testnets, issuers' stock tokens on mainnet. The Foundry suite tries stock pairs against `test/mocks/TestStock.sol`.
- **Curve:** single-sided from the opening price, with no migration, and the position locked forever.
- **Only the launch opens a pool:** Uniswap v4 lets anyone initialize a pool, even for a token that doesn't exist yet. A coin's address is public once one chain is live, so a pool opened first would block the launch on that chain for good. Every launch pool therefore names the factory as its hook. Its one hook function, `beforeInitialize`, lets in only the factory, and swaps and liquidity never call it. To make that possible, the factory's CreateX salt ends in a counter, found by search, that puts Uniswap's beforeInitialize flag (`0x2000`) in the factory address's low bits. The constructor checks it.
- **Supply:** split mode divides the supply unit by a share table (the only mode the app builds). Per-chain mode puts the whole unit on every market.
- **No launch tax, no presale.** The creator's opening buy is capped at a share of that chain's own market (`maxOpeningBuyBps`), so a chain with a small slice of the supply keeps a market. It must stay under 100% (the constructor checks), so the buy can never run out of curve and strand unspent input in the factory. There is deliberately no presale: a pot that buys first at the floor price would let a creator commit from many wallets and take far more than the opening-buy cap. The opening-buy cap only covers the buy inside `launch`: a creator who launches from a contract (or a Universal Profile's `executeBatch`) can keep buying through the router in the same transaction, so never present the cap as a limit on what the creator holds. An opening buy on a fee-taking pair does revert the launch (the PoolManager is settled short), so only list pairs that move whole amounts.
- **Creator fees:** the creator's share goes to a recipient they choose, any wallet or contract: a Hup staking vault, a Hup buyback vault, a Hup split, or anything else. They can repoint it until they call `lockFeeRecipient`, after which it never changes. Repointing collects first, so fees earned under the previous recipient stay theirs. A buyback vault's run never moves the price more than its impact limit and never spends more than the coin's locked curve alone absorbs inside that move: a price limit alone let an attacker push the price, add liquidity under it and sell the whole vault into it at the inflated price (2026-11-09 audit). Runs are two minutes apart (`RUN_INTERVAL`), and the factory keeps the impact limit at or under the pool fee times the protocol's fee share (20 bps at a 1% fee and a 20% share). A push costs the pool fee and each run made at the pushed price pays the pusher half the run's impact, so one run never pays for a push, not even for the creator, who gets 80% of the push's fees back; with one run a block and a 1% limit, a push held three blocks paid (2026-11-10 audit). A push still pays if it is held across more than ten runs, twenty minutes with the pusher's whole stake open to every holder's sell: keep vaults run regularly, so they never hold much. A staking vault's stream never slows while it runs, so nobody can delay rewards by trickling dust in and calling `sync`. Its `unstake` never calls a reward token, and `claimCurrency` claims one currency at a time, so a broken or paused reward token can't hold up stakes or the other rewards. The vaults (`src/HupStakingVaultFactory.sol` and `src/HupBuybackVaultFactory.sol`) live here beside the launchpad they serve, and are tested in `test/HupVaults.t.sol`. The launchpad never calls them: a creator points their fees at one like any other address.
- **Protocol fees:** each chain's locker credits the protocol share of every trading fee to the `protocolRecipient` the factory is built with (a Safe on a mainnet). It claims its own fees: `collect` (anyone), then `claim` for the pair asset, or `claimAsNative` to sell its launch-coin fees for the pair asset with a minimum out. The locker's `claimFor` refuses every address that has ever held the protocol claim, so a superseded fee splitter can't have funds pushed outside its accounting. Hand the claim on with `HupLaunchpadLocker.transferProtocolRecipient`. The $HUP fee splitter that used to sit here now lives in `../HUP token`.
- **Fixed for good:** lanes, rate limits and fast finality are set in the launch transaction, and nobody can change them afterwards. A chain can't be added to an existing coin; a new chain means a new factory label.
- **One launch window:** every coin's params carry a `launchBy` time, and it's part of the salt, so it's identical on every chain. `launch` reverts with `LaunchNotOpen` before `launchBy - launchWindowSeconds` (24 hours in the app) and with `LaunchClosed` after `launchBy`. So all of a coin's chains open within one window, near the same price. A chain still missing when the window closes can never launch at that coin's address.
- **Wallets:** both EOAs and Universal Profiles. Identity is always `msg.sender`, and value goes out with `.call`.

## The factory label

The factory's CreateX salt is `deployer ‖ 0x00 ‖ bytes7(keccak(label)) ‖ counter`, where the counter is the first one that gives a hook-flagged address. CreateX lets only that deployer use it, on any chain. The label (`SHARED.factoryLabel` in `src/config/launchpadChains.js`, currently `hup-launchpad-7`) is only a salt and never a release version: every contract is version 1.0.0. A new label gives a new factory address.

## Build and test

Forge and Anvil come from the pinned Windows binaries in `optionalDependencies`. On other systems, set `FORGE_BIN` / `ANVIL_BIN`.

```sh
pnpm launchpad:contracts     # clean forge build --sizes, link the library, export src/abis/launchpad.json and launchpad-deploy.json
pnpm launchpad:test:forge    # the Foundry suite on Base Sepolia and Arbitrum Sepolia forks
pnpm launchpad:test          # places the stack on a local Anvil (with CreateX's real code) and checks every predicted address and setting
```

- **Contract size:** the factory is about 19 KB, under the 24,576-byte EIP-170 limit. Forge fork tests don't enforce the limit but Anvil and real chains do, so check `--sizes` after a change.
- **Pinned compiler settings:** solc 0.8.36 and `bytecode_hash = "none"` stay pinned. The cell, the library and the code stores decide addresses, so after a `.sol` change, confirm `cellBytecode` and the library address changed only on purpose.
- **Arbitrum RPC:** the fork suite reads Arbitrum through its official RPC by default. publicnode prunes the state three CCIP tests need.

## Deploy

1. Open **`/admin/launchpad`** with the deployer wallet.
2. Place whatever is missing, one chain at a time. The page first checks the chain's configuration onchain, CreateX included. Then it places:
   - the CCIP library;
   - the two Chainlink code stores;
   - the factory, through CreateX (its locker comes with it).

   Each request is journaled before the wallet is asked.
3. Set `NEXT_PUBLIC_LAUNCHPAD_FACTORY_DEPLOYER` to the deployer wallet.

The page can also place the Hup vault factories (optional): each goes through the canonical CREATE2 deployer with no constructor arguments, at one address on every chain.

The protocol fee recipient starts as the address entered on the page (the deployer by default). Only the current recipient can hand it on, with `transferProtocolRecipient(address)` on each chain's locker, which moves future fees only. A lost key strands the claim, so use a multisig on a mainnet.

## Mainnet checklist

From the 2026-11-08 audit. The contracts can't enforce these; the deployment has to.

1. **Place the factory on every listed chain before the first launch.** CREATE3 gives one address on every chain, not one code: on a listed chain where the factory isn't live yet, whoever holds the deployer key could place different code at the factory address, open a coin's pool there and bridge unbacked supply into every other chain (bounded only by the rate limits and each chain's cap). Keep the deployer key cold, and keep `NEXT_PUBLIC_LAUNCHPAD_FACTORY_DEPLOYER` unset until every chain is placed.
2. **`addChain` only after the new chain's factory is live.** The same reason. Pass the chain's native coin as its symbol in bytes32 (`"ETH"`, `"BNB"`): chains paired with the same native coin must open a coin at one value, and a wrong symbol switches that check off or on for the chain. The admin page fills it in from the chain config. Make the admin a multisig, or `renounceAdmin` once the chain list is final.
3. **Protocol recipient:** pass a Safe as `protocolRecipient`. Sell its launch-coin fees with `claimAsNative` through a private mempool: its `_minOut` is the only guard on that sale.
4. **Vet every pair.** Only list pair tokens that move whole amounts and keep balances still. A fee-on-transfer pair reverts the opening buy. A rebasing pair (a stock token that applies splits or dividends by multiplier) breaks the Uniswap pool and every balance-counted ledger (the locker's). A pausable or blocklisting pair can freeze its own launches' fees.
5. **Fast finality is a reorg exposure.** A fast transfer mints on the destination before the source is final. A source reorg after delivery leaves unbacked coins, capped by the fast bucket (`fastRateLimitBps` an hour per lane) and each chain's token cap. Set `allowedFinality` to `0x00000000` to switch it off, or sign off on the bound.
6. **Bridging to a chain that never launched loses the coins.** Every lane opens at launch, so a chain that misses the window keeps an open lane to a pool that will never exist, and CCIP can never deliver there. The Hup bridge offers only live chains; third-party CCIP UIs don't check.
7. **Run `pnpm launchpad:test:mainnet`** on the day, so every lane is checked against CCIP 2.0 pools.

## Restoring `lib/`

`lib/` is vendored and gitignored:

```sh
npm pack @uniswap/v4-periphery            # -> lib/v4-periphery/src, lib/v4-core (with lib/solmate and
                                          #    lib/openzeppelin-contracts), lib/permit2 (src only)
npm pack forge-std                        # -> lib/forge-std/src
npm pack @openzeppelin/contracts@5.6.1    # -> lib/openzeppelin-contracts (the package root itself)
npm pack @chainlink/contracts-ccip@2.0.0  # -> lib/chainlink-ccip (contracts/ and package.json)
npm pack @chainlink/contracts@1.5.0       # -> lib/chainlink-contracts (src/ and package.json)
npm pack @openzeppelin/contracts@5.3.0    # -> lib/openzeppelin-contracts-5.3.0 (Chainlink's own OpenZeppelin)
```
