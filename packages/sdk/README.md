# `@openpo/sdk`

**MIT-licensed zero-dependency TypeScript SDK for [OpenPO v2](https://openpo.dev).**

Includes:
1. **Offline Ed25519 Spend Lease Verifier** (`verifySpendLeaseToken`) — cryptographically verify single-use agent checkout authorizations without calling back to OpenPO.
2. **Typed Supplier Portal Client** (`fetchSupplierPo`, `acknowledgeSupplierPo`, `submitSupplierInvoice`) — let supplier billing agents fetch POs via `?format=json` and submit EN 16931 XRechnung / ZUGFeRD invoices programmatically.

Zero external dependencies. Zero AGPL code.

## Install

```bash
npm install @openpo/sdk
```

## Verify a Spend Lease Offline

```ts
import { verifySpendLeaseToken } from '@openpo/sdk';

const claims = verifySpendLeaseToken(leaseJwt, buyerPublicKeyPem);
console.log(claims.po_number, claims.max_amount_minor, claims.currency);
```

## Links

- Website & Free XRechnung / IBAN-Fraud Checker: https://openpo.dev/check
- Source Code: https://github.com/subtract0/openpo
- License: MIT
