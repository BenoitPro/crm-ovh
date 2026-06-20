// Script: setup-schema.ts
// Creates the OVH CRM custom objects and the RGPD fields on Person via Twenty's
// Metadata REST API.
//
// Important: POST /rest/metadata/objects ignores `fields` and `relations`. This
// script therefore creates objects first, then creates each field and relation
// separately via POST /rest/metadata/fields.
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
// StakeholderLink.meddicRole:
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
  label: string;
  targetObjectNameSingular: string;
  relationType: 'MANY_TO_ONE' | 'ONE_TO_MANY';
  targetFieldLabel: string;
  targetFieldIcon: string;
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
  type?: string;
  label?: string;
};

type CreatedObject = {
  definition: ObjectDefinition;
  id: string;
  fieldNames: Set<string>;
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

const envPath = path.resolve(__dirname, '../.env.local');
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
        label: 'Société',
        targetObjectNameSingular: 'company',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Contrats',
        targetFieldIcon: 'IconFileText',
      },
      {
        name: 'opportunity',
        label: 'Opportunité',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Contrats',
        targetFieldIcon: 'IconFileText',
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
        name: 'meddicRole',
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
        label: 'Personne',
        targetObjectNameSingular: 'person',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Liens stakeholders',
        targetFieldIcon: 'IconUsersGroup',
      },
      {
        name: 'company',
        label: 'Société',
        targetObjectNameSingular: 'company',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Liens stakeholders',
        targetFieldIcon: 'IconUsersGroup',
      },
      {
        name: 'reportsTo',
        label: 'Reports à',
        targetObjectNameSingular: 'person',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Liens stakeholders (reports to)',
        targetFieldIcon: 'IconUsersGroup',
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
        label: 'Opportunité',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Lignes produit',
        targetFieldIcon: 'IconPackage',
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
        label: 'Opportunité',
        targetObjectNameSingular: 'opportunity',
        relationType: 'MANY_TO_ONE',
        targetFieldLabel: 'Statuts provisioning',
        targetFieldIcon: 'IconServer',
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

const getObject = async (id: string): Promise<{ id: string; fields: ApiEntity[] }> =>
  callApi(`/rest/metadata/objects/${id}`);

const createObject = async (object: ObjectDefinition): Promise<ApiEntity> => {
  const payload = {
    nameSingular: object.nameSingular,
    namePlural: object.namePlural,
    labelSingular: object.labelSingular,
    labelPlural: object.labelPlural,
    icon: object.icon,
    isCustom: true,
  };

  const result = await callApi<ApiEntity>('/rest/metadata/objects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  console.log(`Created object "${object.nameSingular}" → ${result.id}`);
  return result;
};

const createField = async (
  field: FieldDefinition,
  objectMetadataId: string,
): Promise<ApiEntity> => {
  const result = await callApi<ApiEntity>('/rest/metadata/fields', {
    method: 'POST',
    body: JSON.stringify({ ...field, objectMetadataId }),
  });

  console.log(`Created field "${field.name}" on ${objectMetadataId} → ${result.id}`);
  return result;
};

const createRelation = async (
  relation: RelationDefinition,
  sourceObjectId: string,
  targetObjectId: string,
): Promise<ApiEntity> => {
  const result = await callApi<ApiEntity>('/rest/metadata/fields', {
    method: 'POST',
    body: JSON.stringify({
      objectMetadataId: sourceObjectId,
      type: 'RELATION',
      name: relation.name,
      label: relation.label,
      relationCreationPayload: {
        type: relation.relationType,
        targetObjectMetadataId: targetObjectId,
        targetFieldLabel: relation.targetFieldLabel,
        targetFieldIcon: relation.targetFieldIcon,
      },
    }),
  });

  console.log(`Created relation "${relation.name}" on ${sourceObjectId} → ${result.id}`);
  return result;
};

const ensureObject = async (
  object: ObjectDefinition,
  existingObjects: ApiEntity[],
): Promise<CreatedObject> => {
  const existing = existingObjects.find(
    (item) => item.nameSingular === object.nameSingular,
  );

  if (existing) {
    console.log(`Object "${object.nameSingular}" already exists, reusing.`);
    const details = await getObject(existing.id);
    return {
      definition: object,
      id: existing.id,
      fieldNames: new Set(
        details.fields.map((field) => field.name).filter((name): name is string =>
          Boolean(name),
        ),
      ),
    };
  }

  const created = await createObject(object);
  return {
    definition: object,
    id: created.id,
    fieldNames: new Set(),
  };
};

const ensureField = async (
  field: FieldDefinition,
  objectMetadataId: string,
  existingFieldNames: Set<string>,
) => {
  if (existingFieldNames.has(field.name)) {
    console.log(`Field "${field.name}" already exists, skipping.`);
    return;
  }

  const created = await createField(field, objectMetadataId);
  existingFieldNames.add(field.name);
  return created;
};

const ensureRelation = async (
  relation: RelationDefinition,
  sourceObjectId: string,
  targetObjectId: string,
  existingFieldNames: Set<string>,
) => {
  if (existingFieldNames.has(relation.name)) {
    console.log(`Relation "${relation.name}" already exists, skipping.`);
    return;
  }

  const created = await createRelation(relation, sourceObjectId, targetObjectId);
  existingFieldNames.add(relation.name);
  return created;
};

const setupCustomObjects = async (
  existingObjects: ApiEntity[],
): Promise<CreatedObject[]> => {
  const objectIdByName = new Map(
    existingObjects
      .filter((object) => object.nameSingular)
      .map((object) => [object.nameSingular, object.id]),
  );

  const createdObjects: CreatedObject[] = [];

  for (const object of objects) {
    const createdObject = await ensureObject(object, existingObjects);
    objectIdByName.set(object.nameSingular, createdObject.id);
    createdObjects.push(createdObject);

    for (const field of object.fields) {
      await ensureField(field, createdObject.id, createdObject.fieldNames);
    }

    for (const relation of object.relations) {
      const targetObjectId = objectIdByName.get(relation.targetObjectNameSingular);

      if (!targetObjectId) {
        throw new Error(
          `Target object "${relation.targetObjectNameSingular}" not found for relation "${relation.name}".`,
        );
      }

      await ensureRelation(
        relation,
        createdObject.id,
        targetObjectId,
        createdObject.fieldNames,
      );
    }
  }

  return createdObjects;
};

const setupRgpdFields = async (existingObjects: ApiEntity[]) => {
  const person = existingObjects.find((object) => object.nameSingular === 'person');

  if (!person) {
    throw new Error('Native Person object not found in metadata.');
  }

  const personDetails = await getObject(person.id);
  const existingFieldNames = new Set(
    personDetails.fields.map((field) => field.name).filter((name): name is string =>
      Boolean(name),
    ),
  );

  console.log(`Found Person object → ${person.id}`);

  for (const field of rgpdFields) {
    await ensureField(field, person.id, existingFieldNames);
  }
};

const verifySetup = async (createdObjects: CreatedObject[]) => {
  console.log('\n--- Verification ---');
  let allOk = true;

  for (const createdObject of createdObjects) {
    const details = await getObject(createdObject.id);
    const actualFieldNames = new Set(
      details.fields.map((field) => field.name).filter((name): name is string =>
        Boolean(name),
      ),
    );

    const expectedFieldNames = new Set([
      ...createdObject.definition.fields.map((field) => field.name),
      ...createdObject.definition.relations.map((relation) => relation.name),
    ]);

    const missing = [...expectedFieldNames].filter(
      (name) => !actualFieldNames.has(name),
    );

    if (missing.length > 0) {
      console.error(
        `Verification failed for "${createdObject.definition.nameSingular}": missing ${missing.join(', ')}`,
      );
      allOk = false;
    } else {
      console.log(
        `Verified "${createdObject.definition.nameSingular}" has ${expectedFieldNames.size} expected fields/relations.`,
      );
    }
  }

  const person = (await listObjects()).find((object) => object.nameSingular === 'person');
  if (!person) {
    throw new Error('Person object not found during verification.');
  }

  const personDetails = await getObject(person.id);
  const personFieldNames = new Set(
    personDetails.fields.map((field) => field.name).filter((name): name is string =>
      Boolean(name),
    ),
  );
  const missingRgpd = rgpdFields
    .map((field) => field.name)
    .filter((name) => !personFieldNames.has(name));

  if (missingRgpd.length > 0) {
    console.error(
      `Verification failed for Person: missing ${missingRgpd.join(', ')}`,
    );
    allOk = false;
  } else {
    console.log(`Verified "person" has ${rgpdFields.length} expected RGPD fields.`);
  }

  if (!allOk) {
    throw new Error('Verification failed.');
  }

  console.log('Verification passed.');
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const existingObjects = await listObjects();
  const createdObjects = await setupCustomObjects(existingObjects);
  await setupRgpdFields(existingObjects);
  await verifySetup(createdObjects);

  console.log('Schema setup complete.');
};

main().catch((error) => {
  console.error('Schema setup failed:', error);
  process.exit(1);
});
