import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@openpo/db': path.resolve(rootDir, 'packages/db/src/index.ts'),
      '@openpo/einvoice/generator': path.resolve(rootDir, 'packages/einvoice/src/generator.ts'),
      '@openpo/einvoice': path.resolve(rootDir, 'packages/einvoice/src/index.ts'),
      '@openpo/core': path.resolve(rootDir, 'packages/core/src/index.ts'),
      '@openpo/sdk': path.resolve(rootDir, 'packages/sdk/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
  },
});
