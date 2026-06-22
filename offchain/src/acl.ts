/**
 * On-chain ACL check, app-agnostic. Every FheLib-based contract stores permissions in a BoxMap
 * with key prefix "a" and key sha256(handle || account.pubkey). The gateway authorizes a decrypt
 * by checking that this box exists — no contract-specific method needed (works for FheCoprocessor,
 * ConfidentialToken, or any consumer).
 */
import algosdk from 'algosdk'
import { createHash } from 'node:crypto'
import { AlgorandClient } from '@algorandfoundation/algokit-utils'

export function pubKeyOf(addr: string): Uint8Array {
  return algosdk.decodeAddress(addr).publicKey
}

/** Box name = "a" || sha256(handle || account pubkey). */
export function aclBoxName(handle: Uint8Array, requester: string): Uint8Array {
  const key = createHash('sha256').update(Buffer.concat([Buffer.from(handle), Buffer.from(pubKeyOf(requester))])).digest()
  return new Uint8Array(Buffer.concat([Buffer.from('a'), key]))
}

export async function onChainAclAllowed(
  algorand: AlgorandClient,
  appId: number | bigint,
  handle: Uint8Array,
  requester: string,
): Promise<boolean> {
  try {
    await algorand.client.algod.getApplicationBoxByName(BigInt(appId), aclBoxName(handle, requester)).do()
    return true
  } catch {
    return false
  }
}
