# `@openpo/mcp`

**MIT-licensed stdio-to-Streamable-HTTP MCP CLI bridge for [OpenPO v2](https://openpo.dev).**

Give Claude Code, Codex, OpenClaw, or Hermes a governed, least-privilege procurement front door with:
- Double-entry PostgreSQL budget encumbrances (integer minor units, zero float math)
- Rolling 24h / 7d anti-smurfing velocity caps
- 10 granular MCP scopes (`budget:read`, `req:write`, `po:issue`, `lease:mint`, `invoice:match`, ...)
- Single-use Ed25519 Spend Leases
- Deterministic EN 16931 (XRechnung 3.0 / ZUGFeRD 2.4 / Factur-X) 3-way matching & IBAN-swap fraud halt

Zero AGPL dependencies — safe to bundle in commercial agent frameworks.

## Quickstart

Add to your MCP client config:

```json
{
  "mcpServers": {
    "openpo": {
      "command": "npx",
      "args": ["-y", "@openpo/mcp"],
      "env": {
        "OPENPO_API_KEY": "opo_live_your_key_here",
        "OPENPO_MCP_URL": "https://api.openpo.dev/v1/mcp"
      }
    }
  }
}
```

## Links

- Website & Free XRechnung / IBAN-Fraud Checker: https://openpo.dev/check
- Source Code & Self-Host Quickstart: https://github.com/subtract0/openpo
- License: MIT
