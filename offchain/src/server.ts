/**
 * fhish coprocessor — the production off-chain service (HTTP gateway + relayer in one process).
 *
 *   - holds the FHE keys (persisted) and the ciphertext store, does the real tfhe compute
 *   - GET  /public-key            -> the FHE public key (clients encrypt with it)
 *   - POST /ciphertext            -> upload an input ciphertext, get its handle
 *   - GET  /ciphertext/:handle    -> fetch a materialized ciphertext
 *   - POST /decrypt               -> { handle, requester, signature, appId } -> plaintext,
 *                                    gated by (a) a valid requester signature over the handle and
 *                                    (b) the on-chain ACL (box existence).
 *   - background relayer loop watches APP_ID (if set) and materializes its FheOp events.
 *
 * Run: APP_ID=<id> npm run gateway     (LocalNet defaults; first boot ~40s for keygen)
 */
import 'dotenv/config'
import express from 'express'
import algosdk from 'algosdk'
import { configureHttp, loadConfig, makeAlgorand } from './config'
import { FheGateway } from './gateway'
import { runRelayer } from './relayer'
import { onChainAclAllowed } from './acl'

configureHttp()
const cfg = loadConfig()
const algorand = makeAlgorand(cfg)

const gateway = new FheGateway()
console.log('Coprocessor: loading/generating FHE keys (~40s on first run)…')
const { generated } = gateway.init(cfg.keyFile)
console.log(`Coprocessor: keys ${generated ? 'generated + persisted to ' + cfg.keyFile : 'loaded from ' + cfg.keyFile}`)

const watchAppId = process.env.APP_ID ? Number(process.env.APP_ID) : undefined
if (watchAppId) {
  void runRelayer({ algorand, appId: watchAppId, gateway, log: (m) => console.log('[relayer]', m) }).catch((e) =>
    console.error('relayer crashed:', e),
  )
}

const toHex = (u: Uint8Array): string => '0x' + Buffer.from(u).toString('hex')
const unhex = (s: unknown): Uint8Array => new Uint8Array(Buffer.from(String(s).replace(/^0x/, ''), 'hex'))

const app = express()
app.use(express.json({ limit: '50mb' }))

app.get('/health', (_req, res) => res.json({ ok: true, ciphertexts: gateway.size(), watching: watchAppId ?? null }))
app.get('/public-key', (_req, res) => res.json({ publicKey: toHex(gateway.publicKey()), scheme: 'tfhe/FhisUint32' }))

app.post('/ciphertext', (req, res) => {
  try {
    res.json({ handle: toHex(gateway.uploadCiphertext(unhex(req.body.ciphertext))) })
  } catch (e) {
    res.status(400).json({ error: (e as Error).message })
  }
})

app.get('/ciphertext/:handle', (req, res) => {
  const ct = gateway.getCiphertext(req.params.handle.replace(/^0x/, ''))
  if (!ct) return res.status(404).json({ error: 'not materialized' })
  res.json({ ciphertext: toHex(ct) })
})

app.post('/decrypt', async (req, res) => {
  try {
    const handle = unhex(req.body.handle)
    const requester = String(req.body.requester)
    const signature = unhex(req.body.signature)
    const appId = Number(req.body.appId)
    if (!algosdk.verifyBytes(handle, signature, requester)) return res.status(401).json({ error: 'bad requester signature' })
    if (!(await onChainAclAllowed(algorand, appId, handle, requester))) return res.status(403).json({ error: 'not authorized by on-chain ACL' })
    const plaintext = await gateway.decryptFor(handle, async () => true, requester) // authorized above
    res.json({ plaintext })
  } catch (e) {
    res.status(400).json({ error: (e as Error).message })
  }
})

app.listen(cfg.gatewayPort, '127.0.0.1', () => console.log(`fhish coprocessor on http://127.0.0.1:${cfg.gatewayPort}`))
