# Deploy artifacts

Init code for deploying through `../deploy.html` (the CREATE2 tool). Each contract in that page's
picker is labelled with its artifact's own file date and time (local, from the server's
`Last-Modified`), so what shows in the list is always the freshness of the bytes on disk — if a
`.sol` was edited after that stamp, recompile before deploying.

## Hyperlane bridge

The picker includes **Hyperlane v2** `ERC20BridgeVault` (deploy on the source chain) and `LSP7BridgeRouter` (deploy on LUKSO). Rebuild from `src/contracts/bridge` with `pnpm build`; run `pnpm test` for local round-trip checks. These use **solc 0.8.30, optimizer 200, no viaIR, Shanghai**. Their JSON artifacts include bridge-version, compiler-version, and source-identifier metadata, and verification loads `verification/hyperlane.json` from this directory. Both v1 endpoints must be replaced; v2 registration and message encoding are incompatible with v1.

Each endpoint takes a local mailbox, local ISM, remote Hyperlane domain, and explicit administrator address. The administrator prefills from your wallet. After deployment, use `/hyperlane` → **Route setup** to enter the v2 addresses and enroll remotes. Any user can then use **Add a token** to register a source ERC20 and pay for authenticated LSP7 creation on LUKSO. No administrator token allowlist is needed. See `src/contracts/bridge/README.md` for the old Base/LUKSO addresses, migration notes, full setup, and security assumptions. The build itself does not deploy or validate live delivery.

## Salt

Every HupDrops-suite deploy through `deploy.html` uses the page's default salt, which is
`ethers.id("hup-drops")`:

    0xf0ce65d134332f2f32db13128aa640fec06947fce782a68767efb8a977e82fe0

Same salt, same bytes, same address on every chain — so the addresses seeded in the page's
`CTOR_DEFAULTS` are derived from this value, and `node src/tests/salt.js <label>` reproduces it or
derives a fresh one when the same build has to go onto a chain a second time. The LSP26 picker is
the one exception: it keeps the salt the canonical follower registry was deployed with, so it lands
on `0xf011…dDcA` everywhere. `node src/tests/ctor-args.js` encodes constructor arguments for
explorer verification.

## HupDrops suite

Compiled with the same settings Remix uses: **solc 0.8.36, optimizer on / 200 runs, viaIR**. Remix
cannot compile the LUKSO satellites itself — the LSP stack pins OpenZeppelin 4.9 in nested
`node_modules` while the workspace top level is 5.4, so root-first resolution hands ERC725Y the
wrong `Ownable` — which is why the bytecode is precompiled here.

## Hup core (new chains)

`node build-hup-core.cjs <path-to-solc-0.8.36> <openzeppelin-5.6.1-contracts-dir>` builds the set a
new chain starts with: HupChatForwarder, Hup, HupStatus, HupPolls and HupTipper (**solc 0.8.36,
optimizer 200, no viaIR, cancun**). They sit in the deploy page's "Hup core" group, numbered in
deploy order: each one's per-chain defaults are the predicted addresses of the ones above it, so
confirm each lands where predicted before moving on. HupStatus takes its owner explicitly; through
the factory the constructor's caller is the factory itself.

On Hedera (295) the deploying account must exist first. Send it HBAR before anything else, because
an EVM address with no account cannot even simulate.

On HyperEVM (999) Hup (~3.43M gas) and HupPolls (~3.01M) exceed the 3M small-block limit, and the
wallet rejects them with "exceeds block gas limit". Switch the deploying address to big blocks
(30M, about one a minute) first: Hyperliquid's `evmUserModify` action with `usingBigBlocks: true`,
which a MetaMask address can sign at hyperevm-block-toggle.vercel.app. The action only works for an
existing HyperCore user, so if `userRole` on api.hyperliquid.xyz/info answers `missing`, give the
address a Core balance first (send it HYPE on Core, or send HYPE from it to the system address
`0x2222222222222222222222222222222222222222` on HyperEVM). Check the switch with the
`eth_usingBigBlocks` RPC method, and switch back afterwards with `usingBigBlocks: false`.

