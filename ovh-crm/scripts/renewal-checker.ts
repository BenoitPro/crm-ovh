import { restRequest } from './lib/api.ts';
import { loadEnv } from './lib/env.ts';

const env = loadEnv(__dirname);
const TWENTY_API_URL = env.TWENTY_API_URL || 'http://localhost:3003';
const TWENTY_API_KEY = env.TWENTY_API_KEY;

if (!TWENTY_API_KEY) {
  throw new Error('TWENTY_API_KEY is required in ovh-crm/.env.local');
}

const isDryRun = process.argv.includes('--dry-run');
const keywordIndex = process.argv.indexOf('--keyword');
const RENEWAL_KEYWORD =
  keywordIndex !== -1 && process.argv[keywordIndex + 1]
    ? process.argv[keywordIndex + 1]
    : 'renouvellement';

const startOfDayUTC = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const toDateString = (date: Date): string => {
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const addDays = (date: Date, days: number): Date => {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return startOfDayUTC(result);
};

const formatDueAt = (date: Date): string => {
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}T00:00:00.000Z`;
};

const titleContainsKeyword = (title: string | null | undefined, keyword: string): boolean =>
  Boolean(title?.toLowerCase().includes(keyword.toLowerCase()));

type Contract = {
  id: string;
  title: string | null;
  endDate: string | null;
  opportunityId: string | null;
};

type Task = {
  id: string;
  title: string | null;
};

type TaskTarget = {
  id: string;
  taskId: string;
  targetOpportunityId: string | null;
  task?: Task;
};

type PageInfo = {
  hasNextPage: boolean;
  endCursor: string | null;
};

const PAGE_SIZE = 100;

const fetchAllPages = async <T>(
  endpoint: string,
  dataKey: string,
  baseParams: URLSearchParams,
): Promise<T[]> => {
  const results: T[] = [];
  let startingAfter: string | undefined;

  while (true) {
    const params = new URLSearchParams(baseParams);
    params.set('limit', String(PAGE_SIZE));
    if (startingAfter) {
      params.set('starting_after', startingAfter);
    }

    const response = await restRequest<{
      data: Record<string, T[]>;
      pageInfo: PageInfo;
    }>(TWENTY_API_URL, TWENTY_API_KEY, `${endpoint}?${params.toString()}`);

    const pageData = response.data[dataKey] ?? [];
    results.push(...pageData);

    if (!response.pageInfo.hasNextPage || !response.pageInfo.endCursor) {
      break;
    }

    startingAfter = response.pageInfo.endCursor;
  }

  return results;
};

const findContractsExpiringWithin90Days = async (): Promise<Contract[]> => {
  const today = startOfDayUTC(new Date());
  const windowEnd = addDays(today, 90);
  const params = new URLSearchParams();
  params.append('filter', `endDate[gte]:${toDateString(today)}`);
  params.append('filter', `endDate[lte]:${toDateString(windowEnd)}`);

  return fetchAllPages<Contract>('/rest/contracts', 'contracts', params);
};

const findExistingRenewalTasks = async (
  opportunityId: string,
  keyword: string,
): Promise<Task[]> => {
  const params = new URLSearchParams();
  params.set('depth', '1');
  params.set('filter', `targetOpportunityId[eq]:${opportunityId}`);

  const taskTargets = await fetchAllPages<TaskTarget>(
    '/rest/taskTargets',
    'taskTargets',
    params,
  );

  return taskTargets
    .filter(
      (taskTarget): taskTarget is TaskTarget & { task: Task } =>
        Boolean(taskTarget.task) && taskTarget.targetOpportunityId === opportunityId,
    )
    .map((taskTarget) => taskTarget.task)
    .filter((task) => titleContainsKeyword(task.title, keyword));
};

const createRenewalTask = async (
  contract: Contract,
  dueAt: string,
): Promise<{ taskId: string; taskTargetId: string }> => {
  const taskTitle = `Renouvellement : ${contract.title ?? contract.id}`;
  const description = [
    `Tâche de renouvellement générée automatiquement pour le contrat ${contract.title ?? contract.id}.`,
    `Date de fin du contrat : ${contract.endDate ?? 'non renseignée'}.`,
    `Opportunité liée : ${contract.opportunityId ?? 'non renseignée'}.`,
  ].join('\n');

  const taskResult = await restRequest<{ data: { createTask: Task } }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    '/rest/tasks',
    {
      method: 'POST',
      body: JSON.stringify({
        title: taskTitle,
        bodyV2: { markdown: description },
        dueAt,
        status: 'TODO',
      }),
    },
  );

  const taskTargetResult = await restRequest<{ data: { createTaskTarget: { id: string } } }>(
    TWENTY_API_URL,
    TWENTY_API_KEY,
    '/rest/taskTargets',
    {
      method: 'POST',
      body: JSON.stringify({
        taskId: taskResult.data.createTask.id,
        targetOpportunityId: contract.opportunityId,
      }),
    },
  );

  return {
    taskId: taskResult.data.createTask.id,
    taskTargetId: taskTargetResult.data.createTaskTarget.id,
  };
};

const main = async () => {
  console.log(`Using Twenty API at ${TWENTY_API_URL}`);
  console.log(`Mode: ${isDryRun ? 'dry-run' : 'live'}`);
  console.log(`Renewal keyword: ${RENEWAL_KEYWORD}`);

  const contracts = await findContractsExpiringWithin90Days();
  const today = startOfDayUTC(new Date());
  console.log(`Found ${contracts.length} contract(s) expiring within 90 days.`);

  let createdCount = 0;
  let skippedCount = 0;

  for (const contract of contracts) {
    if (!contract.opportunityId) {
      console.log(
        `Skipping contract "${contract.title ?? contract.id}" — no linked opportunity.`,
      );
      skippedCount += 1;
      continue;
    }

    if (!contract.endDate) {
      console.log(`Skipping contract "${contract.title ?? contract.id}" — no endDate.`);
      skippedCount += 1;
      continue;
    }

    const existingTasks = await findExistingRenewalTasks(
      contract.opportunityId,
      RENEWAL_KEYWORD,
    );

    if (existingTasks.length > 0) {
      console.log(
        `Skipping contract "${contract.title ?? contract.id}" — ${existingTasks.length} renewal task(s) already exist.`,
      );
      skippedCount += 1;
      continue;
    }

    const endDate = startOfDayUTC(new Date(contract.endDate));
    let dueAt = addDays(endDate, -90);
    if (dueAt < today) {
      dueAt = today;
    }

    if (isDryRun) {
      console.log(
        `[dry-run] Would create task "Renouvellement : ${contract.title ?? contract.id}" due ${toDateString(dueAt)} for opportunity ${contract.opportunityId}.`,
      );
      createdCount += 1;
      continue;
    }

    const { taskId } = await createRenewalTask(contract, formatDueAt(dueAt));
    console.log(
      `Created renewal task ${taskId} for contract "${contract.title ?? contract.id}".`,
    );
    createdCount += 1;
  }

  console.log(
    `\nRenewal checker complete: ${createdCount} task(s) prepared/created, ${skippedCount} skipped.`,
  );
};

main().catch((error) => {
  console.error('Renewal checker failed:', error);
  process.exit(1);
});
