import * as fs from 'fs';
import * as path from 'path';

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

const callApi = async <T>(endpoint: string, options: RequestInit = {}): Promise<T> => {
  const url = `${TWENTY_API_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${TWENTY_API_KEY}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  const responseBody = (await response.json()) as Record<string, unknown>;

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} on ${endpoint}: ${JSON.stringify(responseBody)}`,
    );
  }

  return responseBody as T;
};

const graphqlRequest = async <T>(query: string, variables?: Record<string, unknown>): Promise<T> => {
  const response = await fetch(`${TWENTY_API_URL}/graphql`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TWENTY_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  const responseBody = (await response.json()) as { data?: T; errors?: unknown[] };

  if (responseBody.errors) {
    throw new Error(`GraphQL error: ${JSON.stringify(responseBody.errors)}`);
  }

  if (!responseBody.data) {
    throw new Error('GraphQL response contained no data.');
  }

  return responseBody.data;
};

const getCompanyObject = async (): Promise<{ id: string; fields: ApiEntity[] }> => {
  const objects = await callApi<{ data: ApiEntity[] }>('/rest/metadata/objects');
  const company = objects.data.find((object) => object.nameSingular === 'company');

  if (!company) {
    throw new Error('Company object not found in metadata.');
  }

  return callApi<{ id: string; fields: ApiEntity[] }>(`/rest/metadata/objects/${company.id}`);
};

const ensureSourceIdField = async (companyObjectId: string, existingFields: ApiEntity[]) => {
  if (existingFields.some((field) => field.name === 'sourceId')) {
    console.log('Company.sourceId field already exists.');
    return;
  }

  await callApi<ApiEntity>('/rest/metadata/fields', {
    method: 'POST',
    body: JSON.stringify({
      objectMetadataId: companyObjectId,
      type: 'TEXT',
      name: 'sourceId',
      label: 'Dynamics Source ID',
    }),
  });

  console.log('Created Company.sourceId field.');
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

const findCompanyBySourceId = async (sourceId: string): Promise<string | null> => {
  const data = await graphqlRequest<{
    companies: { edges: { node: { id: string; sourceId: string | null } }[] };
  }>(
    `
    query FindCompanyBySourceId($sourceId: String!) {
      companies(filter: { sourceId: { eq: $sourceId } }) {
        edges { node { id sourceId } }
      }
    }
  `,
    { sourceId },
  );

  return data.companies.edges[0]?.node.id ?? null;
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
  };

  if (amountMicros !== null) {
    data.amount = {
      amountMicros,
      currencyCode: 'EUR',
    };
  }

  const result = await graphqlRequest<{ createOpportunity: { id: string; companyId: string | null } }>(
    `
    mutation CreateOpportunity($data: OpportunityCreateInput!) {
      createOpportunity(data: $data) { id companyId }
    }
  `,
    { data },
  );

  return result.createOpportunity.id;
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const companyObject = await getCompanyObject();
  await ensureSourceIdField(companyObject.id, companyObject.fields);

  const csvPath = path.resolve(__dirname, '../seed/dynamics-export.csv');
  const rows = parseCsv(csvPath);

  console.log(`Found ${rows.length} account rows in ${csvPath}`);

  let created = 0;
  let skipped = 0;

  for (const row of rows) {
    const existingCompanyId = await findCompanyBySourceId(row.source_id);

    if (existingCompanyId) {
      console.log(`Skipping ${row.name} (source_id ${row.source_id}) — already exists.`);
      skipped += 1;
      continue;
    }

    const companyId = await createCompany(row);
    const opportunityId = await createOpportunity(row, companyId);

    console.log(
      `Created company ${companyId} and opportunity ${opportunityId} for ${row.name}.`,
    );
    created += 1;
  }

  console.log(`\nSeed complete: ${created} created, ${skipped} skipped.`);
};

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