## HupDrops V2 satellites (Tokenize)

V2 collections add creator airdrops, non-transferable tokens and revocation, each fixed at launch.
They register **beside** V1 on the existing engine, so no engine redeploy and no V1 drop changes:

1. `node build-drops-v2.cjs "%APPDATA%\svm\0.8.36\solc-0.8.36"` (re)builds the four satellites and
   their collections — solc 0.8.36, optimizer 200, viaIR, cancun, the V1 suite's own settings — and
   writes the matching verification inputs under `src/contracts/v2/for-verification/`. Only needed
   after editing a `*V2.sol`; the artifacts are checked in.
2. In `deploy.html`, pick the V2 satellite for the chain (EVM: `721V2` and `1155V2`; LUKSO: `LSP7V2`
   and `LSP8V2`). The engine address prefills per chain; deploy with the default salt.
3. On `/admin`, HupDrops card, register them as standards **5** (721V2), **6** (1155V2), **7**
   (LSP7V2) and **8** (LSP8V2), signing directly from the admin EOA.

The app switches to V2 by itself wherever standard 5–8 has a deployer; until then it launches V1.

Deployed 2026-11-28:

| Chain | Standard | Deployer |
| --- | --- | --- |
| LUKSO (42) | 7 · LSP7V2 | `0xc354A75D7025a3bB0c6E40e9A2E4139c4d96515D` (predicted, current artifact) |
| LUKSO (42) | 8 · LSP8V2 | `0xB0609320354b74846CCD110A1392786aA250E6CC` (predicted, current artifact) |
| Base (8453) | 5 · 721V2 | `0x577494643634f99aDB7cA922bf308D1BDcd343c7` |
| Base (8453) | 6 · 1155V2 | `0x2d07a112aE74523009b9442010eAFe55dEef93ED` |

The first LUKSO pair (`0xa1d1…63B6` LSP7, `0x8325…e540` LSP8, 2026-11-28) is superseded: its
`revoke` burned through LSP7/LSP8's sender notification, so a holder contract whose
`universalReceiver` reverts could make its token unrevocable. The current collections give that
notification a fixed gas allowance during `revoke` and ignore its result. Same version (2.0.0),
same ABI. Drops launched on the first pair keep its contracts.

## Order matters

The satellites take the engine address as an **immutable** constructor argument, so a new engine
always means new satellites.

1. **Engine** — paste `HupDrops-4201.initcode.txt` into `deploy.html`. Constructor arguments for
   LUKSO Testnet (4201) are already appended: Hup core, HupChatForwarder, the admin EOA, and the
   canonical LSP26 follower registry.
2. **Satellites** — `node satellite-initcode.js 0x<newEngineAddress>` writes
   `HupDropsDeployerLSP7.paste-ready.txt` and `…LSP8.paste-ready.txt` next to itself; deploy both.
3. **Register** — on `/admin`, in the HupDrops card, set standard `3` to the LSP7
   satellite and standard `4` to the LSP8 satellite, signing **directly from the admin EOA**
   (`setDeployer` checks `msg.sender`, so a relayed call reverts). Re-set the mint and creation
   fees there too: a fresh engine starts at zero.
4. Fill the address into `src/config/contracts.js` (`chain4201.drops`) and register the new
   deployment in cidex's `scripts/add-hupdrops-contracts.sql`.

`artifacts/` holds the raw compiler output the two scripts read; `../../abis/HupDrops.json` is the
ABI the app uses and is generated from the same compile.

### HupSplits

