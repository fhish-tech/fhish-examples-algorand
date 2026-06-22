/**
 * ARC-28 event decoding for the fhish contracts' app-call logs.
 *
 * Each emitted event is logged as: sha512_256("Name(types)")[0:4] ‖ abi_encode(args...).
 * The relayer reads these from transaction logs to know which FHE ops to materialize.
 */
import algosdk from 'algosdk'
import { sha512_256 } from 'js-sha512'

type EventDef = { name: string; tuple: algosdk.ABITupleType; prefix: string }

function def(name: string, argTypes: string): EventDef {
  const sig = `${name}(${argTypes})`
  const prefix = Buffer.from(sha512_256.array(sig).slice(0, 4)).toString('hex')
  return { name, tuple: algosdk.ABIType.from(`(${argTypes})`) as algosdk.ABITupleType, prefix }
}

// Signatures must match the events emitted by FheLib / ConfidentialToken.
const EVENTS: EventDef[] = [
  def('TrivialEncrypt', 'uint64,uint64,byte[]'),
  def('VerifyInput', 'byte[],address,byte[]'),
  def('FheOp', 'uint64,byte[],byte[],uint64,byte[]'),
  def('FheSelect', 'byte[],byte[],byte[],byte[]'),
  def('Allow', 'byte[],address'),
  def('Mint', 'address,uint64,byte[]'),
  def('Transfer', 'address,address,byte[]'),
]
const BY_PREFIX = new Map(EVENTS.map((e) => [e.prefix, e]))

export type DecodedEvent = { name: string; args: algosdk.ABIValue[] }

export function decodeLog(log: Uint8Array): DecodedEvent | null {
  if (log.length < 4) return null
  const prefix = Buffer.from(log.subarray(0, 4)).toString('hex')
  const e = BY_PREFIX.get(prefix)
  if (!e) return null // e.g. the 0x151f7c75 ABI-return log
  // slice (copy), NOT subarray (view): algosdk's decoder is byteOffset-unsafe and would read
  // from the underlying buffer's start (including the 4-byte prefix), corrupting dynamic offsets.
  const args = e.tuple.decode(log.slice(4)) as algosdk.ABIValue[]
  return { name: e.name, args }
}

export function decodeLogs(logs: readonly Uint8Array[] | undefined): DecodedEvent[] {
  const out: DecodedEvent[] = []
  for (const l of logs ?? []) {
    const d = decodeLog(l)
    if (d) out.push(d)
  }
  return out
}
