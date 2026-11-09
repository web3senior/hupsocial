# HUP token

Contracts that exist only for $HUP. They are not part of the launchpad stack: `/admin/launchpad`
no longer places them, and a launchpad factory pays its protocol fees straight to the recipient
named at deployment.

## HupFeeSplitter

`HupFeeSplitter.sol` (events and errors in `IHupFeeSplitter.sol`, tests in `HupFeeSplitter.t.sol`)
was a launchpad locker's protocol fee recipient. It paid the treasury a fixed share of every
protocol fee at once and held the rest for $HUP buybacks, which could only ever leave to a vault
made by `HupBuybackVaultFactory` (`../launchpad/src`). Launch-coin fees were sold for the pair
asset by its keeper through `convert`.

One copy is live: `0x0C3d1754809BcC187051c7Ab4E3B4b3aabb4050f` on Base and Robinhood Chain, the
protocol recipient of the `hup-launchpad-4` factories (treasury and keeper
`0x20e229667Cec8A0e9D3C6Fb89693B2a44ec2C50e`, 50% held for buybacks). Its held share can only
leave through `setBuybackVault` (treasury, once) and then `fund`.

## Building

These files sit outside the launchpad Foundry project, so `forge` there no longer compiles them.
They still import its remapped dependencies (`@openzeppelin`, `@uniswap/v4-core`) and the test
reuses `../launchpad/test/HupLaunchpad.t.sol`. To build or test them, copy them back into
`../launchpad/src` and `../launchpad/test`, or give this folder the launchpad's `foundry.toml`
remappings.