The payment-split factory the engine turns payee tables into. It takes **no constructor
arguments**, so with the default salt the same bytes land on the same address on every chain
(`0xcf0F7922FCB5bbFa03B6BAa39D584E5749D5923b`). Deploy it once per chain, before or after the
engine, then register it on `/admin` with `setSplits` and fill `chain<id>.splits` in
`src/config/contracts.js`. Until it is registered, any drop that asks for a split reverts with
`SplitsUnavailable`; drops that do not ask for one are unaffected.

### HupNativeBalance

A stateless adapter whose `balanceOf(account)` answers the wallet's native-coin balance, with
`decimals()` of 18, so an asset-holder gate can be pointed at the coin itself. **No constructor
arguments**, so the default salt lands it on one address on every chain. Deploy it once per
chain, fill `chain<id>.nativeGate` in `src/config/contracts.js`, and the drop form offers a
"native coin" button in the asset gate. The engine needs no change and no registration: it reads
the adapter like any other asset.

## HupStockRouter (Stocks)

Direct stock trades for `/stocks`: swaps through Aerodrome CL pools and takes Hup's fee in the
stablecoin (capped at 1% in code). One per chain, **Base (8453)** and **Robinhood Chain (4663)**.
`node build-stock-router.cjs "%APPDATA%\svm\0.8.36\solc-0.8.36"` rebuilds the artifact, the
verification input (`v2/for-verification/{base,robinhood}-mainnet/HupStockRouter.json`) and
`src/abis/HupStockRouter.json` from one compile — solc 0.8.36, optimizer 200, viaIR, cancun.
Tests: `forge test --match-contract HupStockRouterTest` in `src/contracts`; `StockRouterProbe`
there quotes live pools through the router inside an eth_call, with nothing deployed.

1. Pick **HupStockRouter** in `../deploy.html`. The factory, the 25 bps fee and the fee token (USDC
   on Base, USDG on Robinhood Chain) prefill per chain; `owner_` and `feeRecipient_` prefill from the
   wallet — **set `feeRecipient_` to the treasury** before signing. `feeTokens` is a comma-separated
   list. The owner is explicit because through the factory the constructor's caller is the factory.
2. Set `NEXT_PUBLIC_STOCK_ROUTER_8453` / `NEXT_PUBLIC_STOCK_ROUTER_4663` and
   `NEXT_PUBLIC_STOCKS_FEE_RECIPIENT` (the same treasury, for the KyberSwap fallback) in the
   production env, then rebuild: `NEXT_PUBLIC_*` values are baked in at build time.
3. Trade a few dollars each way on each chain before announcing it. Until a router is set, the app
   routes everything through KyberSwap.

## HupTrade

NFT listings (ERC721 + LSP8), the sell side of `/nfts`. A chain shows in the market only once
`chain<id>.trade` is set, and offers need HupOffers next to it, so a new market chain gets both.
Built by `node build-trade.cjs <solc-0.8.36-module>`: solc 0.8.36, optimizer 200, no viaIR,
cancun. The first nine deployments came from Remix (0.8.35, osaka); the source has not changed
since, so this build only changes the compiler pin, to one every target chain runs.

1. Pick **HupTrade** in `../deploy.html`. Arguments: Hup core, the chain's HupChatForwarder, admin
   (prefilled on Avalanche). Verify from the page: it uses `for-verification/hup-trade.json`.
2. Fill the address into `src/config/contracts.js` (`chain<id>.trade`).
3. Register it in cidex's `scripts/add-huptrade-contracts.sql` (address + exact creation block), run
   it and restart cidex so `runTradeSync` picks it up.
4. Set the fee to match the other chains. It starts at zero.

## HupOffers

Escrow-backed offers / OTC deals — the buy-side complement of HupTrade and HupEditions. Built with
**foundry: solc 0.8.35, optimizer on / 200 runs, no viaIR** (OpenZeppelin 5.6.1 from
`src/contracts/node_modules`), which Remix can compile too; the artifact is here so a deploy needs
no toolchain at all. Runtime size is 14,182 bytes, comfortably inside EIP-170.

