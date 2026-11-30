/**
 * @file config/contracts.js
 * Server-safe chain and contract-address data. API routes and lib/ readers import from here
 * instead of config/wagmi, which constructs wallet connectors on evaluation.
 */

import { arbitrum, avalanche, base, baseSepolia, bsc, celo, hedera, hyperEvm, lukso, mainnet, monad, polygon, soneium } from 'wagmi/chains'
import { defineChain } from 'viem'

soneium.name = 'Soneium'
bsc.name = 'BSC'

// Arbitrum Orbit L2, ETH as gas
export const robinhood = defineChain({
  id: 4663,
  name: 'Robinhood',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: {
      http: [`https://rpc.mainnet.chain.robinhood.com`],
    },
  },
  blockExplorers: {
    default: {
      name: 'Blockscout',
      url: `https://robinhoodchain.blockscout.com`,
    },
  },
  // The canonical Multicall3, deployed here (checked onchain 2026-11-16): lets reads such as every
  // stock token's balance go out as one call instead of one per token
  contracts: {
    multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' },
  },
})

// Circle's L1, USDC as gas (18-decimal native units). Circle's own endpoint leads and arc-scan
// covers it; every other provider Circle lists (Alchemy, Blockdaemon, dRPC, QuickNode) is keyed,
// so set RPC_URL_5042 to use one. eth_getLogs here caps at 2000 results per range.
export const arc = defineChain({
  id: 5042,
  name: 'Arc',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
  rpcUrls: {
    default: {
      http: [`https://rpc.mainnet.arc.io`, `https://rpc.arc-scan.org`],
    },
  },
  blockExplorers: {
    default: {
      name: 'Arc Explorer',
      url: `https://explorer.arc.io`,
    },
  },
  contracts: {
    multicall3: {
      address: '0xcA11bde05977b3631167028862bE2a173976CA11',
      blockCreated: 0,
    },
  },
})

// Server reads take http[0]. viem's defaults refuse keyless server callers on these chains
// (56 blocks datacenter IPs, 42 answers 403, sepolia.base.org does not answer), so pin ones
// that work. Browsers need the reverse order on LUKSO — see BROWSER_RPC_URLS in config/wagmi.
bsc.rpcUrls = { ...bsc.rpcUrls, default: { http: ['https://bsc-rpc.publicnode.com'] } }
// The official RPC can reject server IPs with 403; keep the documented thirdweb fallback.
lukso.rpcUrls = { ...lukso.rpcUrls, default: { http: ['https://rpc.mainnet.lukso.network', 'https://42.rpc.thirdweb.com'] } }
baseSepolia.rpcUrls = {
  ...baseSepolia.rpcUrls,
  default: { http: ['https://base-sepolia-rpc.publicnode.com', 'https://sepolia.base.org'] },
}

