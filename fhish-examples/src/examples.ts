/**
 * 10 confidential-dApp examples for fhish on Algorand. Each deploys its own app to TestNet, runs
 * real on-chain calls, and decrypts the result off-chain. Add more by appending to EXAMPLES.
 */
import { Harness, appUrl, type TxnProof } from './harness'

const EUINT32 = 3
const te = new TextEncoder()

export interface ExampleResult {
  appId: number
  appUrl: string
  txns: TxnProof[]
  outputs: Record<string, string | number>
}
export interface Example {
  id: string
  title: string
  description: string
  contract: 'FheCoprocessor' | 'ConfidentialToken'
  run: (h: Harness) => Promise<ExampleResult>
}

export const EXAMPLES: Example[] = [
  {
    id: '01-homomorphic-add',
    title: 'Homomorphic addition (5 + 7)',
    description: 'Encrypt two constants, add the ciphertexts on-chain (symbolic) + off-chain (tfhe), decrypt 12.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor')
      const a = await h.call(appClient, 'trivialEncrypt', [5, EUINT32], 'trivialEncrypt(5)')
      const b = await h.call(appClient, 'trivialEncrypt', [7, EUINT32], 'trivialEncrypt(7)')
      const sum = await h.call(appClient, 'fheAdd', [a.value, b.value], 'fheAdd')
      const out = await h.decrypt(sum.value, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns: [dp, a.proof, b.proof, sum.proof], outputs: { 'decrypt(5 + 7)': out } }
    },
  },
  {
    id: '02-homomorphic-multiply',
    title: 'Homomorphic multiply (6 × 7) — e.g. price × qty',
    description: 'Multiply two encrypted values; decrypt 42.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor')
      const a = await h.call(appClient, 'trivialEncrypt', [6, EUINT32], 'trivialEncrypt(6)')
      const b = await h.call(appClient, 'trivialEncrypt', [7, EUINT32], 'trivialEncrypt(7)')
      const prod = await h.call(appClient, 'fheMul', [a.value, b.value], 'fheMul')
      const out = await h.decrypt(prod.value, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns: [dp, a.proof, b.proof, prod.proof], outputs: { 'decrypt(6 × 7)': out } }
    },
  },
  {
    id: '03-encrypted-user-input',
    title: 'Real encrypted user input (client-side public-key encryption)',
    description: 'Client encrypts 30 under the gateway public key, uploads it, contract verifies the input handle, then fheAdd(30, 12) = 42.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor')
      const inputHandle = h.encrypt(30) // client-side encryption + upload
      const v = await h.call(appClient, 'verifyInput', [inputHandle, new Uint8Array(0), EUINT32], 'verifyInput(enc 30)')
      const twelve = await h.call(appClient, 'trivialEncrypt', [12, EUINT32], 'trivialEncrypt(12)')
      const sum = await h.call(appClient, 'fheAdd', [v.value, twelve.value], 'fheAdd')
      const out = await h.decrypt(sum.value, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns: [dp, v.proof, twelve.proof, sum.proof], outputs: { 'decrypt(enc(30) + 12)': out } }
    },
  },
  {
    id: '04-private-aggregator',
    title: 'Confidential aggregation (sum of encrypted inputs)',
    description: 'Sum [10, 20, 30, 40] homomorphically; decrypt 100. Pattern for private analytics / payroll totals.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor', undefined, 0.6)
      const txns = [dp]
      let acc = (await pushed(txns, h.call(appClient, 'trivialEncrypt', [10, EUINT32], 'trivialEncrypt(10)'))).value
      for (const n of [20, 30, 40]) {
        const e = await pushed(txns, h.call(appClient, 'trivialEncrypt', [n, EUINT32], `trivialEncrypt(${n})`))
        acc = (await pushed(txns, h.call(appClient, 'fheAdd', [acc, e.value], `fheAdd(+${n})`))).value
      }
      const out = await h.decrypt(acc, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns, outputs: { 'decrypt(10+20+30+40)': out } }
    },
  },
  {
    id: '05-sealed-bid-highest',
    title: 'Sealed-bid auction — highest encrypted bid wins',
    description: 'Encrypted bids [45, 80, 30]; fheMax reveals only the winning amount 80.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor', undefined, 0.5)
      const txns = [dp]
      let best = (await pushed(txns, h.call(appClient, 'trivialEncrypt', [45, EUINT32], 'bid(45)'))).value
      for (const n of [80, 30]) {
        const e = await pushed(txns, h.call(appClient, 'trivialEncrypt', [n, EUINT32], `bid(${n})`))
        best = (await pushed(txns, h.call(appClient, 'fheMax', [best, e.value], `fheMax`))).value
      }
      const out = await h.decrypt(best, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns, outputs: { 'winning bid': out } }
    },
  },
  {
    id: '06-lowest-offer',
    title: 'Lowest sealed offer (floor price)',
    description: 'Encrypted offers [45, 80, 30]; fheMin reveals only 30.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor', undefined, 0.5)
      const txns = [dp]
      let lo = (await pushed(txns, h.call(appClient, 'trivialEncrypt', [45, EUINT32], 'offer(45)'))).value
      for (const n of [80, 30]) {
        const e = await pushed(txns, h.call(appClient, 'trivialEncrypt', [n, EUINT32], `offer(${n})`))
        lo = (await pushed(txns, h.call(appClient, 'fheMin', [lo, e.value], `fheMin`))).value
      }
      const out = await h.decrypt(lo, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns, outputs: { 'lowest offer': out } }
    },
  },
  {
    id: '07-confidential-threshold',
    title: 'Confidential threshold check (100 ≥ 50 ?)',
    description: 'Homomorphic comparison returns an encrypted boolean; decrypt 1 (true). Pattern for "balance ≥ limit?" without revealing the balance.',
    contract: 'FheCoprocessor',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('FheCoprocessor')
      const a = await h.call(appClient, 'trivialEncrypt', [100, EUINT32], 'trivialEncrypt(100)')
      const b = await h.call(appClient, 'trivialEncrypt', [50, EUINT32], 'trivialEncrypt(50)')
      const ge = await h.call(appClient, 'fheGe', [a.value, b.value], 'fheGe')
      const out = await h.decrypt(ge.value, h.deployer, appId) // ebool -> 0/1
      return { appId, appUrl: appUrl(appId), txns: [dp, a.proof, b.proof, ge.proof], outputs: { 'decrypt(100 ≥ 50)': out } }
    },
  },
  {
    id: '08-confidential-token-mint',
    title: 'Confidential token — encrypted mint',
    description: 'Issue 1000 encrypted units; only the holder can decrypt the balance (1000).',
    contract: 'ConfidentialToken',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('ConfidentialToken', [te.encode('Demo USD'), te.encode('dUSD'), 6])
      const m = await h.call(appClient, 'mint', [h.deployer.addr, 1000], 'mint(1000)')
      const balH = await h.read(appClient, 'balanceHandleOf', [h.deployer.addr])
      const bal = await h.decrypt(balH, h.deployer, appId)
      return { appId, appUrl: appUrl(appId), txns: [dp, m.proof], outputs: { 'holder balance': bal } }
    },
  },
  {
    id: '09-confidential-transfer',
    title: 'Confidential token — private transfer',
    description: 'Mint 1000 to alice, transfer an encrypted 250 to bob; decrypt alice 750, bob 250. Amounts never appear on-chain.',
    contract: 'ConfidentialToken',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('ConfidentialToken', [te.encode('Demo USD'), te.encode('dUSD'), 6], 0.6)
      const bob = h.randomAccount()
      const m = await h.call(appClient, 'mint', [h.deployer.addr, 1000], 'mint(1000 to alice)')
      const amt = h.encrypt(250)
      const t = await h.call(appClient, 'transfer', [bob.addr, amt, new Uint8Array(0)], 'transfer(enc 250 -> bob)')
      const aliceBal = await h.decrypt(await h.read(appClient, 'balanceHandleOf', [h.deployer.addr]), h.deployer, appId)
      const bobBal = await h.decrypt(await h.read(appClient, 'balanceHandleOf', [bob.addr]), bob, appId)
      return { appId, appUrl: appUrl(appId), txns: [dp, m.proof, t.proof], outputs: { 'alice balance': aliceBal, 'bob balance': bobBal } }
    },
  },
  {
    id: '10-decryption-acl',
    title: 'Per-account decryption ACL',
    description: 'After minting 500 to the holder, the holder decrypts (500) but an unrelated account is denied on-chain.',
    contract: 'ConfidentialToken',
    async run(h) {
      const { appClient, appId, proof: dp } = await h.deploy('ConfidentialToken', [te.encode('Demo USD'), te.encode('dUSD'), 6])
      const m = await h.call(appClient, 'mint', [h.deployer.addr, 500], 'mint(500)')
      const balH = await h.read(appClient, 'balanceHandleOf', [h.deployer.addr])
      const owner = await h.decrypt(balH, h.deployer, appId)
      let strangerDenied = false
      try {
        await h.decrypt(balH, h.randomAccount(), appId)
      } catch {
        strangerDenied = true
      }
      return { appId, appUrl: appUrl(appId), txns: [dp, m.proof], outputs: { 'owner decrypts': owner, 'stranger denied': strangerDenied ? 'yes' : 'NO' } }
    },
  },
]

// helper: run a call, push its proof into `txns`, return the call result
async function pushed(txns: TxnProof[], p: Promise<{ value: any; proof: TxnProof }>): Promise<{ value: any; proof: TxnProof }> {
  const r = await p
  txns.push(r.proof)
  return r
}