Unlike every other Hup contract, this one takes **no Hup core reference and no trusted forwarder** —
its only constructor argument is the admin. It has no ERC2771 support and no burner-session
resolution on purpose: both sides of an offer must already control value (the offerer's escrow is
pulled from the caller, the seller's asset leaves the caller's own holdings), so relaying buys no
convenience while handing some address the power to name any sender against standing approvals.
Every action is credited to `msg.sender`. Deploys made before 2026-08-16 have the old three-argument
constructor and a different ABI; they are retired, not upgradable.

1. Pick **HupOffers** in `../deploy.html`. The single admin argument prefills on LUKSO (42) and
   LUKSO Testnet (4201) — confirm it before signing, especially on mainnet.
2. Fill the deployed address into `src/config/contracts.js` (`chain<id>.offers`).
3. Register it in cidex's `scripts/add-hupoffers-contracts.sql` (address + exact creation block),
   run the script, and let cidex restart so `runOffersSync` picks it up.
4. Fees start at zero — set `setOfferFeeBps` if the deployment should charge. Whitelist any ERC677
   payment token (e.g. G$ on Celo) with `setErc677Token` before the one-transaction path works.

## HupCommunity

Single contract. Every PayToJoin fee — native coin, ERC20 or LSP7 — is pushed by `join()`
**straight to the community's payout destination** in the same transaction: the creator by
default, or any address the creator sets via `setPayoutDestination` (a wallet, a Safe, a DAO
treasury, a splitter contract with its own rules). The contract never holds fee money and there is
nothing to claim; the trade-off is that a destination that can't receive the payment asset makes
joins revert until the creator re-points it (self-inflicted, fixable in one tx).

Compiled with **solc 0.8.36, optimizer on / 200 runs, viaIR, cancun**, OpenZeppelin 5.6.1 from
`src/contracts/node_modules`, built with forge. Runtime 23,554 bytes (EIP-170 ok). Verification
input: `src/contracts/v2/for-verification/hupcommunity.json`.

After deploying: `setFollowerSystem` / `setFee` as for any fresh core, register it in cidex,
and swap `contracts.js`. Token-priced joins approve / `authorizeOperator` the community
contract. Deploys from 2026-08-23/24 (the separate-ledger era) and earlier are retired, not
upgradable.

## Test tokens

Four throwaway faucet assets — one per standard the app gates on — so any chain can exercise
`TokenBalance` / `NftBalance` requirements (polls, communities), Trade listings, Offers, tips,
and the Assets tab without waiting for a real token to exist there:

| Artifact | Standard | Constructor | Faucet |
| --- | --- | --- | --- |
| `HupTestToken.json` | ERC20 | name, symbol, decimals, owner | `faucet()` → 1,000 whole tokens |
| `HupTestERC721.json` | ERC721 | name, symbol, baseURI, owner | `faucet()` → next sequential id |
| `HupTestLSP7.json` | LSP7 | name, symbol, owner | `faucet()` → 1,000 whole tokens |
| `HupTestLSP8.json` | LSP8 | name, symbol, owner | `faucet()` → next sequential id (bytes32) |

All four: **solc 0.8.36, optimizer on / 200 runs, viaIR, cancun**, built with forge. The LSP pair
compiles against the OpenZeppelin 4.9.6 nested under `@lukso/lsp8-contracts` (the LSP stack
pins it), the ERC pair against the workspace 5.6.1 — two remapping sets, which is why they are
precompiled here rather than built in Remix. `src/contracts/v2/for-verification/huptest*.json`
are the matching standard-JSON inputs, checked to produce the same bytecode as these artifacts.

**Owner is explicit.** Through the CREATE2 factory, `msg.sender` inside a constructor is the
factory, so an `Ownable(msg.sender)` token would belong to `0x4e59…956C` and its initial supply
would be stranded there. Every test token therefore takes `owner_` as its last argument; the
picker prefills it with the connected wallet (the `signerArgs` flag in `deploy.html`). Name and
symbol prefill too, so a deploy is pick → Load bytecode → Deploy.

