import { decodeEventLog, erc20Abi, formatUnits, parseAbi } from 'viem'
import { publicClient } from '@/lib/launchpad/market'
import { messageIdFrom } from '@/lib/launchpad/delivery'
const token = '0xf4Ab0a99d3A8a448F5d9804E367D5AAa415BFeb5'
const hash = '0x29ccae1cf0b1a2d3559c205602d2e9755733c439cb45937d8606d38b4031cb3d'
const rh = publicClient('robinhood')
const r = await rh.getTransactionReceipt({ hash })
const tx = await rh.getTransaction({ hash })
console.log('status', r.status, 'from', r.from, 'to', r.to, 'block', r.blockNumber, 'value(fee) ETH', formatUnits(tx.value, 18))
for (const log of r.logs) {
  if (log.address.toLowerCase() !== token.toLowerCase()) continue
  try { const e = decodeEventLog({ abi: erc20Abi, ...log }); console.log('token', e.eventName, e.args.from, '->', e.args.to, formatUnits(e.args.value, 18)) } catch {}
}
try { console.log('CCIP message id', messageIdFrom(r)) } catch (e) { console.log('messageId?', e.message) }
const block = await rh.getBlock({ blockNumber: r.blockNumber })
console.log('sent at', new Date(Number(block.timestamp) * 1000).toISOString(), 'now', new Date().toISOString())
const base = publicClient('base')
const latest = await base.getBlockNumber()
const logs = await base.getLogs({ address: token, event: parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)'])[0], args: { from: '0x0000000000000000000000000000000000000000', to: r.from }, fromBlock: latest - 9000n, toBlock: latest }).catch((e) => { console.log('base logs failed', e.shortMessage); return [] })
console.log('Base mints to sender in last ~5h:', logs.map((l) => formatUnits(l.args.value, 18) + ' @ block ' + l.blockNumber + ' ' + l.transactionHash))
console.log('balances  robinhood', formatUnits(await rh.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [r.from] }), 18), ' base', formatUnits(await base.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [r.from] }), 18))
