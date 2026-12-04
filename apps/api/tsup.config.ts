import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    migrate: '../../packages/db/src/migrate-prod.ts',
    'renewal-watchdog-job': 'src/jobs/renewal-watchdog-job.ts',
  },
  format: ['esm'],
  target: 'node22',
  clean: true,
  sourcemap: true,
  noExternal: [/^@openpo\//],
});