Because the arguments are part of the init code, identical defaults give the **same address on
every chain** — convenient for config — and also mean a second copy on one chain needs a
different salt. The faucets are open to anyone and uncapped; the owner additionally holds
`mint` (ERC20/ERC721) or `MINTER_ROLE` + `mintNext` (LSP7/LSP8), and `disableMinting()` on the
LSP pair switches the faucet off as well. Minting is `force: true` on LSP so plain EOAs receive.

**Mint and transfer from the page.** Once a test token exists on the connected chain, the last
panel of `deploy.html` drives it: pick it in the contract list (or paste any address and choose its
standard) and the panel reads name, symbol, supply, your balance — owned ids for the NFTs — and
whether the connected wallet may mint. **Faucet** calls `faucet()` as anyone; **Mint** calls
`mint(to, amount)` / `mint(to)` / `mint(to, amount, true, "")` / `mintNext(to)` for the owner or
minter; **Transfer** sends from the connected wallet (`transfer` / `transferFrom` / LSP `transfer`
with `force: true`). Amounts are whole tokens, scaled by the token's decimals; NFT ids are plain
numbers. The panel fills itself in after a deploy, or whenever the predicted address already holds
code — a hand-typed address is never overwritten.

The `/admin/deploy-lsp7` page deploys the same LSP7 source directly (no factory), reading
`src/abis/HupTestLSP7.deploy.json`; it passes the connected wallet as `owner_`, so its behaviour
is unchanged. Deploys made before 2026-08-23 have the two-argument constructor.

## HupFund

Escrowed fundraising campaigns (`src/contracts/v2/Extensions/HupFund.sol`). Built with
**foundry: solc 0.8.36, optimizer on / 200 runs, viaIR, cancun** — the `HupFund.json` artifact here
is that compile's `abi` + `bytecode`, and `../../abis/HupFund.json` is the same ABI.

**Salt: `hup-fund`** — not the page default. Its `ethers.id` value:

    0x99b0688e2639a7e384860f67876cd48922e9fba5681cfcbdc57504c66012bb72

Set it in `deploy.html` before deploying so every chain lands on the same address. The constructor
takes one argument, the admin EOA (`CTOR_DEFAULTS.HupFund` carries it per chain): no Hup core, no
forwarder, on purpose — the contract holds backers' money and answers to nobody but `msg.sender`.

After deploying: fill `chain<id>.fund` in `src/config/contracts.js`, register the deployment with
cidex via the template at the bottom of `cidex/scripts/add-hupfund.sql` (name must be `HupFund`),
restart cidex, and set the fee and sweep the ledger from the Fundraise tab on `/admin`.

Deployed: Base Sepolia `0xEB6c36fE71aC893Dca06fCAbc78C0C6690eA6D4b` (2026-09-08).

## HupTasks

Micro bounties escrowed against a post (`src/contracts/v2/Extensions/HupTasks.sol`). Same build as
HupFund: **foundry, solc 0.8.36, optimizer 200, viaIR, cancun**. Suite:
`forge test --match-contract HupTasksTest` from `src/contracts`.

**Salt: `hup-tasks`**:

    0xb8f2da53e9c7f43a147feed07eee10cf71c66a5b5bbafd2c1bb434d9544d5449

Constructor: Hup core, the chain's ERC-8004 Reputation Registry, admin. `CTOR_DEFAULTS.HupTasks`
carries all three per chain. Mainnets share the 8004 pair `0x8004A169…a432` / `0x8004BAa1…9b63`;
Base Sepolia uses the testnet pair `0x8004A818…D9e` / `0x8004B663…8713`. The Hup core differs per
chain, so the address does too. Like HupFund there is no forwarder and no session key.

