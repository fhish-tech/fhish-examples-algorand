/**
 * Real-FHE integration tests (no chain): the engine, the relayer materialization, and the SDK
 * encrypt/decrypt path with signature + ACL authorization. Uses one keygen for the whole file.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import algosdk from 'algosdk'
import { createHash } from 'node:crypto'
import {
  initFheEngine, encryptValueWithPublicKeyBytes, encryptTrivial, decryptU32, applyBinaryOp, getPublicKeyBytes, OP,
} from '../src/fhe-engine'
import { FheGateway } from '../src/gateway'
import { materializeEvents } from '../src/relayer'
import type { DecodedEvent } from '../src/events'
import { FhishClient, InProcessGateway, decryptorFromAccount } from '../src/client'

// off-chain twins of the contract's handle math
const itob = (n: bigint): Uint8Array => {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, n, false)
  return b
}
const cat = (...a: Uint8Array[]): Uint8Array => {
  const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0))
  let p = 0
  for (const x of a) { o.set(x, p); p += x.length }
  return o
}
const makeHandle = (pre: Uint8Array, type: number): Uint8Array =>
  cat(new Uint8Array(createHash('sha256').update(pre).digest()).subarray(0, 31), new Uint8Array([type]))

describe('real FHE engine + relayer + SDK', () => {
  beforeAll(() => initFheEngine(), 120_000)

  it('homomorphic add / min / sub decrypt correctly', () => {
    const pk = getPublicKeyBytes()
    expect(decryptU32(applyBinaryOp(OP.ADD, encryptValueWithPublicKeyBytes(5, pk), encryptValueWithPublicKeyBytes(7, pk)))).toBe(12)
    expect(decryptU32(applyBinaryOp(OP.MIN, encryptTrivial(30), encryptTrivial(150)))).toBe(30)
    expect(decryptU32(applyBinaryOp(OP.SUB, encryptTrivial(150), encryptTrivial(30)))).toBe(120)
  })

  it('relayer materializes a tx graph; gateway decrypts the result (100 + 50 = 150)', () => {
    const gw = new FheGateway()
    const hA = makeHandle(cat(itob(200n), itob(100n), itob(3n)), 3) // trivial 100
    const hB = makeHandle(cat(itob(200n), itob(50n), itob(3n)), 3) // trivial 50
    const hC = makeHandle(cat(itob(1n), hA, hB, itob(0n)), 3) // add(hA, hB)
    const events: DecodedEvent[] = [
      { name: 'TrivialEncrypt', args: [100n, 3n, hA] },
      { name: 'TrivialEncrypt', args: [50n, 3n, hB] },
      { name: 'FheOp', args: [1n, hA, hB, 0n, hC] },
    ]
    const r = materializeEvents(events, gw)
    expect(r.materialized).toBe(3)
    expect(decryptU32(gw.getCiphertext(hC)!)).toBe(150)
  })

  it('SDK encrypt + ACL/signature-gated decrypt', async () => {
    const gw = new FheGateway()
    const allowed = new Set<string>()
    const fhish = new FhishClient(new InProcessGateway(gw, async (_h, who) => allowed.has(who)))
    await fhish.connect()

    const { handle } = await fhish.encrypt(42)
    const alice = algosdk.generateAccount()
    const bob = algosdk.generateAccount()
    allowed.add(alice.addr.toString())

    expect(await fhish.decrypt(handle, decryptorFromAccount(alice))).toBe(42) // authorized
    await expect(fhish.decrypt(handle, decryptorFromAccount(bob))).rejects.toThrow() // not in ACL
  })
})
