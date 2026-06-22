import { setGlobalDispatcher, Agent } from 'undici'
setGlobalDispatcher(new Agent({ keepAliveTimeout: 1, keepAliveMaxTimeout: 1 }))
import { AlgorandClient, Config } from '@algorandfoundation/algokit-utils'
import { AlgoAmount } from '@algorandfoundation/algokit-utils/types/amount'
import { readFileSync } from 'node:fs'
import { sha512_256 } from 'js-sha512'

const TOKEN = 'a'.repeat(64)
const te = new TextEncoder()
Config.configure({ populateAppCallResources: true })
const algorand = AlgorandClient.fromConfig({
  algodConfig: { server: 'http://127.0.0.1', port: 4001, token: TOKEN },
  kmdConfig: { server: 'http://127.0.0.1', port: 4002, token: TOKEN },
})
const admin = await algorand.account.fromEnvironment('DEPLOYER')
const arc56 = JSON.parse(readFileSync(new URL('../../fhish-ts/smart_contracts/artifacts/confidential_token/ConfidentialToken.arc56.json', import.meta.url), 'utf8'))
const factory = algorand.client.getAppFactory({ appSpec: arc56, defaultSender: admin.addr })
const { appClient } = await factory.send.create({ method: 'createApplication', args: [te.encode('T'), te.encode('T'), 6] })
await algorand.send.payment({ amount: AlgoAmount.Algo(5), sender: admin.addr, receiver: appClient.appAddress })

const r = await appClient.send.call({ method: 'mint', args: [admin.addr.toString(), 100] })
const logs = ((r.confirmation as any)?.logs as Uint8Array[]) ?? []
console.log('num logs:', logs.length)
for (const l of logs) {
  console.log(`  len=${l.length} prefix=${Buffer.from(l.subarray(0, 4)).toString('hex')} body=${Buffer.from(l.subarray(4)).toString('hex')}`)
}
console.log('--- decode via events.ts ---')
const { decodeLogs } = await import('./events')
for (const d of decodeLogs(logs)) {
  console.log(`  ${d.name}: ${d.args.map((a) => (a instanceof Uint8Array ? Buffer.from(a).toString('hex').slice(0, 12) + '…' : String(a))).join(', ')}`)
}
