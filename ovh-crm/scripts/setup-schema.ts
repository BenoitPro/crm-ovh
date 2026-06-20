// Script: setup-schema.ts
// Creates the OVH CRM custom objects and the RGPD fields on Person via Twenty's
// Metadata REST API.
//
// Payload adaptation note:
// The task brief used lowercase / kebab values for SELECT options and the field
// type `text`. Twenty's Metadata API validates:
//   - field `type` must be uppercase (TEXT, SELECT, NUMBER, ...)
//   - SELECT option `value` must be UPPER_CASE snake_case
//   - each SELECT option needs a unique integer `position` starting at 0
// The French `label` values are kept exactly as specified. The mapping below
// shows the API-compliant value for each option:
//
// Contract.status:
//   DRAFT -> Brouillon, ACTIVE -> Actif, EXPIRED -> Expiré, RENEWED -> Renouvelé
// StakeholderLink.role:
//   ECONOMIC_BUYER -> Economic Buyer, CHAMPION -> Champion,
//   DECISION_MAKER -> Decision Maker, INFLUENCER -> Influencer,
//   TECHNICAL_EVALUATOR -> Technical Evaluator, COACH -> Coach, BLOCKER -> Blocker
// StakeholderLink.accessLevel:
//   GREEN -> Vert, YELLOW -> Jaune, RED -> Rouge
// ProductLineItem.universe:
//   BARE_METAL -> Bare Metal, PUBLIC_CLOUD -> Public Cloud,
//   HOSTED_PRIVATE_CLOUD -> Hosted Private Cloud,
//   WEB_CLOUD_TELECOM -> Web Cloud & Telecom
// ProvisioningStatus.orderStatus:
//   CHECKING -> Checking, DELIVERING -> Delivering,
//   DELIVERED -> Delivered, CANCELLED -> Cancelled
// ProvisioningStatus.taskStatus:
//   TODO -> To do, DOING -> Doing, DONE -> Done, ERROR -> Error
// Person.dataSource (RGPD):
//   MANUAL -> Manual, ENRICHMENT -> Enrichment, LINKEDIN -> LinkedIn,
//   DYNAMICS_IMPORT -> Dynamics Import
// Person.legalBasis (RGPD):
//   LEGITIMATE_INTEREST -> Intérêt légitime, CONSENT -> Consentement

import * as fs from 'fs';
import * as path from 'path';

type FieldOptionInput = {
  value: string;
  label: string;
  color: string;
};

type FieldOption = FieldOptionInput & {
  position: number;
};

type FieldDefinition = {
  name: string;
  type: string;
  label: string;
  options?: FieldOption[];
};

type RelationDefinition = {
  name: string;
  targetObjectNameSingular: string;
  relationType: string;
};

type ObjectDefinition = {
  nameSingular: string;
  namePlural: string;
  labelSingular: string;
  labelPlural: string;
  icon: string;
  fields: FieldDefinition[];
  relations: RelationDefinition[];
};

type ApiEntity = {
  id: string;
  name?: string;
  nameSingular?: string;
  namePlural?: string;
  objectMetadataId?: string;
};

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

const envPath = path.resolve(process.cwd(), 'ovh-crm/.env.local');
const env = parseEnvFile(envPath);

const TWENTY_API_URL = env.TWENTY_API_URL || 'http://localhost:3003';
const TWENTY_API_KEY = env.TWENTY_API_KEY;

if (!TWENTY_API_KEY) {
  throw new Error(
    'TWENTY_API_KEY is required. Add it to ovh-crm/.env.local and try again.',
  );
}

const buildOptions = (options: FieldOptionInput[]): FieldOption[] =>
  options.map((option, index) => ({ ...option, position: index }));

