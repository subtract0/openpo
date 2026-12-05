# OpenPO MCP bridge

This MIT-licensed CLI connects a local stdio MCP client to the OpenPO Streamable HTTP service. Use Git, Node.js 22 or later and pnpm 9.15.0.

```bash
git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --version
```

The version command prints `@openpo/mcp 2.0.0`. Set the MCP client's local command to `node` and its argument to the absolute path to `packages/mcp-cli/dist/index.js`. Supply a scoped agent token through your client's secret settings as `OPENPO_API_KEY`. The bridge defaults to `https://mcp.openpo.dev/v1/mcp`. Set `OPENPO_MCP_URL` to use your own instance. [Developer guide](https://openpo.dev/developers)
