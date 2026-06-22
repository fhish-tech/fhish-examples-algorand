/**
 * Relayer — turns the symbolic FHE ops a contract emitted into REAL ciphertexts in the gateway.
 *
 * `materializeEvents` replays a batch of decoded ARC-28 events (in execution order) by driving the
 * gateway's FHE compute, writing each result ciphertext back under the exact handle the contract
 * computed. `runRelayer` is the production daemon: it polls the indexer for a consumer app's
 * transactions and materializes their events as they appear. Materialization is idempotent, so
 * re-seeing a transaction is harmless.
 */
import { AlgorandClient } from '@algorandfoundation/algokit-utils'
import type { DecodedEvent } from './events'
import { decodeLogs } from './events'
import { FheGateway } from './gateway'

const hx = (u: Uint8Array): string => Buffer.from(u).toString('hex')

export type MaterializeResult = { materialized: number; skipped: string[] }

export function materializeEvents(events: DecodedEvent[], gateway: FheGateway): MaterializeResult {
  let materialized = 0
  const skipped: string[] = []
  for (const ev of events) {
    if (ev.name === 'TrivialEncrypt') {
      gateway.materializeTrivial(Number(ev.args[0] as bigint), ev.args[2] as Uint8Array)
      materialized++
    } else if (ev.name === 'VerifyInput') {
      const inputHandle = ev.args[0] as Uint8Array
      if (!gateway.has(inputHandle)) skipped.push(`VerifyInput: missing uploaded ciphertext ${hx(inputHandle).slice(0, 12)}…`)
    } else if (ev.name === 'FheOp') {
      try {
        gateway.materializeOp(Number(ev.args[0] as bigint), ev.args[1] as Uint8Array, ev.args[2] as Uint8Array, ev.args[4] as Uint8Array)
        materialized++
      } catch (e) {
        skipped.push((e as Error).message)
      }
    } else if (ev.name === 'FheSelect') {
      skipped.push('FheSelect: euint select not exposed by fhish-wasm (contracts use min/max instead)')
    }
    // Mint / Transfer / Allow are app-level signals; nothing to materialize.
  }
  return { materialized, skipped }
}

/** Decode + materialize the ARC-28 logs of a single confirmed transaction (used by the demo). */
export function materializeConfirmation(confirmation: { logs?: Uint8Array[] } | undefined, gateway: FheGateway): MaterializeResult {
  return materializeEvents(decodeLogs(confirmation?.logs), gateway)
}

function toBytes(log: unknown): Uint8Array {
  if (log instanceof Uint8Array) return log
  return new Uint8Array(Buffer.from(String(log), 'base64'))
}

export interface RelayerOptions {
  algorand: AlgorandClient
  appId: number | bigint
  gateway: FheGateway
  pollMs?: number
  /** Stop predicate (for tests); return true to end the loop. */
  until?: () => boolean
  log?: (msg: string) => void
}

/** Production daemon: poll the indexer for the app's txns and materialize their events. */
export async function runRelayer(opts: RelayerOptions): Promise<void> {
  const appId = BigInt(opts.appId)
  const log = opts.log ?? (() => {})
  let nextRound = 0
  log(`relayer watching app ${appId}…`)
  while (!(opts.until?.() ?? false)) {
    let txns: any[] = []
    try {
      const res: any = await opts.algorand.client.indexer.searchForTransactions().applicationID(appId).minRound(nextRound).do()
      txns = res.transactions ?? res['transactions'] ?? []
    } catch (e) {
      log(`indexer query failed: ${(e as Error).message}`)
    }
    txns.sort((a, b) => Number((a.confirmedRound ?? a['confirmed-round'] ?? 0) - (b.confirmedRound ?? b['confirmed-round'] ?? 0)))
    for (const txn of txns) {
      const logs = (txn.logs ?? txn['logs'] ?? []).map(toBytes)
      const r = materializeEvents(decodeLogs(logs), opts.gateway)
      if (r.materialized) log(`materialized ${r.materialized} ciphertext(s) from round ${txn.confirmedRound ?? txn['confirmed-round']}`)
      const round = Number(txn.confirmedRound ?? txn['confirmed-round'] ?? 0)
      if (round + 1 > nextRound) nextRound = round + 1
    }
    await new Promise((r) => setTimeout(r, opts.pollMs ?? 1000))
  }
}
