/** Environment-driven configuration for the off-chain fhish services (LocalNet defaults). */
import { AlgorandClient } from '@algorandfoundation/algokit-utils'
import { setGlobalDispatcher, Agent } from 'undici'

const LOCALNET_TOKEN = 'a'.repeat(64)

export interface FhishConfig {
  algod: { server: string; port: number; token: string }
  indexer: { server: string; port: number; token: string }
  kmd: { server: string; port: number; token: string }
  gatewayUrl: string
  gatewayPort: number
  /** Shared secret the relayer presents to the gateway for privileged (materialize) calls. */
  relayerSecret: string
  /** Path to the persisted FHE client (secret) key — the gateway's long-lived identity. */
  keyFile: string
}

export function loadConfig(): FhishConfig {
  // Use 127.0.0.1, never "localhost": Node resolves localhost to IPv6 ::1, which LocalNet rejects.
  const host = process.env.ALGO_HOST ?? 'http://127.0.0.1'
  return {
    algod: { server: process.env.ALGOD_SERVER ?? host, port: Number(process.env.ALGOD_PORT ?? 4001), token: process.env.ALGOD_TOKEN ?? LOCALNET_TOKEN },
    indexer: { server: process.env.INDEXER_SERVER ?? host, port: Number(process.env.INDEXER_PORT ?? 8980), token: process.env.INDEXER_TOKEN ?? LOCALNET_TOKEN },
    kmd: { server: process.env.KMD_SERVER ?? host, port: Number(process.env.KMD_PORT ?? 4002), token: process.env.KMD_TOKEN ?? LOCALNET_TOKEN },
    gatewayUrl: process.env.GATEWAY_URL ?? `http://127.0.0.1:${process.env.GATEWAY_PORT ?? 8090}`,
    gatewayPort: Number(process.env.GATEWAY_PORT ?? 8090),
    relayerSecret: process.env.FHISH_RELAYER_SECRET ?? 'fhish-localnet-secret',
    keyFile: process.env.FHE_KEY_FILE ?? '.fhe-keys/client.key',
  }
}

export function makeAlgorand(cfg: FhishConfig = loadConfig()): AlgorandClient {
  return AlgorandClient.fromConfig({ algodConfig: cfg.algod, indexerConfig: cfg.indexer, kmdConfig: cfg.kmd })
}

/**
 * Disable HTTP keep-alive. FHE ops are slow (~15s) and keygen ~40s; during those gaps algod
 * silently closes idle keep-alive sockets, so reusing one throws "other side closed". Every
 * service/SDK that talks to algod across FHE work must call this once at startup.
 */
export function configureHttp(): void {
  setGlobalDispatcher(new Agent({ keepAliveTimeout: 1, keepAliveMaxTimeout: 1, connect: { timeout: 60_000 } }))
}
