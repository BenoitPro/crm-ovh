import * as fs from 'fs';
import * as path from 'path';
import { loadEnv } from './lib/env.ts';
import { graphqlRequest, restRequest } from './lib/api.ts';

const env = loadEnv(__dirname);
const TWENTY_API_URL = env.TWENTY_API_URL || 'http://localhost:3003';
const TWENTY_API_KEY = env.TWENTY_API_KEY;

if (!TWENTY_API_KEY) {
  throw new Error('TWENTY_API_KEY is required in ovh-crm/.env.local');
}

type ApiEntity = {
  id: string;
  name?: string;
  nameSingular?: string;
  namePlural?: string;
  type?: string;
  label?: string;
};

type DynamicsRow = {
  accountid: string;
  name: string;
  parentaccountid: string;
  revenue: string;
  industry: string;
  opportunityid: string;
  estimatedvalue: string;
  statecode: string;
  source_id: string;
};

const getObjectMetadata = async (
  nameSingular: string,
): Promise<{ id: string; fields: ApiEntity[] }> => {
  const objects = await restRequest<{ data: ApiEntity[] }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    '/rest/metadata/objects',
  );
  const object = objects.data.find((item) => item.nameSingular === nameSingular);

  if (!object) {
    throw new Error(`Object "${nameSingular}" not found in metadata.`);
  }

  return restRequest<{ id: string; fields: ApiEntity[] }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `/rest/metadata/objects/${object.id}`,
  );
};

const ensureSourceIdField = async (
  objectMetadataId: string,
  existingFields: ApiEntity[],
  objectName: string,
) => {
  if (existingFields.some((field) => field.name === 'sourceId')) {
    console.log(`${objectName}.sourceId field already exists.`);
    return;
  }

  await restRequest<ApiEntity>(TWENTY_API_URL, TWENTY_API_KEY, '/rest/metadata/fields', {
    method: 'POST',
    body: JSON.stringify({
      objectMetadataId,
      type: 'TEXT',
      name: 'sourceId',
      label: 'Dynamics Source ID',
    }),
  });

  console.log(`Created ${objectName}.sourceId field.`);
};

const parseCsv = (filePath: string): DynamicsRow[] => {
  const content = fs.readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = content.split('\n').filter((line) => line.trim() !== '');
  const [headerLine, ...dataLines] = lines;
  const headers = headerLine.split(',').map((header) => header.trim());

  return dataLines.map((line) => {
    const values = line.split(',').map((value) => value.trim());
    const row = {} as Record<string, string>;

    headers.forEach((header, index) => {
      row[header] = values[index] ?? '';
    });

    return row as unknown as DynamicsRow;
  });
};

const toCurrencyMicros = (value: string): number | null => {
  const parsed = parseFloat(value);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return Math.round(parsed * 1_000_000);
};

const mapStage = (statecode: string): string => {
  switch (statecode.trim()) {
    case '1':
      return 'PROPOSAL';
    case '2':
      return 'CUSTOMER';
    case '0':
    default:
      return 'NEW';
  }
};

const findCompanyBySourceId = async (sourceId: string): Promise<string | null> => {
  const data = await graphqlRequest<{
    companies: { edges: { node: { id: string; sourceId: string | null } }[] };
  }>(TWENTY_API_URL, TWENTY_API_KEY, `
    query FindCompanyBySourceId($sourceId: String!) {
      companies(filter: { sourceId: { eq: $sourceId } }) {
        edges { node { id sourceId } }
      }
    }
  `, { sourceId });

  return data.companies.edges[0]?.node.id ?? null;
};

const findOpportunityBySourceId = async (sourceId: string): Promise<string | null> => {
  const data = await graphqlRequest<{
    opportunities: { edges: { node: { id: string; sourceId: string | null } }[] };
  }>(TWENTY_API_URL, TWENTY_API_KEY, `
    query FindOpportunityBySourceId($sourceId: String!) {
      opportunities(filter: { sourceId: { eq: $sourceId } }) {
        edges { node { id sourceId } }
      }
    }
  `, { sourceId });

  return data.opportunities.edges[0]?.node.id ?? null;
};

const createCompany = async (row: DynamicsRow): Promise<string> => {
  const annualRevenueMicros = toCurrencyMicros(row.revenue);
  const data: Record<string, unknown> = {
    name: row.name,
    sourceId: row.source_id,
  };

  if (annualRevenueMicros !== null) {
    data.annualRevenue = {
      amountMicros: annualRevenueMicros,
      currencyCode: 'EUR',
    };
  }

  const result = await graphqlRequest<{ createCompany: { id: string; sourceId: string | null } }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    mutation CreateCompany($data: CompanyCreateInput!) {
      createCompany(data: $data) { id sourceId }
    }
  `,
    { data },
  );

  return result.createCompany.id;
};

const createOpportunity = async (row: DynamicsRow, companyId: string): Promise<string> => {
  const amountMicros = toCurrencyMicros(row.estimatedvalue);
  const data: Record<string, unknown> = {
    name: `${row.name} - ${row.opportunityid.slice(-12)}`,
    companyId,
    stage: mapStage(row.statecode),
    sourceId: row.opportunityid,
  };

  if (amountMicros !== null) {
    data.amount = {
      amountMicros,
      currencyCode: 'EUR',
    };
  }

  const result = await graphqlRequest<{ createOpportunity: { id: string; sourceId: string | null } }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    mutation CreateOpportunity($data: OpportunityCreateInput!) {
      createOpportunity(data: $data) { id sourceId }
    }
  `,
    { data },
  );

  return result.createOpportunity.id;
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const companyObject = await getObjectMetadata('company');
  await ensureSourceIdField(companyObject.id, companyObject.fields, 'Company');

  const opportunityObject = await getObjectMetadata('opportunity');
  await ensureSourceIdField(opportunityObject.id, opportunityObject.fields, 'Opportunity');

  const csvPath = path.resolve(__dirname, '../seed/dynamics-export.csv');
  const rows = parseCsv(csvPath);

  console.log(`Found ${rows.length} account rows in ${csvPath}`);

  let companiesCreated = 0;
  let opportunitiesCreated = 0;
  let skipped = 0;

  for (const row of rows) {
    let companyId = await findCompanyBySourceId(row.source_id);
    let opportunityId = await findOpportunityBySourceId(row.opportunityid);

    if (companyId && opportunityId) {
      console.log(`Skipping ${row.name} — company and opportunity already exist.`);
      skipped += 1;
      continue;
    }

    if (!companyId) {
      companyId = await createCompany(row);
      console.log(`Created company ${companyId} for ${row.name}.`);
      companiesCreated += 1;
    } else {
      console.log(`Reusing existing company ${companyId} for ${row.name}.`);
    }

    if (!opportunityId) {
      opportunityId = await createOpportunity(row, companyId);
      console.log(`Created opportunity ${opportunityId} for ${row.name}.`);
      opportunitiesCreated += 1;
    } else {
      console.log(`Reusing existing opportunity ${opportunityId} for ${row.name}.`);
    }
  }

  console.log(
    `\nSeed complete: ${companiesCreated} companies created, ${opportunitiesCreated} opportunities created, ${skipped} skipped.`,
  );
};

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
