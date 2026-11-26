'use strict';
/**
 * InayaCorner — entry point.
 * On the very first start (empty database) it creates the Owner account, categories, banners and pages.
 * Demo products/orders are added automatically in development (set SEED_DEMO=false to skip).
 */
const config = require('./src/config');
const { createApp } = require('./src/app');
const db = require('./src/db');
const seed = require('./src/db/seed');

async function main() {
  const app = createApp();
  if (!db.get("SELECT id FROM users WHERE role = 'owner'")) {
    const envDemo = process.env.SEED_DEMO;
    const demo = envDemo ? /^(1|true|yes)$/i.test(envDemo) : !config.isProd;
    console.log(`First run: seeding the database${demo ? ' with demo data' : ''}...`);
    await seed.run({ demo });
  }
  const server = app.listen(config.port, config.host, () => {
    console.log(`\n  InayaCorner is running → ${config.baseUrl}`);
    console.log(`  Mode: ${config.isProd ? 'production' : 'development'} | Payment demo mode: ${config.paymentDemoMode ? 'ON (test only)' : 'off'}\n`);
  });
  const shutdown = () => server.close(() => { db.close(); process.exit(0); });
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
