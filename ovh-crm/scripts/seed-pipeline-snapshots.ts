import { Client } from 'pg';
import { generatePipelineSnapshots } from '../seed/pipeline-snapshots.ts';
import { loadEnv } from './lib/env.ts';

const env = loadEnv(__dirname);
const DATABASE_URL = env.DATABASE_URL;

if (!DATABASE_URL) {
  throw new Error('DATABASE_URL is required in ovh-crm/.env.local');
}

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS pipeline_snapshots (
    id SERIAL PRIMARY KEY,
    snapshot_date DATE NOT NULL,
    opportunity_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    amount_eur NUMERIC NOT NULL,
    probability INTEGER NOT NULL
  );
`;

const main = async () => {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  let transactionActive = false;

  try {
    console.log('Connected to Postgres.');

    await client.query(CREATE_TABLE_SQL);
    console.log('Ensured pipeline_snapshots table exists.');

    const rows = generatePipelineSnapshots();
    console.log(`Generated ${rows.length} snapshot rows.`);

    const opportunityIds = Array.from(new Set(rows.map((row) => row.opportunity_id)));

    await client.query('BEGIN');
    transactionActive = true;

    await client.query('DELETE FROM pipeline_snapshots WHERE opportunity_id = ANY($1::text[])', [
      opportunityIds,
    ]);
    console.log(`Cleared existing snapshots for ${opportunityIds.length} opportunity_id(s).`);

    const insertSql = `
      INSERT INTO pipeline_snapshots (snapshot_date, opportunity_id, stage, amount_eur, probability)
      VALUES ($1, $2, $3, $4, $5)
    `;

    for (const row of rows) {
      await client.query(insertSql, [
        row.snapshot_date,
        row.opportunity_id,
        row.stage,
        row.amount_eur,
        row.probability,
      ]);
    }

    await client.query('COMMIT');
    transactionActive = false;

    const countResult = await client.query<{ count: string }>(
      'SELECT COUNT(*) as count FROM pipeline_snapshots WHERE opportunity_id = ANY($1::text[])',
      [opportunityIds],
    );

    console.log(`Inserted ${rows.length} rows; table now has ${countResult.rows[0].count} matching rows.`);
  } catch (error) {
    if (transactionActive) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error('Seed pipeline snapshots failed:', error);
  process.exit(1);
});
