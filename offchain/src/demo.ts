/**
 * FULL END-TO-END demo via the fhish SDK: confidential token on Algorand with REAL FHE.
 *
 *   alice mints 100 + 50  ->  encrypted balance (homomorphic add)
 *   FhishClient.encrypt(30) -> ciphertext uploaded to the gateway, handle returned
 *   alice transfers to bob on-chain (min/sub/add over ciphertexts)
 *   the relayer materializes the REAL ciphertexts from the emitted FheOp events
 *   FhishClient.decrypt(handle, signer) -> gateway verifies the requester signature + the on-chain
 *   ACL box, then decrypts: alice == 120, bob == 30, carol denied.
 *
 * Nothing is mocked: the AVM runs the symbolic ops + ACL; fhish-wasm (Zama tfhe-rs) runs the real
 * homomorphic math; decryption is signature- and ACL-authorized.
 *
 * Run: npm run demo   (LocalNet up; ~2-3 min — keygen + several ~15s homomorphic ops)
 * Set TOKEN_ARC56=<path> to run the identical flow against the puya-py contract.
 */
import 'dotenv/config'
import { AlgorandClient, Config } from '@algorandfoundation/algokit-utils'
import { AlgoAmount } from '@algorandfoundation/algokit-utils/types/amount'
import algosdk from 'algosdk'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { configureHttp } from './config'
import { FheGateway } from './gateway'
import { materializeConfirmation } from './relayer'
import { decodeLogs } from './events'
import { onChainAclAllowed } from './acl'
import { FhishClient, InProcessGateway, decryptorFromAccount, decryptorFromMnemonic } from './client'

const te = new TextEncoder()
const hx = (u: Uint8Array): string => Buffer.from(u).toString('hex')
const secs = (t: number): string => `${((Date.now() - t) / 1000).toFixed(0)}s`
const rv = (r: any): any =>
  r?.return && typeof r.return === 'object' && 'returnValue' in r.return ? r.return.returnValue : r?.return

