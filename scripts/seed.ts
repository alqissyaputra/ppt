import 'dotenv/config';
import { initSchema } from '../server/db.ts';
import { runSeed } from '../server/seed.ts';

async function main() {
  initSchema();
  await runSeed();
  console.log('Seed Galeri PPT selesai dijalankan.');
}

main().catch((err) => {
  console.error('Gagal menjalankan seed:', err);
  process.exit(1);
});
