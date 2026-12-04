import { runProdMigrations } from './migrate-prod';

runProdMigrations().catch((err) => {
  console.error('[db-migrate] failed:', err);
  process.exit(1);
});