const objects: ObjectDefinition[] = [
  {
    nameSingular: 'contract',
    namePlural: 'contracts',
    labelSingular: 'Contrat',
    labelPlural: 'Contrats',
    icon: 'IconFileText',
    fields: [
      { name: 'title', type: 'TEXT', label: 'Titre' },
      { name: 'contractNumber', type: 'TEXT', label: 'Numéro' },
      {
        name: 'status',
        type: 'SELECT',
        label: 'Statut',
        options: buildOptions([
          { value: 'DRAFT', label: 'Brouillon', color: 'blue' },
          { value: 'ACTIVE', label: 'Actif', color: 'green' },
          { value: 'EXPIRED', label: 'Expiré', color: 'red' },
          { value: 'RENEWED', label: 'Renouvelé', color: 'purple' },
        ]),
      },
      { name: 'startDate', type: 'DATE', label: 'Début' },
      { name: 'endDate', type: 'DATE', label: 'Fin' },
      { name: 'arrEur', type: 'NUMBER', label: 'ARR (€)' },
      { name: 'pdfUrl', type: 'TEXT', label: 'PDF URL' },
      {
        name: 'extractedClauses',
        type: 'RICH_TEXT',
        label: 'Clauses extraites (RAG)',
      },
      { name: 'renewalAlertAt', type: 'DATE', label: 'Alerte renouvellement' },
    ],
    relations: [
      {
        name: 'company',
        targetObjectNameSingular: 'company',
        relationType: 'MANY_TO_ONE',
      },
      {
        name: 'opportunity',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
      },
    ],
  },
  {
    nameSingular: 'stakeholderLink',
    namePlural: 'stakeholderLinks',
    labelSingular: 'Lien stakeholder',
    labelPlural: 'Liens stakeholders',
    icon: 'IconUsersGroup',
    fields: [
      {
        name: 'role',
        type: 'SELECT',
        label: 'Rôle MEDDIC',
        options: buildOptions([
          { value: 'ECONOMIC_BUYER', label: 'Economic Buyer', color: 'blue' },
          { value: 'CHAMPION', label: 'Champion', color: 'green' },
          { value: 'DECISION_MAKER', label: 'Decision Maker', color: 'red' },
          { value: 'INFLUENCER', label: 'Influencer', color: 'yellow' },
          {
            value: 'TECHNICAL_EVALUATOR',
            label: 'Technical Evaluator',
            color: 'orange',
          },
          { value: 'COACH', label: 'Coach', color: 'purple' },
          { value: 'BLOCKER', label: 'Blocker', color: 'gray' },
        ]),
      },
      {
        name: 'accessLevel',
        type: 'SELECT',
        label: 'Accès',
        options: buildOptions([
          { value: 'GREEN', label: 'Vert', color: 'green' },
          { value: 'YELLOW', label: 'Jaune', color: 'yellow' },
          { value: 'RED', label: 'Rouge', color: 'red' },
        ]),
      },
      {
        name: 'influenceScore',
        type: 'NUMBER',
        label: 'Score influence (0-10)',
      },
      { name: 'notes', type: 'TEXT', label: 'Notes' },
    ],
    relations: [
      {
        name: 'person',
        targetObjectNameSingular: 'person',
        relationType: 'MANY_TO_ONE',
      },
      {
        name: 'company',
        targetObjectNameSingular: 'company',
        relationType: 'MANY_TO_ONE',
      },
      {
        name: 'reportsTo',
        targetObjectNameSingular: 'person',
        relationType: 'MANY_TO_ONE',
      },
    ],
  },
  {
    nameSingular: 'productLineItem',
    namePlural: 'productLineItems',
    labelSingular: 'Ligne produit',
    labelPlural: 'Lignes produit',
    icon: 'IconPackage',
    fields: [
      {
        name: 'universe',
        type: 'SELECT',
        label: 'Univers',
        options: buildOptions([
          { value: 'BARE_METAL', label: 'Bare Metal', color: 'blue' },
          { value: 'PUBLIC_CLOUD', label: 'Public Cloud', color: 'green' },
          {
            value: 'HOSTED_PRIVATE_CLOUD',
            label: 'Hosted Private Cloud',
            color: 'purple',
          },
          {
            value: 'WEB_CLOUD_TELECOM',
            label: 'Web Cloud & Telecom',
            color: 'orange',
          },
        ]),
      },
      { name: 'productName', type: 'TEXT', label: 'Produit' },
      { name: 'quantity', type: 'NUMBER', label: 'Qté' },
      { name: 'unitPriceEur', type: 'NUMBER', label: 'PU (€)' },
      { name: 'totalEur', type: 'NUMBER', label: 'Total (€)' },
      { name: 'sku', type: 'TEXT', label: 'SKU OVH' },
    ],
    relations: [
      {
        name: 'opportunity',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
      },
    ],
  },
  {
    nameSingular: 'provisioningStatus',
    namePlural: 'provisioningStatuses',
    labelSingular: 'Statut provisioning',
    labelPlural: 'Statuts provisioning',
    icon: 'IconServer',
    fields: [
      { name: 'orderId', type: 'TEXT', label: 'Order ID' },
      {
        name: 'orderStatus',
        type: 'SELECT',
        label: 'Statut commande',
        options: buildOptions([
          { value: 'CHECKING', label: 'Checking', color: 'blue' },
          { value: 'DELIVERING', label: 'Delivering', color: 'yellow' },
          { value: 'DELIVERED', label: 'Delivered', color: 'green' },
          { value: 'CANCELLED', label: 'Cancelled', color: 'red' },
        ]),
      },
      { name: 'serverName', type: 'TEXT', label: 'Nom serveur' },
      {
        name: 'taskStatus',
        type: 'SELECT',
        label: 'Statut tâche',
        options: buildOptions([
          { value: 'TODO', label: 'To do', color: 'gray' },
          { value: 'DOING', label: 'Doing', color: 'blue' },
          { value: 'DONE', label: 'Done', color: 'green' },
          { value: 'ERROR', label: 'Error', color: 'red' },
        ]),
      },
      { name: 'installSteps', type: 'TEXT', label: 'Étapes install (JSON)' },
      { name: 'progressPct', type: 'NUMBER', label: 'Avancement (%)' },
      { name: 'lastPolledAt', type: 'DATE', label: 'Dernier polling' },
    ],
    relations: [
      {
        name: 'opportunity',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
      },
    ],
  },
];

