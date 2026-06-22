# fhish-examples-algorand

Ten **confidential-dApp examples** for Fully Homomorphic Encryption on Algorand — each **deployed to
Algorand TestNet** with live transaction proofs. Built on
[**fhish-algorand**](https://github.com/fhish-tech/fhish-algorand) (the FHE contracts + SDK).

> Encrypted values never appear in the clear on-chain: the AVM stores 32-byte **handles** + an ACL
> and emits events; the real Zama `tfhe` math runs in the off-chain coprocessor (bundled in
> `offchain/`, so this repo runs standalone).

➡️ **Full diagrams + the live TestNet transaction proofs:
[`fhish-examples/README.md`](fhish-examples/README.md)**

## The 10 examples

| # | Example | Shows |
|---|---------|-------|
| 01 | Homomorphic addition (5+7) | `fheAdd` over ciphertexts |
| 02 | Homomorphic multiply (6×7) | `fheMul` (price × qty) |
| 03 | Real encrypted user input | client public-key encryption → `verifyInput` |
| 04 | Confidential aggregation | sum of encrypted inputs |
| 05 | Sealed-bid auction | `fheMax` reveals only the winning bid |
| 06 | Lowest sealed offer | `fheMin` reveals only the floor |
| 07 | Confidential threshold | `fheGe` → encrypted boolean |
| 08 | Confidential token mint | encrypted balance issuance |
| 09 | Private transfer | `min`/`sub`/`add` over encrypted balances |
| 10 | Per-account decryption ACL | owner decrypts, stranger denied |

## Run

```bash
cp .env.testnet.example .env.testnet     # add a funded TestNet mnemonic (dispenser: lora.algokit.io/testnet/dispenser)
cd offchain && npm install && cd ..      # bundled FHE coprocessor + SDK (real Zama tfhe)
cd fhish-examples && npm install
npm run examples                         # all 10 on TestNet (~10-15 min; FHE is slow)
RUN=01,09 npm run examples               # a subset by id
npm run gen-readme                       # regenerate the proofs section of fhish-examples/README.md
```

Add your own example by appending to `fhish-examples/src/examples.ts`.

## Architecture

```mermaid
flowchart LR
  SDK["FhishClient SDK"] -- "① encrypt" --> GW[("Gateway · tfhe")]
  SDK -- "② app call(handle)" --> C["FHE contracts (AVM)"]
  C -- "③ FheOp events" --> RLY[Relayer]
  RLY -- "④ materialize (tfhe)" --> GW
  SDK -- "⑤ decrypt(handle, sig)" --> GW
  GW -. "ACL check" .-> C
```
