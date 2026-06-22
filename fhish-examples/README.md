# fhish-examples — confidential dApps on Algorand (TestNet)

Ten runnable examples of **Fully Homomorphic Encryption** on Algorand using
[**fhish-algorand**](../../README.md). Every example deploys its own app to **Algorand TestNet**,
runs real on-chain calls over **encrypted** data, and decrypts the result off-chain — with live
transaction proofs in [§ TestNet proofs](#testnet-proofs).

> Encrypted values never appear in the clear on-chain. The AVM only stores 32-byte **handles** +
> an ACL and emits events; the real Zama `tfhe` math runs in the off-chain coprocessor.

## How it works

### System

```mermaid
flowchart LR
  subgraph Client["Client / dApp — FhishClient SDK"]
    SDK[encrypt · call · decrypt]
  end
  subgraph Chain["Algorand AVM (TestNet)"]
    C["FheCoprocessor / ConfidentialToken<br/>handles + ACL boxes + FheOp events"]
  end
  subgraph Off["Coprocessor (off-chain, real tfhe)"]
    GW[("Gateway<br/>FHE keys + ciphertext store")]
    RLY[Relayer]
  end
  SDK -- "① encrypt(v) → ciphertext" --> GW
  SDK -- "② app call (handle)" --> C
  C -- "③ FheOp events (logs)" --> RLY
  RLY -- "④ materialize ciphertext (tfhe)" --> GW
  SDK -- "⑤ decrypt(handle, signature)" --> GW
  GW -. "ACL check (box read)" .-> C
```

### Handle lifecycle (symbolic execution)

```mermaid
flowchart TD
  A["plaintext (e.g. 30)"] -->|encrypt under public key| B["ciphertext (~257 KB)"]
  B -->|upload to gateway| H["input handle = sha256(ct)[0:31] ‖ type"]
  H -->|"on-chain fheAdd(h1, h2)"| R["result handle = sha256(opcode ‖ h1 ‖ h2)[0:31] ‖ type"]
  R -->|FheOp event| RLY[relayer]
  RLY -->|tfhe op over operand ciphertexts| CT[result ciphertext]
  CT -->|store by handle| GW[("gateway store")]
  R -->|"decrypt(handle)"| OUT[plaintext result]
```

### Confidential transfer

```mermaid
sequenceDiagram
  actor A as Alice (SDK)
  participant T as ConfidentialToken (AVM)
  participant R as Relayer
  participant G as Gateway (tfhe)
  A->>G: encrypt(250)
  G-->>A: handle
  A->>T: transfer(bob, handle)
  Note over T: sendAmt = min(amt, balance)<br/>newFrom = balance − sendAmt<br/>newTo = toBal + sendAmt<br/>(emits FheOp: MIN, SUB, ADD)
  T-->>R: FheOp events (logs)
  R->>G: materialize ciphertexts (tfhe min/sub/add)
  A->>G: decrypt(aliceBalanceHandle, signature)
  G->>T: read ACL box (authorized?)
  G-->>A: 750
```

### Decryption authorization

```mermaid
flowchart LR
  U[requester] -->|sign handle| GW[Gateway]
  GW --> V{valid Ed25519 signature?}
  V -- no --> X[reject]
  V -- yes --> ACL{on-chain ACL box exists?}
  ACL -- no --> X
  ACL -- yes --> D[decrypt → plaintext]
```

## The 10 examples

| # | Example | Shows | Contract |
|---|---------|-------|----------|
| 01 | Homomorphic addition (5+7) | `fheAdd` over ciphertexts | FheCoprocessor |
| 02 | Homomorphic multiply (6×7) | `fheMul` (price × qty) | FheCoprocessor |
| 03 | Real encrypted user input | client public-key encryption → `verifyInput` | FheCoprocessor |
| 04 | Confidential aggregation | sum of encrypted inputs | FheCoprocessor |
| 05 | Sealed-bid auction | `fheMax` reveals only the winning bid | FheCoprocessor |
| 06 | Lowest sealed offer | `fheMin` reveals only the floor | FheCoprocessor |
| 07 | Confidential threshold | `fheGe` → encrypted boolean | FheCoprocessor |
| 08 | Confidential token mint | encrypted balance issuance | ConfidentialToken |
| 09 | Private transfer | `min`/`sub`/`add` over encrypted balances | ConfidentialToken |
| 10 | Per-account decryption ACL | owner decrypts, stranger denied | ConfidentialToken |

## Run

```bash
npm install
npm run examples            # all 10 on TestNet (needs a funded ../../.env.testnet deployer)
RUN=01,09 npm run examples  # a subset by id
```

The deployer + TestNet config come from the gitignored `../../.env.testnet`; the FHE keys are the
gateway's persisted key in `../offchain/.fhe-keys/`. Each run writes `proofs.json`.

## TestNet proofs

<!-- PROOFS -->
All deployed on **Algorand TestNet** by `2LLWYTVVWGWU72FIOAZWURYHZK36M7LECKYKIZKU754T32YD4PCK536BAA` ([account](https://lora.algokit.io/testnet/account/2LLWYTVVWGWU72FIOAZWURYHZK36M7LECKYKIZKU754T32YD4PCK536BAA)). Click any id to open Lora explorer.

### 01-homomorphic-add — Homomorphic addition (5 + 7)

Encrypt two constants, add the ciphertexts on-chain (symbolic) + off-chain (tfhe), decrypt 12.

- **App:** [`764908551`](https://lora.algokit.io/testnet/application/764908551) · **contract:** FheCoprocessor
- **Decrypted result:** `decrypt(5 + 7) = 12`
- **Transactions:**
  - deploy FheCoprocessor — [`5JI7LSXOII…`](https://lora.algokit.io/testnet/transaction/5JI7LSXOIIOJ37GSKHZP44I2BPBKOJ3PW6ELQRCQ5LSSM3JQERHQ)
  - trivialEncrypt(5) — [`QJMD4E33A5…`](https://lora.algokit.io/testnet/transaction/QJMD4E33A5GYFFT4FSXHWBJYOVXZKSQ65RDC35KIT5YFCNHGXCHQ)
  - trivialEncrypt(7) — [`YZOWEG63ZY…`](https://lora.algokit.io/testnet/transaction/YZOWEG63ZYVJC7MPTJJ3NS3U4WBXW7YPU33KG3XS52NFTGAPZHAQ)
  - fheAdd — [`LNIOVFA3KS…`](https://lora.algokit.io/testnet/transaction/LNIOVFA3KSNQE6IJ7DDGLVQJABDY6R2XRY5ELKXOWXQI52M5ZMSQ)

### 02-homomorphic-multiply — Homomorphic multiply (6 × 7) — e.g. price × qty

Multiply two encrypted values; decrypt 42.

- **App:** [`764908589`](https://lora.algokit.io/testnet/application/764908589) · **contract:** FheCoprocessor
- **Decrypted result:** `decrypt(6 × 7) = 42`
- **Transactions:**
  - deploy FheCoprocessor — [`WT5BLBZN6V…`](https://lora.algokit.io/testnet/transaction/WT5BLBZN6V3XB3AOIDZ2ZPP2JPW7APXDB3Q5BY2TH6TLJUFAO5MA)
  - trivialEncrypt(6) — [`YAKAHHLPXZ…`](https://lora.algokit.io/testnet/transaction/YAKAHHLPXZX3HZRAXZIPR2U3J7VMJTWALC2VEDKXKDIVX64NZ7EQ)
  - trivialEncrypt(7) — [`SUG3ABDEWU…`](https://lora.algokit.io/testnet/transaction/SUG3ABDEWUJTSAGIGLCSTWV6ON7I422BRQSFMXE7DRDMG6PIFCOQ)
  - fheMul — [`XMCJOWTSZR…`](https://lora.algokit.io/testnet/transaction/XMCJOWTSZRSOZA4LPT5VVCKSIEH7H2MZIFUBSXTUQJI2HLFNP3BA)

### 03-encrypted-user-input — Real encrypted user input (client-side public-key encryption)

Client encrypts 30 under the gateway public key, uploads it, contract verifies the input handle, then fheAdd(30, 12) = 42.

- **App:** [`764908606`](https://lora.algokit.io/testnet/application/764908606) · **contract:** FheCoprocessor
- **Decrypted result:** `decrypt(enc(30) + 12) = 42`
- **Transactions:**
  - deploy FheCoprocessor — [`RMYEJUDPRW…`](https://lora.algokit.io/testnet/transaction/RMYEJUDPRW3IXLBZ7BFKWNV7AZPVDYQWIEYVHO7OC3ACLSLZKOLQ)
  - verifyInput(enc 30) — [`PBI3ALZQ54…`](https://lora.algokit.io/testnet/transaction/PBI3ALZQ54PYU6KCGN3WCQVYNDBP4EPOVM2W6I7ES2FQICM2OC2Q)
  - trivialEncrypt(12) — [`E3ZLGWR2GQ…`](https://lora.algokit.io/testnet/transaction/E3ZLGWR2GQ6NLMMSOXMA6IZIKHQQMNUGFJMVX7VPVTDQ37KFM3AQ)
  - fheAdd — [`FREHVCZZLV…`](https://lora.algokit.io/testnet/transaction/FREHVCZZLVLTFLC3OR2N6BOKJZANR6ZK442BGR4HSWYUN4SH2PDA)

### 04-private-aggregator — Confidential aggregation (sum of encrypted inputs)

Sum [10, 20, 30, 40] homomorphically; decrypt 100. Pattern for private analytics / payroll totals.

- **App:** [`764908655`](https://lora.algokit.io/testnet/application/764908655) · **contract:** FheCoprocessor
- **Decrypted result:** `decrypt(10+20+30+40) = 100`
- **Transactions:**
  - deploy FheCoprocessor — [`76VED4VPRP…`](https://lora.algokit.io/testnet/transaction/76VED4VPRPS5ES7AD57WCR2M7NBF7LZDCLRSPP26PH65KJRNGCDQ)
  - trivialEncrypt(10) — [`RL6YK3X46Z…`](https://lora.algokit.io/testnet/transaction/RL6YK3X46ZUHVVRDI73T7JC6QRTZD6KFNR4OSVGSGMQ2MNNAUN2Q)
  - trivialEncrypt(20) — [`4H7L767FUH…`](https://lora.algokit.io/testnet/transaction/4H7L767FUH4XQM6HHAXXPJLKFOCO2LHHDQC2NHI7AUYEILYH5JHQ)
  - fheAdd(+20) — [`TB3A7K6OXI…`](https://lora.algokit.io/testnet/transaction/TB3A7K6OXIBIYMKF5JP3TJTHDGV7GHX5HBRBWKARARVUSZHBLIEQ)
  - trivialEncrypt(30) — [`BELLCNYNZL…`](https://lora.algokit.io/testnet/transaction/BELLCNYNZLDHXXRCSCJLGYSGDK4SXH2PEUXMNW4CHCHDQOSYNLXQ)
  - fheAdd(+30) — [`GUPVODMSMR…`](https://lora.algokit.io/testnet/transaction/GUPVODMSMRY7PUPN2F3BC7VI3SUJHG7BMQASN3IFAN557DFFK3PQ)
  - trivialEncrypt(40) — [`XYLZKRHLFB…`](https://lora.algokit.io/testnet/transaction/XYLZKRHLFB2GTLXA7WPBL6N7IDGAD35QP4MVYLJ5SQ7AKLDEFPVQ)
  - fheAdd(+40) — [`TJYPODCYZH…`](https://lora.algokit.io/testnet/transaction/TJYPODCYZHWW2DBCQWHY6ZSP75QOMCXMUQJYSXULPKB6MYHXIRHA)

### 05-sealed-bid-highest — Sealed-bid auction — highest encrypted bid wins

Encrypted bids [45, 80, 30]; fheMax reveals only the winning amount 80.

- **App:** [`764908687`](https://lora.algokit.io/testnet/application/764908687) · **contract:** FheCoprocessor
- **Decrypted result:** `winning bid = 80`
- **Transactions:**
  - deploy FheCoprocessor — [`JUDPIHAVBC…`](https://lora.algokit.io/testnet/transaction/JUDPIHAVBCPIIR3H35DIRRCSLRPVTQ6QRQEX23T4ICE5F5I4QX7Q)
  - bid(45) — [`XCOZB35TZ6…`](https://lora.algokit.io/testnet/transaction/XCOZB35TZ65HQQ4L2JUVN6CIGFODD5BWBJMOZGL45AHTBXCN7HMA)
  - bid(80) — [`562BLXPUFM…`](https://lora.algokit.io/testnet/transaction/562BLXPUFMYFEXQZZQ3SCRAD5HPLIBBJKDSXW6XRQJVILSWOCDFA)
  - fheMax — [`FIL4RLSIVN…`](https://lora.algokit.io/testnet/transaction/FIL4RLSIVNCRZ7N6TR4GYJY3SMBBIOVZTUYORK562YWE42OCGJLQ)
  - bid(30) — [`LGDASFPCAD…`](https://lora.algokit.io/testnet/transaction/LGDASFPCADOGQ5GHUAFRMVMAZA75ISTXTQDOWZT6E42T7TJFIJBQ)
  - fheMax — [`PYNGT3BDQE…`](https://lora.algokit.io/testnet/transaction/PYNGT3BDQEVCHWCE3ZPOON6C57JUNHU6EBMA25COBOI5BBGQ4R7A)

### 06-lowest-offer — Lowest sealed offer (floor price)

Encrypted offers [45, 80, 30]; fheMin reveals only 30.

- **App:** [`764908715`](https://lora.algokit.io/testnet/application/764908715) · **contract:** FheCoprocessor
- **Decrypted result:** `lowest offer = 30`
- **Transactions:**
  - deploy FheCoprocessor — [`B3PRP5GG63…`](https://lora.algokit.io/testnet/transaction/B3PRP5GG63U7226SLZONJMAPKKMBSMEWAKALFMMFGI2IJEIBMBRA)
  - offer(45) — [`LFC2WIZUKX…`](https://lora.algokit.io/testnet/transaction/LFC2WIZUKXW6WQGHUF5MWBSZAJWPOM5V3V5UMNSWEAI2BQGW5VTA)
  - offer(80) — [`B7DJ5E66V4…`](https://lora.algokit.io/testnet/transaction/B7DJ5E66V4FPNA2I4SZOYW35IK4ISS47M7DMLEKIEMKRLZJSLWAQ)
  - fheMin — [`DUE5SIMN2V…`](https://lora.algokit.io/testnet/transaction/DUE5SIMN2VZ2VBC72ZNHX425YUQKLJLGIQW4U52AIKI4JPOXTICA)
  - offer(30) — [`76RCIXX6V2…`](https://lora.algokit.io/testnet/transaction/76RCIXX6V2W5HQG2OTGD5SD3INKFVX3M4ULSS4YZQJK3334EZO4Q)
  - fheMin — [`EGH43OOB5O…`](https://lora.algokit.io/testnet/transaction/EGH43OOB5OV4PYLUY2CXNHX4ODQ7BIBIOSVNJGNKFELK2MTPWZRQ)

### 07-confidential-threshold — Confidential threshold check (100 ≥ 50 ?)

Homomorphic comparison returns an encrypted boolean; decrypt 1 (true). Pattern for "balance ≥ limit?" without revealing the balance.

- **App:** [`764908731`](https://lora.algokit.io/testnet/application/764908731) · **contract:** FheCoprocessor
- **Decrypted result:** `decrypt(100 ≥ 50) = 1`
- **Transactions:**
  - deploy FheCoprocessor — [`OYQWRYIJBA…`](https://lora.algokit.io/testnet/transaction/OYQWRYIJBA24Z2CG7Z3SHSRHL7BXWMRAIQTMOF27Q5HFACOPKJFQ)
  - trivialEncrypt(100) — [`KWPXKED5A4…`](https://lora.algokit.io/testnet/transaction/KWPXKED5A4EAB3OJAV3SENDA22UKGRXVPAFTQ5RVQHTFMK67N6NA)
  - trivialEncrypt(50) — [`OFTMYI7XBE…`](https://lora.algokit.io/testnet/transaction/OFTMYI7XBEBKK37QC74EKZ6C55C4MHN55VQK3NDLTNAPXGK76YPA)
  - fheGe — [`K4HKJ2IOXP…`](https://lora.algokit.io/testnet/transaction/K4HKJ2IOXPEE7LCS6JTTXEWX3MLFMEQVNCI2RSL5LYKMDURDYY4Q)

### 08-confidential-token-mint — Confidential token — encrypted mint

Issue 1000 encrypted units; only the holder can decrypt the balance (1000).

- **App:** [`764908759`](https://lora.algokit.io/testnet/application/764908759) · **contract:** ConfidentialToken
- **Decrypted result:** `holder balance = 1000`
- **Transactions:**
  - deploy ConfidentialToken — [`NZSA55DLB3…`](https://lora.algokit.io/testnet/transaction/NZSA55DLB3HVLYQ5ZWJOZTSNLIJWEUMEPPNKK3ZVM5LPYSRWTDPQ)
  - mint(1000) — [`CATSD5REQR…`](https://lora.algokit.io/testnet/transaction/CATSD5REQRTQZ7J5OAM4OMC3L4BF7YJ2OLPX7BLGEWSDHTT7UOYA)

### 09-confidential-transfer — Confidential token — private transfer

Mint 1000 to alice, transfer an encrypted 250 to bob; decrypt alice 750, bob 250. Amounts never appear on-chain.

- **App:** [`764908762`](https://lora.algokit.io/testnet/application/764908762) · **contract:** ConfidentialToken
- **Decrypted result:** `alice balance = 750` · `bob balance = 250`
- **Transactions:**
  - deploy ConfidentialToken — [`FVVF67UNKZ…`](https://lora.algokit.io/testnet/transaction/FVVF67UNKZUL75GDMLKB7T7VEXRMIP7AJ3LTPW4MKOWDQURMFQ5Q)
  - mint(1000 to alice) — [`UZQ3G76HKF…`](https://lora.algokit.io/testnet/transaction/UZQ3G76HKF3SS5QVG5G24NAK2LMH64KI5MZ3WIFZDIEJWAKCPDRQ)
  - transfer(enc 250 -> bob) — [`HGBYIVIPCQ…`](https://lora.algokit.io/testnet/transaction/HGBYIVIPCQB3XIBYAADWVNEKIZXFBVFC4WAZPKGJWOHS6XJNPQGQ)

### 10-decryption-acl — Per-account decryption ACL

After minting 500 to the holder, the holder decrypts (500) but an unrelated account is denied on-chain.

- **App:** [`764908837`](https://lora.algokit.io/testnet/application/764908837) · **contract:** ConfidentialToken
- **Decrypted result:** `owner decrypts = 500` · `stranger denied = yes`
- **Transactions:**
  - deploy ConfidentialToken — [`EVDJZN5ORR…`](https://lora.algokit.io/testnet/transaction/EVDJZN5ORREBUBTYFHXCB2VH2ZNRZWOZTNHXBITWFFAMOL7NKSWA)
  - mint(500) — [`KXEIAGSDO7…`](https://lora.algokit.io/testnet/transaction/KXEIAGSDO7G6HUQK2OZ6KKC4IOHBXULUI5VFSPWR4R6MTA34GBGQ)

<!-- /PROOFS -->