const rgpdFields: FieldDefinition[] = [
  {
    name: 'dataSource',
    type: 'SELECT',
    label: 'Source donnée',
    options: buildOptions([
      { value: 'MANUAL', label: 'Manual', color: 'blue' },
      { value: 'ENRICHMENT', label: 'Enrichment', color: 'green' },
      { value: 'LINKEDIN', label: 'LinkedIn', color: 'blue' },
      { value: 'DYNAMICS_IMPORT', label: 'Dynamics Import', color: 'purple' },
    ]),
  },
  {
    name: 'legalBasis',
    type: 'SELECT',
    label: 'Base légale',
    options: buildOptions([
      {
        value: 'LEGITIMATE_INTEREST',
        label: 'Intérêt légitime',
        color: 'blue',
      },
      { value: 'CONSENT', label: 'Consentement', color: 'green' },
    ]),
  },
  { name: 'collectedAt', type: 'DATE', label: 'Collecté le' },
  { name: 'lastContactAt', type: 'DATE', label: 'Dernier contact' },
  { name: 'optOut', type: 'BOOLEAN', label: 'Opt-out' },
  { name: 'art14InformedAt', type: 'DATE', label: 'Art.14 informé le' },
];

const callApi = async <T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> => {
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

const listObjects = async (): Promise<ApiEntity[]> => {
  const response = await callApi<{ data: ApiEntity[] }>('/rest/metadata/objects');
  return response.data;
};

const createObject = async (object: ObjectDefinition) => {
  const result = await callApi<ApiEntity>('/rest/metadata/objects', {
    method: 'POST',
    body: JSON.stringify(object),
  });
  console.log(`Created object "${object.nameSingular}" → ${result.id}`);
};

const findPersonObject = async (
  existingObjects: ApiEntity[],
): Promise<{ id: string; fieldNames: Set<string> }> => {
  const personSummary = existingObjects.find(
    (object) => object.nameSingular === 'person',
  );

  if (!personSummary) {
    throw new Error('Native Person object not found in metadata.');
  }

  const person = await callApi<{ id: string; fields: ApiEntity[] }>(
    `/rest/metadata/objects/${personSummary.id}`,
  );
  const fieldNames = new Set(
    person.fields.map((field) => field.name).filter((name): name is string =>
      Boolean(name),
    ),
  );

  return { id: person.id, fieldNames };
};

const createField = async (field: FieldDefinition, objectMetadataId: string) => {
  const result = await callApi<ApiEntity>('/rest/metadata/fields', {
    method: 'POST',
    body: JSON.stringify({ ...field, objectMetadataId }),
  });
  console.log(`Created field "${field.name}" → ${result.id}`);
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const existingObjects = await listObjects();
  const existingObjectNames = new Set(
    existingObjects.map((object) => object.nameSingular).filter(Boolean),
  );

  for (const object of objects) {
    if (existingObjectNames.has(object.nameSingular)) {
      console.log(`Object "${object.nameSingular}" already exists, skipping.`);
      continue;
    }

    try {
      await createObject(object);
    } catch (error) {
      console.error(`Failed to create object "${object.nameSingular}":`, error);
    }
  }

  const person = await findPersonObject(existingObjects);
  console.log(`Found Person object → ${person.id}`);

  for (const field of rgpdFields) {
    if (person.fieldNames.has(field.name)) {
      console.log(`Field "${field.name}" already exists on Person, skipping.`);
      continue;
    }

    try {
      await createField(field, person.id);
    } catch (error) {
      console.error(`Failed to create field "${field.name}":`, error);
    }
  }

  console.log('Schema setup complete.');
};

main().catch((error) => {
  console.error('Schema setup failed:', error);
  process.exit(1);
});
