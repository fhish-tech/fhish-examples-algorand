import { describe, it, expect } from 'vitest'
import algosdk from 'algosdk'
import { sha512_256 } from 'js-sha512'
import { decodeLogs } from '../src/events'

/** Build an ARC-28 log exactly as puya does: sha512_256("Name(types)")[0:4] ‖ abi_encode(args). */
function arc28Log(name: string, argTypes: string, values: algosdk.ABIValue[]): Uint8Array {
  const prefix = Uint8Array.from(sha512_256.array(`${name}(${argTypes})`).slice(0, 4))
  const body = algosdk.ABIType.from(`(${argTypes})`).encode(values)
  return new Uint8Array([...prefix, ...body])
}

describe('ARC-28 event decoding', () => {
  it('decodes TrivialEncrypt(uint64,uint64,byte[])', () => {
    const handle = new Uint8Array(32).fill(7)
    const [ev] = decodeLogs([arc28Log('TrivialEncrypt', 'uint64,uint64,byte[]', [100n, 3n, handle])])
    expect(ev.name).toBe('TrivialEncrypt')
    expect(ev.args[0]).toBe(100n)
    expect(ev.args[1]).toBe(3n)
    expect(Buffer.from(ev.args[2] as Uint8Array)).toEqual(Buffer.from(handle))
  })

  it('decodes FheOp(uint64,byte[],byte[],uint64,byte[]) — operands + result', () => {
    const lhs = new Uint8Array(32).fill(1)
    const rhs = new Uint8Array(32).fill(2)
    const res = new Uint8Array(32).fill(3)
    const [ev] = decodeLogs([arc28Log('FheOp', 'uint64,byte[],byte[],uint64,byte[]', [1n, lhs, rhs, 0n, res])])
    expect(ev.name).toBe('FheOp')
    expect(ev.args[0]).toBe(1n) // OP_ADD
    expect(Buffer.from(ev.args[4] as Uint8Array)).toEqual(Buffer.from(res))
  })

  it('skips non-event logs (e.g. the 0x151f7c75 ABI-return prefix)', () => {
    expect(decodeLogs([new Uint8Array([0x15, 0x1f, 0x7c, 0x75, 1, 2, 3])])).toEqual([])
  })
})
