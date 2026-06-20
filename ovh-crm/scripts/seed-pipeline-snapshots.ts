import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { generatePipelineSnapshots, PipelineSnapshotRow } from '../seed/pipeline-snapshots.ts';

const envPath = path.resolve(__dirname, '../.env.local');

const parseEnvFile = (filePath: string): Record<string, string> => {
  const content = fs.readFileSync(filePath, 'utf-8');
  const env: Record<string, string> = {};

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim();
    env[key] = value;
  }

  return env;
};

const env = parseEnvFile(envPath);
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

  try {
    console.log(`Connected to Postgres.`);

    await client.query(CREATE_TABLE_SQL);
    console.log('Ensured pipeline_snapshots table exists.');

    const rows = generatePipelineSnapshots();
    console.log(`Generated ${rows.length} snapshot rows.`);

    const opportunityIds = Array.from(new Set(rows.map((row) => row.opportunity_id)));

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

    const countResult = await client.query<{ count: string }>(
      'SELECT COUNT(*) as count FROM pipeline_snapshots WHERE opportunity_id = ANY($1::text[])',
      [opportunityIds],
    );

    console.log(`Inserted ${rows.length} rows; table now has ${countResult.rows[0].count} matching rows.`);
  } finally {
    await client.end();
  }
};

main().catch((error) => {
  console.error('Seed pipeline snapshots failed:', error);
  process.exit(1);
});
