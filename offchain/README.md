# fhish-offchain

The off-chain half of **fhish on Algorand**: the real-FHE coprocessor (gateway + relayer) and the
**`FhishClient` SDK**. The AVM contracts only store/route 32-byte handles + ACL; the actual
Fully Homomorphic Encryption runs here, using the prebuilt **`fhish-wasm`** (Zama `tfhe-rs`,
nodejs target — vendored under `vendor/fhish-wasm`, the only build that exposes homomorphic
operators; the official `tfhe` npm does not).

## Architecture

```
 dApp / SDK (client)           Algorand (AVM)               Coprocessor (this package)
 ─────────────────────         ──────────────               ──────────────────────────
 FhishClient.encrypt(v) ──ct──▶ gateway store                gateway: FHE keys + ct store
 contract.transfer(handle) ───▶ ConfidentialToken            relayer: watches app logs,
   emits FheOp events ─────────▶ (logs)  ─────────────────▶    materializes real ciphertexts
 FhishClient.decrypt(h,signer)─▶ /decrypt  ──sig+ACL check──▶ gateway decrypts → plaintext
```

| File | Role |
|------|------|
| `src/fhe-engine.ts` | `fhish-wasm` wrapper: keygen, **persistent client key**, encrypt (public key), homomorphic `add/sub/mul/min/max`, decrypt, serialize. |
| `src/gateway.ts` | `FheGateway`: holds the secret, the ciphertext store (handle→ct), the FHE compute, and ACL-gated decryption. |
| `src/events.ts` | ARC-28 event decoder for the contracts' app-call logs. |
| `src/relayer.ts` | `materializeEvents` (replay ops → real ciphertexts) + `runRelayer` (indexer-polling daemon). |
| `src/acl.ts` | App-agnostic on-chain ACL check (reads the `acl` box directly — works for any FheLib contract). |
| `src/client.ts` | **`FhishClient` SDK** + `GatewayTransport` (in-process / HTTP) + signing helpers. |
| `src/server.ts` | The coprocessor as an HTTP service + background relayer loop. |
| `src/demo.ts` | Full end-to-end demo (encrypt → confidential transfer → decrypt). |

## Run it

```bash
npm install                 # also installs the vendored fhish-wasm

npm run fhe-selftest        # prove real tfhe: add(5,7)=12, min(30,150)=30, sub(150,30)=120
npm test                    # vitest: event decode, ACL derivation, engine+relayer+SDK (real FHE)

# Full e2e against the deployed contracts (LocalNet must be up, deployer funded — see repo root):
npm run demo                # puya-ts ConfidentialToken
TOKEN_ARC56=../fhish-py/smart_contracts/artifacts/fhe_coprocessor/ConfidentialToken.arc56.json npm run demo   # puya-py — identical flow

# Run the coprocessor as a standalone service (HTTP gateway + relayer loop):
APP_ID=<deployed app id> npm run gateway     # serves http://127.0.0.1:8090
```

The demo prints decrypted balances after a real confidential transfer: **alice = 120, bob = 30,
carol denied**. First boot spends ~40s on FHE key setup; each homomorphic op is ~11–25s (plain
single-threaded wasm).

## SDK usage

```ts
import { FhishClient, HttpGatewayClient, decryptorFromMnemonic } from 'fhish-offchain/client'

const fhish = new FhishClient(new HttpGatewayClient('http://127.0.0.1:8090', appId))
await fhish.connect()                              // fetch the gateway public key

const { handle } = await fhish.encrypt(30)         // encrypt under the public key + upload
await appClient.send.call({ method: 'transfer', args: [recipient, handle, new Uint8Array(0)] })

const balanceHandle = /* read balanceHandleOf from the contract */
const balance = await fhish.decrypt(balanceHandle, decryptorFromMnemonic(myMnemonic))
//        ^ the requester signs the handle; the gateway verifies the signature AND the on-chain ACL
```

## Production notes (honest)

- **Trust model** — single trusted gateway holding the FHE secret key, exactly as fhish v2 (and a
  pragmatic starting point vs. real fhEVM's threshold KMS). Decentralizing = threshold decryption +
  real ZK input proofs; see `../../docs/ARCHITECTURE.md §8`.
- **Key management** — the client (secret) key is persisted to `.fhe-keys/client.key` (gitignored)
  and is the gateway's decryption identity; the 120 MB server key is regenerated from it on boot,
  never stored/shipped. Only the ~1 MB public key is ever published.
- **Authorization** — `/decrypt` requires (a) a valid Ed25519 signature by the requester over the
  handle and (b) the on-chain ACL box to exist. Both are enforced.
- **Performance** — ops are seconds-long and single-threaded. A real deployment should run the
  relayer/compute on a worker pool/queue and back the ciphertext store with a real KV/blob store
  (here it's an in-memory `Map`).
- **Ciphertext sizes** — ~257 KB each; public key ~1 MB.