async function main() {
  configureHttp()
  Config.configure({ populateAppCallResources: true })
  const TOKEN = 'a'.repeat(64)
  const algorand = AlgorandClient.fromConfig({
    algodConfig: { server: 'http://127.0.0.1', port: 4001, token: TOKEN },
    indexerConfig: { server: 'http://127.0.0.1', port: 8980, token: TOKEN },
    kmdConfig: { server: 'http://127.0.0.1', port: 4002, token: TOKEN },
  })

  // Deployer == alice, loaded from the funded LocalNet mnemonic (we need its key to sign decrypts).
  const envText = readFileSync(new URL('../../../.env.localnet', import.meta.url), 'utf8')
  const mnemonic = envText.match(/DEPLOYER_MNEMONIC="?([^"\n]+)"?/)![1].trim()
  const admin = algorand.account.fromMnemonic(mnemonic)
  const alice = admin.addr.toString()
  const bob = algosdk.generateAccount()
  const bobAddr = bob.addr.toString()
  const carol = algosdk.generateAccount()

  // 1) Deploy the confidential token (TOKEN_ARC56 overrides to run against the puya-py contract).
  const defaultSpec = new URL('../../fhish-ts/smart_contracts/artifacts/confidential_token/ConfidentialToken.arc56.json', import.meta.url)
  const specSrc = process.env.TOKEN_ARC56 ? resolve(process.env.TOKEN_ARC56) : defaultSpec
  console.log(`   token contract: ${process.env.TOKEN_ARC56 ? 'puya-py (' + process.env.TOKEN_ARC56 + ')' : 'puya-ts (default)'}`)
  const arc56 = JSON.parse(readFileSync(specSrc, 'utf8'))
  const factory = algorand.client.getAppFactory({ appSpec: arc56, defaultSender: admin.addr })
  const { appClient } = await factory.send.create({ method: 'createApplication', args: [te.encode('Confidential USD'), te.encode('cUSD'), 6] })
  await algorand.send.payment({ amount: AlgoAmount.Algo(5), sender: admin.addr, receiver: appClient.appAddress })
  console.log(`① ConfidentialToken deployed (app ${appClient.appId}), funded for boxes/budget`)

  // 2) Gateway boots (persistent keys) + SDK connects (fetches the public key).
  console.log('② Gateway: loading/generating FHE keys (real tfhe; ~40s first run)…')
  const gateway = new FheGateway()
  let t = Date.now()
  const { generated } = gateway.init('.fhe-keys/client.key')
  const fhish = new FhishClient(new InProcessGateway(gateway, (h, who) => onChainAclAllowed(algorand, appClient.appId, h, who)))
  await fhish.connect()
  console.log(`   keys ${generated ? 'generated' : 'loaded'} in ${secs(t)}; SDK connected`)

  const callAndMaterialize = async (method: string, args: any[], label: string) => {
    t = Date.now()
    const r = await appClient.send.call({ method, args })
    const m = materializeConfirmation(r.confirmation, gateway)
    const ops = decodeLogs(r.confirmation?.logs).filter((e) => e.name === 'FheOp' || e.name === 'TrivialEncrypt').map((e) => (e.name === 'FheOp' ? `op${e.args[0]}` : 'triv'))
    console.log(`   ${label}: ${m.materialized} ciphertexts materialized [${ops.join(',')}] in ${secs(t)}` + (m.skipped.length ? ` (skipped ${m.skipped.length})` : ''))
    return r
  }

  // 3) Mint 100 then 50 to alice — encrypted balance via homomorphic add.
  console.log('③ Minting 100 then 50 to alice (encrypted balance)…')
  await callAndMaterialize('mint', [alice, 100], 'mint 100')
  await callAndMaterialize('mint', [alice, 50], 'mint  50')

  // 4) SDK encrypts 30 under the gateway public key and uploads the ciphertext.
  console.log('④ SDK encrypts 30 and uploads ciphertext…')
  t = Date.now()
  const { handle: amtHandle } = await fhish.encrypt(30)
  console.log(`   amount handle ${hx(amtHandle).slice(0, 16)}… (encrypt+upload ${secs(t)})`)

  // 5) Confidential transfer alice -> bob.
  console.log('⑤ Confidential transfer alice → bob of the encrypted 30…')
  await callAndMaterialize('transfer', [bobAddr, amtHandle, new Uint8Array(0)], 'transfer')

  // 6) Read the encrypted balance handles, then decrypt via the SDK (signature + on-chain ACL).
  const balAliceH = rv(await appClient.send.call({ method: 'balanceHandleOf', args: [alice] })) as Uint8Array
  const balBobH = rv(await appClient.send.call({ method: 'balanceHandleOf', args: [bobAddr] })) as Uint8Array
  const aliceBal = await fhish.decrypt(balAliceH, decryptorFromMnemonic(mnemonic))
  const bobBal = await fhish.decrypt(balBobH, decryptorFromAccount(bob))

  let carolDenied = false
  try {
    await fhish.decrypt(balBobH, decryptorFromAccount(carol))
  } catch {
    carolDenied = true
  }

  console.log('\n════════ DECRYPTED BALANCES (real FHE, via SDK) ════════')
  console.log(`   alice = ${aliceBal}   (expected 120)`)
  console.log(`   bob   = ${bobBal}   (expected 30)`)
  console.log(`   carol decrypt bob's balance → ${carolDenied ? 'DENIED ✅' : 'ALLOWED ❌'}`)
  console.log('═══════════════════════════════════════════════════════')

  if (aliceBal !== 120 || bobBal !== 30 || !carolDenied) {
    console.error('\nEND-TO-END FAILED')
    process.exit(1)
  }
  console.log('\n✅ END-TO-END CONFIDENTIAL TOKEN WITH REAL FHE (via SDK): PASSED')
}

main().catch((e) => {
  console.error('\nDEMO FAILED:', e)
  process.exit(1)
})