// Same failure on the mainnets these testnets mirror: a default endpoint that refuses our calls
// makes a server read come back empty with no error anyone sees —
// a token page showed a name from the price feed and no supply, because every chain read had
// silently failed. Pinned first, with each chain's own defaults kept behind it, so this can only
// add a working endpoint and never remove one.
mainnet.rpcUrls = {
  ...mainnet.rpcUrls,
  default: { http: ['https://ethereum-rpc.publicnode.com', ...mainnet.rpcUrls.default.http] },
}
// Base keeps its own default (mainnet.base.org): base-rpc.publicnode.com stopped answering
arbitrum.rpcUrls = {
  ...arbitrum.rpcUrls,
  default: { http: ['https://arbitrum-one-rpc.publicnode.com', ...arbitrum.rpcUrls.default.http] },
}
celo.rpcUrls = { ...celo.rpcUrls, default: { http: ['https://celo-rpc.publicnode.com', ...celo.rpcUrls.default.http] } }
soneium.rpcUrls = { ...soneium.rpcUrls, default: { http: ['https://soneium-rpc.publicnode.com', ...soneium.rpcUrls.default.http] } }
// The official HyperEVM endpoint caps each IP at 100 requests a minute; it stays last
hyperEvm.rpcUrls = {
  ...hyperEvm.rpcUrls,
  default: { http: ['https://hyperliquid-rpc.publicnode.com', 'https://hyperliquid.drpc.org', ...hyperEvm.rpcUrls.default.http] },
}
polygon.rpcUrls = { ...polygon.rpcUrls, default: { http: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org', ...polygon.rpcUrls.default.http] } }
avalanche.rpcUrls = { ...avalanche.rpcUrls, default: { http: ['https://avalanche-c-chain-rpc.publicnode.com', ...avalanche.rpcUrls.default.http] } }

// Hedera, through the hashio JSON-RPC relay. viem's chain carries no multicall3; it is deployed at
// the canonical address (probed onchain 2026-10-26).
hedera.name = 'Hedera'
hedera.contracts = {
  ...hedera.contracts,
  multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11', blockCreated: 0 },
}

// Native coin decimals inside the EVM, where they differ from the 18 wallets and RPCs speak. Hedera's
// relay takes weibars (18) on the way in, but msg.value, balances and event amounts are tinybars (8),
// so an amount a contract compares against msg.value must be passed in tinybars.
const EVM_NATIVE_DECIMALS = { [hedera.id]: 8 }

const evmNativeScale = (chainId) => 10n ** BigInt(18 - (EVM_NATIVE_DECIMALS[chainId] ?? 18))

/** 18-decimal native amount → the units contracts see on that chain (rounded down). */
export const toEvmNativeUnits = (chainId, amount) => amount / evmNativeScale(chainId)

/** Contract-side native units → the 18-decimal amount wallets and RPCs carry. */
export const fromEvmNativeUnits = (chainId, amount) => amount * evmNativeScale(chainId)

// Drives the wagmi `chains` tuple and server-side RPC lookups. L1s first, then L2s.
// Hedera and HyperEVM join once their core sets are deployed and confirmed at the chain295 and
// chain999 addresses below.
export const appChains = [mainnet, lukso, bsc, polygon, avalanche, monad, arc, /* hedera, */ /* hyperEvm, */ soneium, arbitrum, base, celo, robinhood, baseSepolia]

// ''            — not deployed on that chain.
// hupForwarder  — only where Hup core trusts a different forwarder than `forwarder`.
// drops         — the HupDrops engine; deployer satellites are registered inside it, not here.
// splits        — the HupSplits factory the engine makes payout/royalty splits through.
// nativeGate    — HupNativeBalance, the native-coin adapter an asset-holder gate can point at.
// univ3*/univ4*/sushiV2Router/wnative — swap venues; verify onchain against the DEX registry
//                 before enabling a chain. A wrong router is where user funds would go.
// nativeIsErc20 — the native coin is an ERC20: approve, never msg.value.
// HupScheduleForwarder: one CREATE2 address on every chain (salt hup-schedule-forwarder). Usable on a
// chain only once that chain's Hup trusts it, which the app reads onchain before offering Schedule.
const SCHEDULE_FORWARDER = '0xcCD906822d2D89CE6587759BE6777a843E64048C'

export const CONTRACTS = {
  chain1: {
    name: 'ethereum',
    forwarder: '0xA8231e213a85BA0FBEB42F319175f10E2D849352',
    forwarderName: 'HupForwarder',
    hup: '0xd1aEc7Bb7679FA30E74Ab30877FbdF96d51333D4',
    status: '0x130BD13f5A7AcA97cfF4Ed32ac2EbF94197Be88f',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '',
    tipper: '0x9a8Daf359280eb03D734530992691888fA33D476',
    trade: '0x7eb333Ad710d398A38c45d49A6A96568c8276b5f',
    offers: '',
    events: '',
    predict: '0xc77372d05ccc2d30938aa58686671625769f88bd',
    apps: '',
    polls: '0xF01F5519a05b3Bd214fc0E038F609C4a9Bf008F1',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '',
    univ3Router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    univ3Quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
    wnative: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    univ4Router: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
    univ4PoolManager: '0x000000000004444c5dc75cB358380D2e3dE08A90',
    univ4Quoters: ['0x52F0E24D1c21C8A0cB1e5a5dD6198556BD9E1203'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F',
  },
  chain42: {
    name: 'lukso',
    forwarder: '0x76d610248ADDd1619c0Bc34F18E5436E38Dc6972',
    forwarderName: 'HupChatForwarder',
    // Hup core trusts this one, not `forwarder`
    hupForwarder: '0xd21EEb8df33D47e80dcf6d3776e6bE702982B112',
    hupForwarderName: 'HupForwarder',
    hup: '0xf6eeC4e32a532b23ACC56b72865e79c79877CEc8',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0xeCF2c230df65F50482c687040b272A808F753849',
    community: '0xB7Af957f4157aeAdA5Cab17D3B55fB1f1315F41A',
    communityGovernance: '0x620509D2e351517307B3Fe6b187037e18e8b226a',
    followerSystem: '0xf01103E5a9909Fc0DBe8166dA7085e0285daDDcA',
    sell: '0x1BbB29EEB716D208c680F32888a10EC72b1EA6B7',
    tipper: '0x52A22BEaA2e7d2aC6C0124259b6984f49c56598E',
    trade: '0x4bad88a02d8a4926fE50F69A12A3e095E433CEc0',
    offers: '0xf0c1dB3059608bb589726B651108D3984060D5d8',
    events: '0x29fAdA247735a95Ad92A70890cb21106D12a5E0C',
    predict: '0xD76dcBB664a002247269c1fBB161B0440674C570',
    // HupUpDown 2.0.0: Up/Down rounds from 1 minute to 30 days on top coins, staked in LYX (/predict)
    updown: '0x56cb7Ac02444aa001666F4e5FE6bD8B6CD79A76B',
    // HupUpDown 1.0.0, retired 2026-11-22: no new bets; kept so wallets can still claim what it owes them
    updownV1: '0xAc6Ce76546799Ef5FC9e381C74472B92A4a6240D',
    apps: '0xe30350Cf486210C299Aef91De61799Daed1Df6C5',
    polls: '0x7A5134435E029b5bBFF0d4EB5aEbCf0255D76D88',
    fund: '0xbFa95c400099b499Cca00E2A6cc52998733bB02A',
    tasks: '0x232AD3137Ef5c3F1E3CE04248ab9C9729d3e987a',
    premium: '0x8c02E00F47Edfe733069C4d4699f0e81A5c9479b',
    // Salt ethers.id("hup-drops"); satellites and levers are registered on /admin
    drops: '0xB1E03B5d2fb35f5414fd209e34E7500DFD6782DC',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    // Hup Globes (/globes): HupGlobes 2.0.0, 4,000 tradable globes rolled by commit-reveal, and
    // HupGlobeDecor 1.3.0, the capped decor sold for them. Catalog and metadata via /admin/globes
    globes: '0xF80D951fD77D95d81b162B0db67e9B269c8E43bE',
    globeDecor: '0xadb58b70F2b95b270a55bdcecbaE97C070DCAFa9',
    // No Uniswap on LUKSO
    univ3Router: '',
    univ3Quoter: '',
  },
  chain84532: {
    name: 'base-sepolia',
    forwarder: '0x18B86518709a6C0942F3adCD0CD528D1716e0A80',
    forwarderName: 'HupChatForwarder',
    hup: '0xf6b33ecab0fa561300453c1bb1B520Ce544544ae',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '',
    community: '0x09E50a68f63dFFF83924c149268923eeDBCF1B7e',
    communityGovernance: '',
    polls: '0xddA507aFA7bE1e70B9dceEB3B34c9B886C98Ff73',
    fund: '0xEB6c36fE71aC893Dca06fCAbc78C0C6690eA6D4b',
    tasks: '0x0bbac84D3b302d349C88Fc89BFF731745F915852',
    premium: '',
    // No LSP26 on Base Sepolia: follower gates are unavailable here
    followerSystem: '',
    sell: '',
    tipper: '0x638C1aD419759DFA83f4d2FAe380607482dA0268',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    drops: '',
    splits: '',
    univ3Router: '0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4',
    univ3Quoter: '0xC5290058841028F1614F3A6F0F5816cAd0df5E27',
    wnative: '0x4200000000000000000000000000000000000006',
    univ4Router: '0x492E6456D9528771018DeB9E87ef7750EF184104',
    univ4PoolManager: '0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408',
    univ4Quoters: ['0x4A6513c898fe1B2d0E78d3b0e0A4a151589B1cBa'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  },
  chain143: {
    name: 'monad',
    forwarder: '0x09FAf2fddED624958589aD9ca704Bc4C6C232e72',
    forwarderName: 'HupChatForwarder',
    hupForwarder: '0x8466799e31a86a4d51B76154e57B14DcAF9A8756',
    hupForwarderName: 'HupForwarder',
    hup: '0x8b76923EA3BFAA8EB29FC58e81E49F3c4Fa9Ba8A',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0xcDc18688D98Ff84fF5352d1ddDe183De7817Df98',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '0xf3A6EB5811CDc207FB7dF25be49930C3Bd7a49A9',
    tipper: '0xCf7C449F5dF10E3FD4ae46C25E9B0895C1Be90e4',
    trade: '0x80218c06A00316687957951036bbD1326a6790C1',
    offers: '0xF7D27236978cc4B4f3Ab469701EAfCD546B64B79',
    events: '0x39CB4342C425Cdc8576fa593988E5a4980db9853',
    predict: '0xf9df0275821dbcCBd7Fe461c4224F1ccAC46ae20',
    apps: '',
    polls: '0x37E217e474Ed3E3F7366EA027EE9bace79e1BA32',
    fund: '0xbFa95c400099b499Cca00E2A6cc52998733bB02A',
    tasks: '',
    premium: '',
    drops: '0xE0380267cdDdE4658bF1d933F02670fAef4E3C5a',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    univ3Router: '0xfE31F71C1b106EAc32F1A19239c9a9A72ddfb900',
    univ3Quoter: '0x661E93cca42AfacB172121EF892830cA3b70F08d',
    wnative: '0x3bd359C1119dA7Da1D913D1C4D2B7c461115433A', // WMON
    univ4Router: '0x0D97Dc33264bfC1c226207428A79b26757fb9dc3',
    univ4PoolManager: '0x188d586Ddcf52439676Ca21A244753fA19F9Ea8e',
    univ4Quoters: ['0xa222Dd357A9076d1091Ed6Aa2e16C9742dD26891'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  },
  chain42220: {
    name: 'celo',
    forwarder: '0x46a3dfcb1f4ec29db7f96c0d3962df20e6edb259',
    hup: '0xdda507afa7be1e70b9dceeb3b34c9b886c98ff73',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0xe7A1F3601b6dCA2F0D5176cd9d8FFA10479D3Ed0',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '0xB7DE0a90D911D7eBA245526cEe3F2deF44346C40',
    tipper: '0x04771ed6223C237Ae6eA9F5e7126871a46cb2583',
    trade: '0x94D81b00b1e4596343e84298dD705e93E36eAb14',
    offers: '0x0627e2bDCa82dC70B633DB02Eb179c1525F7Bfdc',
    events: '0x10feacEEDDB387112f9a484EfB2df9FB197934E4',
    predict: '0xb0F3D16De2B029Bb18d44C35AB811E23C4FC1B87',
    apps: '',
    polls: '0x35110Bd06F3a6543B7e4Ba47AD809Df0BE4E1dB9',
    fund: '0xbFa95c400099b499Cca00E2A6cc52998733bB02A',
    tasks: '',
    premium: '',
    drops: '0x52900b137403a52402CE0D83E6C96c54708f6B42',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    univ3Router: '0x5615CDAb10dc425a742d643d949a7F474C01abc4',
    univ3Quoter: '0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8',
    wnative: '0x471EcE3750Da237f93B8E339c536989b8978a438', // CELO itself — no WETH9 on Celo
    nativeIsErc20: true,
    // Recorded but unused: the swap page skips v4 where the native coin is an ERC20
    univ4Router: '0xcb695bc5D3Aa22cAD1E6DF07801b061a05A0233A',
    univ4PoolManager: '0x288dc841A52FCA2707c6947B3A777c5E56cd87BC',
    univ4Quoters: ['0x28566da1093609182dFf2cB2A91CFD72e61d66cd'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '0x1421bDe4B10e8dd459b3BCb598810B1337D56842',
  },
  chain8453: {
    name: 'base',
    forwarder: '0xae95e44D2642F568D0e0Fc0d60202B55c8764567',
    hup: '0xE401aF10CAa79F9Bb6945C87Ee196503E5DE6BEA',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0xc9ddc0E09eFa8D3333DFEdFFd68157BC2a9026F3',
    community: '0x77986dE55d0C746351F3A0797b745306c5Fc072C',
    communityGovernance: '',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '',
    tipper: '0x01F725975b17dB66DBF26ebAa02bc74F8a433A18',
    trade: '0x7E14bB18b370b59e0b70759C915f5E3A79599091',
    offers: '0xA724524E11c971B8a98165DEc9065eBa563d424a',
    events: '0x6dB2352e9921F46F005449FcA36938e7cb5A29f5',
    predict: '0x70DBfbb6E64f2e246A83d3Ae0262CC9588c31472',
    apps: '',
    polls: '0x09E50a68f63dFFF83924c149268923eeDBCF1B7e',
    fund: '0xbFa95c400099b499Cca00E2A6cc52998733bB02A',
    tasks: '0x85C66A721Ca2cDB69bE82e3508396588A05E1f25',
    premium: '',
    drops: '0xf60a2F3D2644f2f9D57878e031603672DfD8bAF1',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    univ3Router: '0x2626664c2603336E57B271c5C0b26F421741e481',
    univ3Quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
    wnative: '0x4200000000000000000000000000000000000006',
    univ4Router: '0x6fF5693b99212Da76ad316178A184AB56D299b43',
    univ4PoolManager: '0x498581fF718922c3f8e6A244956aF099B2652b2b',
    univ4Quoters: ['0x0d5e0F971ED27FBfF6c2837bf31316121532048D'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '0x6BDED42c6DA8FBf0d2bA55B2fa120C5e0c8D7891',
  },
  chain56: {
    name: 'bnb',
    forwarder: '0xc407722d150c8a65e890096869f8015D90a89EfD',
    hup: '0xA5e73b15c1C3eE477AED682741f0324C6787bbb8',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0x81c5a8fd5771cB398e2461cEF9Abb2eCD308d4c8',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '',
    tipper: '0x74AC93C4A4a67f56af9d1Bd3153910D90F802632',
    trade: '0x594d084D863446cd1618244de695d574a5DfADD5',
    offers: '0x1fFab913fcB1142b2Bb483421Acd1893161dFd3A',
    events: '0xD479950963A8F87d9Cd44Ad3983C96A5A4b3c14d',
    predict: '0xae95e44D2642F568D0e0Fc0d60202B55c8764567',
    apps: '',
    polls: '0x98a721bfC608f196Ab66D363f7995E673506b023',
    fund: '',
    tasks: '',
    premium: '',
    drops: '0x50f9643A4E1c5285A6Ac23cdA23304Cbe7783E68',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    univ3Router: '0xB971eF87ede563556b2ED4b1C0b0019111Dd85d2',
    univ3Quoter: '0x78D78E420Da98ad378D7799bE8f4AF69033EB077',
    wnative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', // WBNB
    univ4Router: '0x1906c1d672b88cD1B9aC7593301cA990F94Eae07',
    univ4PoolManager: '0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF',
    univ4Quoters: ['0x9F75dD27D6664c475B90e105573E550ff69437B0'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    // PancakeSwap is where BNB's long tail actually trades — Uniswap carries almost none of it,
    // so without this a typical BNB token quotes nowhere. Verified onchain 2026-09-19 against
    // the canonical V2 factory 0xcA143Ce3…0c73, and it answers getAmountsOut on the shared
    // UniswapV2 router ABI.
    pancakeV2Router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
  },
  chain4663: {
    name: 'robinhood',
    forwarder: '0xf5e4d19c9de1323dfF4fd85822Ca7A3582035e76',
    hup: '0x4E6Bab4961Ab53D70745E791FA727993A4221d1F',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0xc407722d150c8a65e890096869f8015D90a89EfD',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    sell: '',
    tipper: '0x3EF07D888e4B4d91e5b6c889E6Bdb7A37BE76CDE',
    trade: '0x77F884698945883841384bCA8bE6df17fCB7c04D',
    offers: '0x9ab0466E3fa6AB0A41AC16d43199D8881b3809E2',
    events: '0x735A8352036B953F8AC0Ae421DaEf8f2978EcC91',
    predict: '0x08c4631B621959468770c3C9831E867aF9014780',
    apps: '0x04771ed6223C237Ae6eA9F5e7126871a46cb2583',
    polls: '0xC77372D05CCC2d30938Aa58686671625769f88bd',
    fund: '0xbFa95c400099b499Cca00E2A6cc52998733bB02A',
    tasks: '0x212a9a0715522B70266B2064503ed74a2f0DB250',
    premium: '',
    drops: '0xa9a40F6Cd90E840A29319100d18AE7aE1C549d2F',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '0xB30ca74c9Aa86bb56AecEB694Cf7127AD0F60890',
    // v4 only; both quoters are wired and the batch quote uses whichever answers
    univ3Router: '',
    univ3Quoter: '',
    univ4Router: '0x8876789976dEcBfCbBbe364623C63652db8C0904',
    univ4PoolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
    univ4Quoters: ['0xf775B2d3f858063054B31dCBb6ca93DAd8fCBd55', '0x5c3db48cFd8352D845fac70009d714F0Ce1d7914'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
  },
  // chain10143: {
  //   name: 'monad-testnet',
  //   forwarder: '0x46a3dfCb1F4ec29dB7F96C0D3962DF20E6EdB259',
  //   hup: '0xddA507aFA7bE1e70B9dceEB3B34c9B886C98Ff73',
  //   status: '0xd5f02276c28E1F134BfA0b423381CE740ccb644E',
  //   community: '0x2ac3380C3c751F20A76c489689aF785aDfD220E3',
  //   followerSystem:'0xf01103E5a9909Fc0DBe8166dA7085e0285daDDcA',
  //   store: '0x85765350FF07802155a35fFf261DFfaAb0ffA366',
  //   tipper: '0x487aE425f90425a3376F3bC8A016aA1Fb6bec96f',
  //   trade: '0xC2b7f6eDecE9E5aB04C296a02bf61054487812e5',
  //   events: '0x4A6D88aBd0fd9049c1adD6757D382c1bb5bbC1D9',
  //   predict: '0x15C42Cf47D0Fe1D5314A91E5B23da35c72b129D9',
  //   apps: '0x16D02878DEA645209D64e1AC2b22131C7ee128FB',
  //   miner: '0x859F3cC26446f39Bc68DBA31197824f05716465D',
  // },
  chain42161: {
    name: 'arbitrum',
    forwarder: '0x41e6D71623FD02633C568342852154D2Cd7DBD0e',
    hup: '0x1EC0B3b802aFE596929a038f40F832EA01eCc281',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '0x2269Fb436d594902e3c38085CBB3f350532531B3',
    followerSystem: '', // The follow graph is offchain plus LUKSO's LSP26 only (config/socialGraph.js)
    community: '',
    sell: '',
    tipper: '0x0Fc1223079367ADC73F9960E48d786705e992e14',
    trade: '0x71Ce7aF80996AB5a9c265E2048c5759435131631',
    offers: '0x732794525ABFc3D799EFab72E07E1FD183bEE739',
    events: '0x88C0963857049368470E2851aFf5EDFc2D32346C',
    predict: '0x81369e32F31DDAb46F9BF3269e523A440822C748',
    apps: '',
    polls: '0x7Fc85A8484E3cf742b1690f486fb7eBd204ac1e6',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '',
    univ3Router: '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45',
    univ3Quoter: '0x61fFE014bA17989E743c5F6cB21bF9697530B21e',
    wnative: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    univ4Router: '0xA51afAFe0263b40EdaEf0Df8781eA9aa03E381a3',
    univ4PoolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    univ4Quoters: ['0x3972C00f7ed4885e145823eb7C655375d275A1C5'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
  },
  chain1868: {
    name: 'soneium',
    forwarder: '0x218D9A09134365B843777198ed211a7290bC8596',
    forwarderName: 'HupChatForwarder',
    hup: '0xD7Cc29e9DbE744dbA5978A47ffa886258410d1A2',
    status: '0xC09FbaA0aDF928d0Ff41D28c74b3b57Eb9cF27b5',
    followerSystem: '',
    community: '',
    store: '',
    tipper: '0xfECd93B665518AA84D41fDbD9ECe92E8CbA1906b',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    polls: '0x5FFb711AD7d061a501a711b3A9E1795daf0c2b5F',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
    wnative: '0x4200000000000000000000000000000000000006',
    univ4Router: '0x4cded7Edf52c8AA5259A54Ec6a3CE7C6D2a455Df',
    univ4PoolManager: '0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32',
    univ4Quoters: ['0x3972C00f7ed4885e145823eb7C655375d275A1C5'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '',
  },
  // PREDICTED CREATE2 addresses under the default salt (src/tests/deploy.html, Hup core group) —
  // confirm each has code before enabling Hedera in appChains. No LSP26 and no Universal Profiles
  // on Hedera, so follower gates stay off; no Uniswap either.
  chain295: {
    name: 'hedera',
    forwarder: '0x218D9A09134365B843777198ed211a7290bC8596',
    forwarderName: 'HupChatForwarder',
    hup: '0xD7Cc29e9DbE744dbA5978A47ffa886258410d1A2',
    status: '0xC09FbaA0aDF928d0Ff41D28c74b3b57Eb9cF27b5',
    followerSystem: '',
    community: '',
    sell: '',
    tipper: '0xfECd93B665518AA84D41fDbD9ECe92E8CbA1906b',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    polls: '0x5FFb711AD7d061a501a711b3A9E1795daf0c2b5F',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
  },
  // Core set only, CREATE2 under the default salt (same addresses as Soneium); code confirmed
  // onchain 2026-10-29.
  chain137: {
    name: 'polygon',
    forwarder: '0x218D9A09134365B843777198ed211a7290bC8596',
    forwarderName: 'HupChatForwarder',
    hup: '0xD7Cc29e9DbE744dbA5978A47ffa886258410d1A2',
    status: '0xC09FbaA0aDF928d0Ff41D28c74b3b57Eb9cF27b5',
    followerSystem: '',
    community: '',
    sell: '',
    tipper: '0xfECd93B665518AA84D41fDbD9ECe92E8CbA1906b',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    polls: '0x5FFb711AD7d061a501a711b3A9E1795daf0c2b5F',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
  },
  // Hup core at the default-salt CREATE2 addresses, as on Polygon (each confirmed onchain
  // 2026-10-29); HupSplits at its own shared address
  chain43114: {
    name: 'avalanche',
    forwarder: '0x218D9A09134365B843777198ed211a7290bC8596',
    forwarderName: 'HupChatForwarder',
    hup: '0xD7Cc29e9DbE744dbA5978A47ffa886258410d1A2',
    status: '0xC09FbaA0aDF928d0Ff41D28c74b3b57Eb9cF27b5',
    followerSystem: '',
    community: '',
    sell: '',
    tipper: '0xfECd93B665518AA84D41fDbD9ECe92E8CbA1906b',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    polls: '0x5FFb711AD7d061a501a711b3A9E1795daf0c2b5F',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '0x0e12F47E8EE3488343A68bb792C89c934c428349',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
  },
  // PREDICTED CREATE2 addresses under the default salt, as for Polygon — core set only. Confirm each
  // has code before enabling HyperEVM in appChains. No LSP26 and no Uniswap on HyperEVM.
  chain999: {
    name: 'hyperevm',
    forwarder: '0x218D9A09134365B843777198ed211a7290bC8596',
    forwarderName: 'HupChatForwarder',
    hup: '0xD7Cc29e9DbE744dbA5978A47ffa886258410d1A2',
    status: '0xC09FbaA0aDF928d0Ff41D28c74b3b57Eb9cF27b5',
    followerSystem: '',
    community: '',
    sell: '',
    tipper: '0xfECd93B665518AA84D41fDbD9ECe92E8CbA1906b',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '',
    polls: '0x5FFb711AD7d061a501a711b3A9E1795daf0c2b5F',
    fund: '',
    tasks: '',
    premium: '',
    drops: '',
    splits: '',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
  },
  chain5042: {
    name: 'arc',
    forwarder: '0xc407722d150c8a65e890096869f8015D90a89EfD',
    hup: '0xA5e73b15c1C3eE477AED682741f0324C6787bbb8',
    scheduleForwarder: SCHEDULE_FORWARDER,
    status: '',
    followerSystem: '',
    community: '',
    sell: '0x3E37500b47AC2A1fC22a6bb8F8e4f8E4267017cf',
    tipper: '',
    trade: '',
    offers: '',
    events: '',
    predict: '',
    apps: '0x81c5a8fd5771cB398e2461cEF9Abb2eCD308d4c8',
    polls: '',
    fund: '',
    tasks: '0x83971a1F8eb82Aa5F4439d75e5b8e54cE8792602',
    premium: '0x21F7a6d166735eC53880f7775F60008DBfEad4D3',
    drops: '',
    splits: '',
    nativeGate: '',
    univ3Router: '',
    univ3Quoter: '',
    // The gas coin is USDC, and this predeploy is its ERC20 face — not a wrapper. Verified
    // onchain 2026-09-18 across four live accounts: balanceOf() returns exactly native / 1e12
    // (6 decimals against the native 18), the same balance seen through a token interface. So a
    // trade here spends this address with an allowance, and never wraps: the router has no
    // WETH9 binding for it and WRAP_ETH reverts.
    wnative: '0x3600000000000000000000000000000000000000',
    nativeIsErc20: true,
    // Uniswap's v4 deployment on Arc, every address probed onchain 2026-09-18
    univ4Router: '0x4fcA4a51Ab4F23A7447b3284fBd7D73289A89Fb1',
    // A newer periphery build: its swap params carry minHopPriceX36 (lib/uniswap-v4.js)
    univ4RouterMinHopPrice: true,
    univ4PoolManager: '0x8366a39CC670B4001A1121B8F6A443A643e40951',
    univ4Quoters: ['0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94'],
    permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
    sushiV2Router: '',
  },
}

// Contracts an embedded mini app may call through hup_sessionCall, keyed by chainId then
// registry appId. Host-owned and explicit: an app absent here cannot session-call.
export const SESSION_CALL_ALLOWLIST = {
  10143: {
    // Hup Miner — its own registry listing (frame served from localhost/hupminer).
    // 4: [CONTRACTS.chain10143.miner],
  },
}
