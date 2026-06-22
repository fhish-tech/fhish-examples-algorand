/**
 * fhish client SDK — the developer-facing entry point.
 *
 * Encrypts inputs for a confidential contract under the gateway's public key, uploads the
 * ciphertext, and decrypts your own handles with real authorization: the requester signs the
 * handle with their Algorand key (proving identity) and the gateway additionally checks the
 * on-chain ACL (`canDecrypt`) before revealing any plaintext.
 *
 * The gateway is reached through a `GatewayTransport` so the same SDK works embedded (in-process,
 * for tests/demos) or against a running HTTP gateway service (production).
 */
import algosdk from 'algosdk'
import { FheGateway } from './gateway'
import { encryptValueWithPublicKeyBytes, TYPE } from './fhe-engine'

const hx = (u: Uint8Array): string => Buffer.from(u).toString('hex')
const unhex = (s: string): Uint8Array => new Uint8Array(Buffer.from(s.replace(/^0x/, ''), 'hex'))

/** The crypto service the SDK depends on. */
export interface GatewayTransport {
  getPublicKey(): Promise<Uint8Array>
  uploadCiphertext(ct: Uint8Array, type?: number): Promise<Uint8Array> // -> handle
  /** Decrypt `handle` for `requester`, who proves identity by signing the handle bytes. */
  decrypt(handle: Uint8Array, requester: string, signature: Uint8Array): Promise<number>
}

/** Authorizes a decryption against the on-chain ACL (e.g. via the contract's `canDecrypt`). */
export type AclAuthorizer = (handle: Uint8Array, requester: string) => Promise<boolean>

/** In-process transport: wraps a local `FheGateway`. Used by tests and the embedded demo. */
export class InProcessGateway implements GatewayTransport {
  constructor(
    private readonly gw: FheGateway,
    private readonly authorize: AclAuthorizer,
  ) {}

  async getPublicKey(): Promise<Uint8Array> {
    return this.gw.publicKey()
  }
  async uploadCiphertext(ct: Uint8Array, type: number = TYPE.EUINT32): Promise<Uint8Array> {
    return this.gw.uploadCiphertext(ct, type)
  }
  async decrypt(handle: Uint8Array, requester: string, signature: Uint8Array): Promise<number> {
    if (!algosdk.verifyBytes(handle, signature, requester)) throw new Error('decrypt: bad requester signature')
    return this.gw.decryptFor(handle, this.authorize, requester)
  }
}

/** HTTP transport: talks to a running gateway server (`src/server.ts`). */
export class HttpGatewayClient implements GatewayTransport {
  /** @param appId consumer app whose on-chain ACL gates decryption (the gateway re-checks it). */
  constructor(
    private readonly baseUrl: string,
    private readonly appId: number,
  ) {}

  private async req(path: string, body?: unknown): Promise<any> {
    const res = await fetch(this.baseUrl + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`gateway ${path} -> ${res.status} ${await res.text()}`)
    return res.json()
  }
  async getPublicKey(): Promise<Uint8Array> {
    return unhex(String((await this.req('/public-key')).publicKey))
  }
  async uploadCiphertext(ct: Uint8Array): Promise<Uint8Array> {
    return unhex(String((await this.req('/ciphertext', { ciphertext: '0x' + hx(ct) })).handle))
  }
  async decrypt(handle: Uint8Array, requester: string, signature: Uint8Array): Promise<number> {
    const { plaintext } = await this.req('/decrypt', {
      handle: '0x' + hx(handle),
      requester,
      signature: '0x' + hx(signature),
      appId: this.appId,
    })
    return Number(plaintext)
  }
}

/** Something that can sign bytes to authorize a decryption (an Algorand keypair). */
export interface Decryptor {
  addr: string
  signBytes(message: Uint8Array): Uint8Array
}

/** Build a Decryptor from an algosdk-style account ({addr, sk}). */
export function decryptorFromAccount(account: { addr: string | { toString(): string }; sk: Uint8Array }): Decryptor {
  const addr = typeof account.addr === 'string' ? account.addr : account.addr.toString()
  return { addr, signBytes: (m) => algosdk.signBytes(m, account.sk) }
}

/** Build a Decryptor from a 25-word mnemonic. */
export function decryptorFromMnemonic(mnemonic: string): Decryptor {
  const a = algosdk.mnemonicToSecretKey(mnemonic)
  return { addr: a.addr.toString(), signBytes: (m) => algosdk.signBytes(m, a.sk) }
}

export class FhishClient {
  private pk?: Uint8Array
  constructor(private readonly gateway: GatewayTransport) {}

  /** Fetch and cache the gateway's FHE public key. */
  async connect(): Promise<void> {
    this.pk = await this.gateway.getPublicKey()
  }
  publicKey(): Uint8Array {
    if (!this.pk) throw new Error('FhishClient: call connect() first')
    return this.pk
  }

  /** Encrypt a value under the gateway public key, upload the ciphertext, return the handle. */
  async encrypt(value: number): Promise<{ handle: Uint8Array; ciphertext: Uint8Array }> {
    const ciphertext = encryptValueWithPublicKeyBytes(value, this.publicKey())
    const handle = await this.gateway.uploadCiphertext(ciphertext)
    return { handle, ciphertext }
  }

  /** Decrypt a handle you're authorized for (signs the handle; gateway verifies + checks ACL). */
  async decrypt(handle: Uint8Array, requester: Decryptor): Promise<number> {
    return this.gateway.decrypt(handle, requester.addr, requester.signBytes(handle))
  }
}
