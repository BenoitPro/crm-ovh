import { loadEnv } from './lib/env.ts';
import { graphqlRequest } from './lib/api.ts';

const env = loadEnv(__dirname);
const TWENTY_API_URL = env.TWENTY_API_URL || 'http://localhost:3003';
const TWENTY_API_KEY = env.TWENTY_API_KEY;

if (!TWENTY_API_KEY) {
  throw new Error('TWENTY_API_KEY is required in ovh-crm/.env.local');
}

type FullName = {
  firstName: string;
  lastName: string;
};

type PersonRecord = {
  id: string;
  name: FullName;
  emails?: { primaryEmail: string | null } | null;
};

type StakeholderDefinition = {
  accessLevel: string;
  email: string;
  firstName: string;
  influenceScore: number;
  jobTitle: string;
  lastName: string;
  meddicRole: string;
  notes: string;
  reportsToEmail: string | null;
};

const STAKEHOLDERS: StakeholderDefinition[] = [
  {
    firstName: 'Marie',
    lastName: 'Dupont',
    email: 'marie.dupont@credit-agricole.fr',
    jobTitle: 'Directrice Informatique',
    meddicRole: 'ECONOMIC_BUYER',
    accessLevel: 'GREEN',
    influenceScore: 9,
    notes: 'Decision maker on IT infrastructure budget.',
    reportsToEmail: null,
  },
  {
    firstName: 'Jean',
    lastName: 'Martin',
    email: 'jean.martin@credit-agricole.fr',
    jobTitle: 'Responsable Infrastructure',
    meddicRole: 'TECHNICAL_EVALUATOR',
    accessLevel: 'YELLOW',
    influenceScore: 7,
    notes: 'Leads technical evaluation committee.',
    reportsToEmail: 'marie.dupont@credit-agricole.fr',
  },
  {
    firstName: 'Lucas',
    lastName: 'Bernard',
    email: 'lucas.bernard@credit-agricole.fr',
    jobTitle: 'Cloud Architect',
    meddicRole: 'CHAMPION',
    accessLevel: 'GREEN',
    influenceScore: 8,
    notes: 'Strong internal advocate for OVHcloud.',
    reportsToEmail: 'jean.martin@credit-agricole.fr',
  },
  {
    firstName: 'Sophie',
    lastName: 'Leroy',
    email: 'sophie.leroy@credit-agricole.fr',
    jobTitle: 'Security Officer',
    meddicRole: 'BLOCKER',
    accessLevel: 'RED',
    influenceScore: 6,
    notes: 'Pushing back on data residency guarantees.',
    reportsToEmail: 'marie.dupont@credit-agricole.fr',
  },
];

const findCreditAgricoleCompany = async (): Promise<string | null> => {
  const data = await graphqlRequest<{
    companies: {
      edges: { node: { id: string; name: string | null } }[];
    };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    query FindCreditAgricole {
      companies(first: 100) {
        edges { node { id name } }
      }
    }
  `,
  );

  const match = data.companies.edges.find((edge) => {
    const normalized = edge.node.name?.toLowerCase() ?? '';
    return (
      normalized.includes('crédit agricole') ||
      normalized.includes('credit agricole')
    );
  });

  return match?.node.id ?? null;
};

const listPeople = async (): Promise<PersonRecord[]> => {
  const data = await graphqlRequest<{
    people: { edges: { node: PersonRecord }[] };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    query ListPeople {
      people(first: 200) {
        edges { node { id name { firstName lastName } emails { primaryEmail } } }
      }
    }
  `,
  );

  return data.people.edges.map((edge) => edge.node);
};

const createPerson = async (
  definition: StakeholderDefinition,
): Promise<PersonRecord> => {
  const result = await graphqlRequest<{ createPerson: PersonRecord }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    mutation CreatePerson($data: PersonCreateInput!) {
      createPerson(data: $data) {
        id
        name { firstName lastName }
        emails { primaryEmail }
      }
    }
  `,
    {
      data: {
        emails: { primaryEmail: definition.email },
        jobTitle: definition.jobTitle,
        name: {
          firstName: definition.firstName,
          lastName: definition.lastName,
        },
      },
    },
  );

  return result.createPerson;
};

const findExistingStakeholderLinks = async (
  companyId: string,
): Promise<Set<string>> => {
  const data = await graphqlRequest<{
    stakeholderLinks: {
      edges: { node: { id: string; personId: string | null } }[];
    };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    query FindStakeholderLinks($companyId: ID!) {
      stakeholderLinks(filter: { companyId: { eq: $companyId } }, first: 100) {
        edges { node { id personId } }
      }
    }
  `,
    { companyId },
  );

  return new Set(
    data.stakeholderLinks.edges
      .map((edge) => edge.node.personId)
      .filter((personId): personId is string => personId !== null),
  );
};

const createStakeholderLink = async (
  companyId: string,
  personId: string,
  reportsToId: string | null,
  definition: StakeholderDefinition,
): Promise<string> => {
  const result = await graphqlRequest<{
    createStakeholderLink: { id: string };
  }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    `
    mutation CreateStakeholderLink($data: StakeholderLinkCreateInput!) {
      createStakeholderLink(data: $data) { id }
    }
  `,
    {
      data: {
        accessLevel: definition.accessLevel,
        companyId,
        influenceScore: definition.influenceScore,
        meddicRole: definition.meddicRole,
        notes: definition.notes,
        personId,
        ...(reportsToId ? { reportsToId } : {}),
      },
    },
  );

  return result.createStakeholderLink.id;
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);

  const companyId = await findCreditAgricoleCompany();

  if (!companyId) {
    throw new Error(
      'Could not find a company matching "Crédit Agricole". Run seed-dynamics.ts first.',
    );
  }

  console.log(`Found company ${companyId}.`);

  const existingStakeholderPersonIds = await findExistingStakeholderLinks(
    companyId,
  );
  const people = await listPeople();
  const peopleByEmail = new Map(
    people
      .filter((person) => person.emails?.primaryEmail)
      .map((person) => [person.emails!.primaryEmail!, person]),
  );

  let peopleCreated = 0;
  let stakeholdersCreated = 0;
  let stakeholdersSkipped = 0;

  for (const definition of STAKEHOLDERS) {
    let person = peopleByEmail.get(definition.email);

    if (!person) {
      person = await createPerson(definition);
      peopleByEmail.set(definition.email, person);
      peopleCreated += 1;
      console.log(
        `Created person ${person.id} (${definition.firstName} ${definition.lastName}).`,
      );
    } else {
      console.log(
        `Reusing person ${person.id} (${definition.firstName} ${definition.lastName}).`,
      );
    }

    if (existingStakeholderPersonIds.has(person.id)) {
      console.log(
        `Skipping stakeholder link for ${definition.email} — already exists.`,
      );
      stakeholdersSkipped += 1;
      continue;
    }

    const reportsToId = definition.reportsToEmail
      ? peopleByEmail.get(definition.reportsToEmail)?.id ?? null
      : null;

    const stakeholderLinkId = await createStakeholderLink(
      companyId,
      person.id,
      reportsToId,
      definition,
    );

    console.log(
      `Created stakeholder link ${stakeholderLinkId} for ${definition.email}.`,
    );
    stakeholdersCreated += 1;
  }

  console.log(
    `\nSeed stakeholders complete: ${peopleCreated} people created, ${stakeholdersCreated} stakeholder link(s) created, ${stakeholdersSkipped} skipped.`,
  );
};

main().catch((error) => {
  console.error('Seed stakeholders failed:', error);
  process.exit(1);
});
