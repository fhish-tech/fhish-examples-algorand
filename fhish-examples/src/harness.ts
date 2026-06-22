/**
 * TestNet harness for the fhish examples. Reuses the off-chain SDK (gateway/relayer/engine) from
 * ../offchain and the compiled contract specs from ../fhish-ts. Each example deploys its own app,
 * runs real on-chain calls (recording txn proofs), materializes the FHE off-chain, and decrypts.
 */
import { AlgorandClient } from '@algorandfoundation/algokit-utils'
import { AlgoAmount } from '@algorandfoundation/algokit-utils/types/amount'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import algosdk from 'algosdk'
import { configureHttp } from '../../offchain/src/config'
import { FheGateway } from '../../offchain/src/gateway'
import { materializeConfirmation } from '../../offchain/src/relayer'
import { onChainAclAllowed } from '../../offchain/src/acl'
import { encryptValueWithPublicKeyBytes } from '../../offchain/src/fhe-engine'

const LORA = 'https://lora.algokit.io/testnet'
export const txUrl = (id: string): string => `${LORA}/transaction/${id}`
export const appUrl = (id: number | bigint): string => `${LORA}/application/${id}`
export const acctUrl = (a: string): string => `${LORA}/account/${a}`

export interface TxnProof {
  label: string
  txId: string
  url: string
}
export type Signer = { addr: string; sk: Uint8Array }

// Walk up from cwd to find .env.testnet — works in the monorepo AND a standalone examples repo.
function findUp(name: string): string {
  let dir = process.cwd()
  for (let i = 0; i < 6; i++) {
    const p = resolve(dir, name)
    if (existsSync(p)) return p
    const parent = resolve(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return resolve(process.cwd(), name)
}
const rootEnvPath = findUp('.env.testnet')
const fhishTsArtifacts = resolve(process.cwd(), '..', 'fhish-ts', 'smart_contracts', 'artifacts')
const keyFile = resolve(process.cwd(), '..', 'offchain', '.fhe-keys', 'client.key')

function readEnv(key: string, fallback = ''): string {
  const env = readFileSync(rootEnvPath, 'utf8')
  return (env.match(new RegExp(`${key}=("?)([^"\\n]*)\\1`))?.[2] ?? fallback).trim()
}

const rvRaw = (r: any): any =>
  r?.return && typeof r.return === 'object' && 'returnValue' in r.return ? r.return.returnValue : r?.return
// byte[] ABI returns may come back as number[] — normalize handles to Uint8Array.
const normBytes = (v: any): any => (v instanceof Uint8Array ? v : Array.isArray(v) && v.every((x) => typeof x === 'number') ? Uint8Array.from(v) : v)
const rv = (r: any): any => normBytes(rvRaw(r))
const txIdOf = (r: any): string => r?.txIds?.[0] ?? r?.result?.txIds?.[0] ?? r?.transaction?.txID?.() ?? r?.result?.transaction?.txID?.() ?? ''

export class Harness {
  readonly algorand: AlgorandClient
  readonly mnemonic: string
  readonly deployer: Signer
  readonly gateway = new FheGateway()
  private specs: Record<string, any> = {}

  constructor() {
    configureHttp()
    this.mnemonic = readEnv('DEPLOYER_MNEMONIC')
    this.algorand = AlgorandClient.fromConfig({
      algodConfig: { server: readEnv('ALGOD_SERVER', 'https://testnet-api.algonode.cloud'), port: 443, token: '' },
      indexerConfig: { server: readEnv('INDEXER_SERVER', 'https://testnet-idx.algonode.cloud'), port: 443, token: '' },
    })
    this.algorand.account.fromMnemonic(this.mnemonic) // register signer
    const a = algosdk.mnemonicToSecretKey(this.mnemonic)
    this.deployer = { addr: a.addr.toString(), sk: a.sk }
  }

  /** Generate the FHE keyset once (loads the persisted key if present). */
  initFhe(): { generated: boolean } {
    return this.gateway.init(keyFile)
  }

  publicKeyBytes(): Uint8Array {
    return this.gateway.publicKey()
  }

  private spec(name: 'FheCoprocessor' | 'ConfidentialToken'): any {
    if (!this.specs[name]) {
      const dir = name === 'FheCoprocessor' ? 'fhe_coprocessor' : 'confidential_token'
      this.specs[name] = JSON.parse(readFileSync(resolve(fhishTsArtifacts, dir, `${name}.arc56.json`), 'utf8'))
    }
    return this.specs[name]
  }

  /** Deploy a fresh instance of a contract on TestNet, fund its app account, return a proof. */
  async deploy(
    name: 'FheCoprocessor' | 'ConfidentialToken',
    createArgs?: any[],
    fundAlgo = 0.4,
  ): Promise<{ appClient: any; appId: number; proof: TxnProof }> {
    const factory = this.algorand.client.getAppFactory({ appSpec: this.spec(name), defaultSender: this.deployer.addr })
    const res = createArgs
      ? await factory.send.create({ method: 'createApplication', args: createArgs })
      : await factory.send.bare.create()
    const appClient = res.appClient
    const appId = Number(appClient.appId)
    await this.algorand.send.payment({ amount: AlgoAmount.Algo(fundAlgo), sender: this.deployer.addr, receiver: appClient.appAddress })
    return { appClient, appId, proof: { label: `deploy ${name}`, txId: txIdOf(res), url: txUrl(txIdOf(res)) } }
  }

  /** Send a method call (unique note avoids duplicate-txn rejection), record + materialize it. */
  async call(appClient: any, method: string, args: any[], label: string): Promise<{ value: any; proof: TxnProof }> {
    const r = await appClient.send.call({ method, args, note: new Uint8Array(randomBytes(8)) })
    materializeConfirmation(r.confirmation, this.gateway)
    return { value: rv(r), proof: { label, txId: txIdOf(r), url: txUrl(txIdOf(r)) } }
  }

  /** Read a readonly method (simulate; no txn). */
  async read(appClient: any, method: string, args: any[]): Promise<any> {
    return rv(await appClient.send.call({ method, args }))
  }

  /** Encrypt a value under the gateway public key (client-side) and upload it; return the handle. */
  encrypt(value: number): Uint8Array {
    return this.gateway.uploadCiphertext(encryptValueWithPublicKeyBytes(value, this.publicKeyBytes()))
  }

  randomAccount(): Signer {
    const a = algosdk.generateAccount()
    return { addr: a.addr.toString(), sk: a.sk }
  }

  /** Decrypt a handle as `signer`: signs the handle, gateway checks the signature + on-chain ACL. */
  async decrypt(handle: Uint8Array, signer: Signer, appId: number): Promise<number> {
    const sig = algosdk.signBytes(handle, signer.sk)
    if (!algosdk.verifyBytes(handle, sig, signer.addr)) throw new Error('bad signature')
    if (!(await onChainAclAllowed(this.algorand, appId, handle, signer.addr))) throw new Error('on-chain ACL denied')
    return this.gateway.decryptFor(handle, async () => true, signer.addr)
  }
}
