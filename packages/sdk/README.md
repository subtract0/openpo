# OpenPO Node SDK

The MIT-licensed SDK verifies Ed25519 spend lease signatures and expiry and provides a client for supplier portals. Use Git, Node.js 22 or later and pnpm 9.15.0.

```bash
git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL)"
```

The last command prints `openpo-v2`. To install the built SDK into another local project, run `npm pack ./packages/sdk` from the repository root, then run `npm install /absolute/path/to/openpo-sdk-2.0.0.tgz` in your project.

```ts
import { verifyOpenPoSpendLease } from '@openpo/sdk';

const claims = verifyOpenPoSpendLease(leaseJwt, buyerPublicKeyPem);
```

Use a trusted public key. An offline verifier has no information about prior consumption of a lease. For supplier portal integrations the SDK exports `fetchSupplierPo`, `acknowledgeSupplierPo` and `submitSupplierInvoice`. [Developer guide](https://openpo.dev/developers)
