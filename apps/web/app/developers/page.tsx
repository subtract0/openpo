import { Guide } from '../_components/Guide';

export const metadata = { title: 'MCP and SDK integration | OpenPO', description: 'Connect an MCP client using a scoped workspace key, build the local stdio bridge, or verify a spend lease with the Node SDK.' };

export default function DevelopersPage() {
  return (
    <Guide title="Connect an application to OpenPO" intro="Use a scoped workspace key to read budgets, request purchases or submit receipts through MCP. The core ledger records the resulting budget movements.">
      <section>
        <h2>Connect over HTTP</h2>
        <p>In an MCP client with Streamable HTTP support, set the server URL to <code>https://api.openpo.dev/v1/mcp</code>. Set the Authorization header to <code>Bearer</code> followed by a scoped agent key from your workspace. Store the key in the client&rsquo;s secret settings. The workspace administrator controls the agent&rsquo;s scopes and spending policy.</p>
      </section>
      <section>
        <h2>Build the local stdio bridge</h2>
        <p>For a client that starts MCP servers as local processes, use Git, Node.js 22 or later, and pnpm 9.15.0. From a directory where you want to keep the repository, run the following commands.</p>
        <pre><code>{`git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --version`}</code></pre>
        <p>The last command prints <code>@openpo/mcp 2.0.0</code>. Set your client&rsquo;s command to <code>node</code> and pass the absolute path to <code>packages/mcp-cli/dist/index.js</code> as its only argument. Set <code>OPENPO_API_KEY</code> through your client&rsquo;s secret settings. For a self-hosted server, also set <code>OPENPO_MCP_URL</code> to its full MCP URL.</p>
      </section>
      <section>
        <h2>Verify a spend lease or integrate a supplier portal</h2>
        <p>The Node SDK exposes <code>verifyOpenPoSpendLease</code> for signature and expiry checks and <code>fetchSupplierPo</code> for reading an order. Verify against the buyer&rsquo;s trusted public key. An offline verifier cannot determine whether a lease has already been consumed.</p>
        <pre><code>{`pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL)"`}</code></pre>
        <p>The SDK check prints <code>openpo-v2</code>. The SDK and bridge carry the MIT license. The ledger, web app and API carry the AGPLv3 license. <a href="https://github.com/subtract0/openpo">Browse the source and licenses.</a></p>
      </section>
    </Guide>
  );
}
