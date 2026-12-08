# OpenPO & OpenBeleg Node SDK (MIT)

The MIT-licensed, zero-dependency Node.js SDK verifies Ed25519 Spend Leases and `openbeleg.receipt.v1` verification receipts offline (zero AGPLv3 dependencies), and provides typed HTTP clients for supplier portals and stateless EN 16931 inspection, generation (`standard` / `kleinunternehmer` / `reverse_charge` / `intra_community`), and 6-gate 3-way verification. Use Git, Node.js 22 or later and pnpm 9.15.0.

```bash
git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL)"
```

The last command prints `openpo-v2`. To install the built SDK into another local project, run `npm pack ./packages/sdk` from the repository root, then run `npm install /absolute/path/to/openpo-sdk-2.0.0.tgz` in your project.

```ts
import {
  fetchOpenBelegJwks,
  verifyOpenBelegReceipt,
  inspectEinvoicePublic,
  generateEinvoicePublic,
  verifyThreeWayPublic,
  verifyOpenPoSpendLease,
} from '@openpo/sdk';

// 1. Offline cryptographic verification of an OpenBeleg Ed25519 receipt (zero AGPLv3 deps)
const jwks = await fetchOpenBelegJwks('openbeleg'); // pinned https://openbeleg.de/.well-known/openbeleg-jwks.json
const check = verifyOpenBelegReceipt(receiptJson, jwks);

// 2. Stateless public EN 16931 inspection, generation & 6-gate 3-way PO/receipt match (zero API key)
const inspected = await inspectEinvoicePublic({ sampleId: 'prepaid-xrechnung' });
const generated = await generateEinvoicePublic({ invoiceNumber: 'IC-2027-001', taxRegime: 'intra_community', ... });
const matched = await verifyThreeWayPublic({ xml: invoiceXml, approvedVendor, order });

// 3. Offline Ed25519 Spend Lease verification
const claims = verifyOpenPoSpendLease(leaseJwt, buyerPublicKeyPem);
```

Use a trusted public key or pinned official JWKS (`openbeleg.de` / `openpo.dev`). An offline verifier has no information about prior consumption of a lease. For supplier portal integrations the SDK also exports `fetchSupplierPo`, `acknowledgeSupplierPo`, and `submitSupplierInvoice`. [Developer guide](https://openpo.dev/developers)
