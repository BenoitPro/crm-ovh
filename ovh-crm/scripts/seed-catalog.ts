import * as fs from 'fs';
import * as path from 'path';
import { OVH_CATALOG } from '../seed/ovh-catalog.ts';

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

const UNIVERSE_TO_ENUM: Record<string, string> = {
  bare_metal: 'BARE_METAL',
  public_cloud: 'PUBLIC_CLOUD',
  hosted_private_cloud: 'HOSTED_PRIVATE_CLOUD',
  web_cloud_telecom: 'WEB_CLOUD_TELECOM',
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

const findFirstOpportunity = async (): Promise<{ id: string; name: string }> => {
  const data = await graphqlRequest<{
    opportunities: { edges: { node: { id: string; name: string | null } }[] };
  }>(
    `
    query FindFirstOpportunity {
      opportunities(first: 1) {
        edges { node { id name } }
      }
    }
  `,
  );

  const opportunity = data.opportunities.edges[0]?.node;

  if (!opportunity) {
    throw new Error('No opportunity found. Run seed-dynamics.ts first.');
  }

  return { id: opportunity.id, name: opportunity.name ?? '(unnamed)' };
};

const countProductLineItems = async (opportunityId: string): Promise<number> => {
  const data = await graphqlRequest<{
    productLineItems: { totalCount: number };
  }>(
    `
    query CountProductLineItems($opportunityId: ID!) {
      productLineItems(filter: { opportunityId: { eq: $opportunityId } }) {
        totalCount
      }
    }
  `,
    { opportunityId },
  );

  return data.productLineItems.totalCount;
};

const createProductLineItem = async (
  opportunityId: string,
  item: (typeof OVH_CATALOG)[number],
): Promise<string> => {
  const universe = UNIVERSE_TO_ENUM[item.universe];
  if (!universe) {
    throw new Error(`Unknown universe "${item.universe}" for SKU ${item.sku}`);
  }

  const data = {
    name: item.name,
    productName: item.name,
    sku: item.sku,
    universe,
    quantity: 1,
    unitPriceEur: item.priceEur,
    totalEur: item.priceEur,
    opportunityId,
  };

  const result = await graphqlRequest<{ createProductLineItem: { id: string } }>(
    `
    mutation CreateProductLineItem($data: ProductLineItemCreateInput!) {
      createProductLineItem(data: $data) { id }
    }
  `,
    { data },
  );

  return result.createProductLineItem.id;
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const opportunity = await findFirstOpportunity();
  console.log(`Attaching catalog to opportunity "${opportunity.name}" (${opportunity.id})`);

  const existingCount = await countProductLineItems(opportunity.id);

  if (existingCount > 0) {
    console.log(
      `Skipping: ${existingCount} product line item(s) already linked to this opportunity.`,
    );
    return;
  }

  let created = 0;

  for (const item of OVH_CATALOG) {
    const id = await createProductLineItem(opportunity.id, item);
    console.log(`Created product line item ${id} (${item.sku}).`);
    created += 1;
  }

  console.log(`\nSeed catalog complete: ${created} product line items created.`);
};

main().catch((error) => {
  console.error('Seed catalog failed:', error);
  process.exit(1);
});
