import { OVH_CATALOG } from '../seed/ovh-catalog.ts';
import { loadEnv } from './lib/env.ts';
import { graphqlRequest } from './lib/api.ts';

const env = loadEnv(__dirname);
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

const findSeededOpportunities = async (): Promise<{ id: string; name: string; sourceId: string }[]> => {
  const data = await graphqlRequest<{
    opportunities: { edges: { node: { id: string; name: string | null; sourceId: string | null } }[] };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    query FindSeededOpportunities {
      opportunities(filter: { sourceId: { is: NOT_NULL } }) {
        edges { node { id name sourceId } }
      }
    }
  `,
  );

  return data.opportunities.edges
    .map((edge) => edge.node)
    .filter((node): node is { id: string; name: string; sourceId: string } =>
      Boolean(node.sourceId),
    );
};

const findExistingSkusForOpportunity = async (opportunityId: string): Promise<Set<string>> => {
  const data = await graphqlRequest<{
    productLineItems: { edges: { node: { sku: string | null } }[] };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    query FindExistingSkus($opportunityId: ID!) {
      productLineItems(filter: { opportunityId: { eq: $opportunityId } }) {
        edges { node { sku } }
      }
    }
  `,
    { opportunityId },
  );

  return new Set(
    data.productLineItems.edges
      .map((edge) => edge.node.sku)
      .filter((sku): sku is string => Boolean(sku)),
  );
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
    TWENTY_API_URL,
    TWENTY_API_KEY,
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

  const opportunities = await findSeededOpportunities();

  if (opportunities.length === 0) {
    throw new Error('No seeded opportunities found. Run seed-dynamics.ts first.');
  }

  console.log(`Attaching catalog to ${opportunities.length} seeded opportunity(ies).`);

  let totalCreated = 0;

  for (const opportunity of opportunities) {
    const existingSkus = await findExistingSkusForOpportunity(opportunity.id);
    const missingItems = OVH_CATALOG.filter((item) => !existingSkus.has(item.sku));

    if (missingItems.length === 0) {
      console.log(
        `Skipping "${opportunity.name}" — all ${OVH_CATALOG.length} catalog items already linked.`,
      );
      continue;
    }

    console.log(
      `Attaching ${missingItems.length} item(s) to "${opportunity.name}" (${opportunity.id}).`,
    );

    for (const item of missingItems) {
      const id = await createProductLineItem(opportunity.id, item);
      console.log(`  Created product line item ${id} (${item.sku}).`);
      totalCreated += 1;
    }
  }

  console.log(`\nSeed catalog complete: ${totalCreated} product line item(s) created.`);
};

main().catch((error) => {
  console.error('Seed catalog failed:', error);
  process.exit(1);
});
