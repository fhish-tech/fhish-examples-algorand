import { describe, it, expect } from 'vitest'
import algosdk from 'algosdk'
import { createHash } from 'node:crypto'
import { aclBoxName, pubKeyOf } from '../src/acl'

describe('on-chain ACL box name', () => {
  it('matches the contract derivation: "a" ‖ sha256(handle ‖ account pubkey)', () => {
    const acct = algosdk.generateAccount()
    const addr = acct.addr.toString()
    const handle = new Uint8Array(32).fill(9)
    const expected = Buffer.concat([
      Buffer.from('a'),
      createHash('sha256').update(Buffer.concat([Buffer.from(handle), Buffer.from(pubKeyOf(addr))])).digest(),
    ])
    expect(Buffer.from(aclBoxName(handle, addr))).toEqual(expected)
    expect(aclBoxName(handle, addr).length).toBe(33) // 1-byte prefix + 32-byte hash, under the 64-byte box-name limit
  })
})