After deploying: fill `chain<id>.tasks` in `src/config/contracts.js`, run the matching section of
`cidex/scripts/add-huptasks-contracts.sql` with the real deploy block, and restart cidex.

Deployed 2026-09-22: Base Sepolia `0x0bbac84D…5852`, LUKSO `0x232AD313…987a`, Base
`0x85C66A72…1f25`, Arc `0x83971a1F…2602`, Robinhood `0x212a9a07…B250`. Base and Robinhood RPCs
refuse historical `getCode`; find a deploy block there from the constructor's
`ReputationRegistryUpdated` log plus the receipt (base.gateway.tenderly.co serves 50-block
`getLogs`).

## HupScheduleForwarder

ERC-2771 forwarder for scheduled posts (`src/contracts/v2/HupScheduleForwarder.sol`): nonces are
single-use numbers the signer picks, `notBefore` is enforced onchain, and Universal Profiles sign
through ERC-1271. Same build as HupFund: **foundry, solc 0.8.36, optimizer 200, viaIR, cancun**.
Suite: `forge test --match-contract HupScheduleForwarderTest` from `src/contracts`.

**Salt: `hup-schedule-forwarder`**:

    0x702a7c0339ba73161750265fe88e7a92d78849baa061c5aa65698a096b616ae2

No constructor arguments, so this artifact lands on **`0xcCD906822d2D89CE6587759BE6777a843E64048C`
on every chain**. That address is already in `src/config/contracts.js` as `scheduleForwarder` for
each gasless chain; nothing to fill in. Rebuilding changes the bytecode and the address, so keep
this artifact as is.

After deploying on a chain: open `/admin#scheduling` and press **Trust on Hup** (the
Hup admin wallet calls `setTrustedForwarder`). Scheduling goes live on that chain at that moment.
No cidex rows: scheduled posts are ordinary `create` calls, indexed like any other post.

Deployed 2026-09-22: Base Sepolia (block 47162184), LUKSO. Trusted by Hup on neither yet.

## Community proposals with delegation

Community proposals are the only proposal system maintained by this project. Deploy
`HupCommunityGovernance` from `deploy.html`, using the existing chain's `HupCommunity`
address as its sole constructor argument. This is a fresh deployment, not an upgrade.
The previously configured governance deployments are test-only; this change does not
modify their addresses or move their proposals or funds.

Build the ABI, bytecode, and verification input using:

    node src/tests/deploy-artifacts/build-community-governance.cjs <solc-module-path> <openzeppelin-contracts-dir>

Use solc 0.8.36 and OpenZeppelin Contracts 5.6.1. The script uses optimizer runs 1,
viaIR, and Cancun, and checks the runtime bytecode size. Treasury bytecode is included
in governance's deterministic treasury address calculation.

After deployment, verify the contract with `community-governance.json`, confirm that
`community()` points to the intended community contract and `delegationVersion()` returns
1, and update `chain<id>.communityGovernance` in `src/config/contracts.js`. Proposal ids
and treasury addresses start fresh on the new governance contract. Recreate any test
proposals instead of reusing links to the previous contract's proposal ids.

Members use **Proposals & treasury → Delegate my vote** within their community. They
can change or revoke their appointment. Current delegation applies to uncast ballots,
including active proposals. Members can still vote directly before their ballot is cast.
Delegates cast their own vote separately from delegated ballots; they may cast up to 50
delegated member ballots per transaction, with pagination for larger communities.

Both parties must remain eligible members when a delegated vote is cast. Every ballot
counts once for the original member, including turnout. Delegation cannot be forwarded,
and changing or revoking it does not rewrite recorded votes. Revocation remains available
after a member leaves. Calls use `msg.sender`, supporting EOAs and Universal Profiles.

Run the contract suite from `src/contracts`:

    forge test --match-path forge-test/evm/HupCommunityGovernance.t.sol
