import express from 'express';
import type { Request, Response } from 'express';
import { loadEnv } from './lib/env.ts';

const env = loadEnv(__dirname);
const PORT = parseInt(env.OVH_MOCK_URL?.split(':').pop() ?? '3099', 10);

type OrderStatus = 'checking' | 'delivering' | 'delivered';

type Order = {
  orderId: string;
  status: OrderStatus;
  createdAt: number;
};

const orders = new Map<string, Order>();

const scheduleStatusUpdate = (orderId: string, status: OrderStatus, delayMs: number) => {
  setTimeout(() => {
    const order = orders.get(orderId);
    if (order) {
      order.status = status;
      console.log(`Order ${orderId} status updated to ${status}`);
    }
  }, delayMs);
};

type InstallStep = {
  step: string;
  comment: string;
  status: 'todo' | 'doing' | 'done';
};

const INSTALL_START_TIMES = new Map<string, number>();

const getInstallProgress = (serverName: string): { progress: number; elapsedSeconds: number } => {
  if (!INSTALL_START_TIMES.has(serverName)) {
    INSTALL_START_TIMES.set(serverName, Date.now() - 45_000);
  }
  const startTime = INSTALL_START_TIMES.get(serverName)!;
  const elapsedSeconds = Math.floor((Date.now() - startTime) / 1000);
  return { progress: Math.min(elapsedSeconds, 100), elapsedSeconds };
};

const buildInstallSteps = (elapsedSeconds: number): InstallStep[] => {
  const steps: InstallStep[] = [
    { step: 'SetupIpBlockForServer', comment: 'Setup network', status: 'todo' },
    { step: 'SetReverseOnIp', comment: 'Set reverse DNS', status: 'todo' },
    { step: 'InstallationTemplate', comment: 'OS install', status: 'todo' },
    { step: 'PostInstallation', comment: 'Post-install scripts', status: 'todo' },
  ];

  if (elapsedSeconds > 10) {
    steps[0]!.status = 'done';
  }
  if (elapsedSeconds > 20) {
    steps[1]!.status = 'done';
  }
  if (elapsedSeconds > 30) {
    steps[2]!.status = elapsedSeconds > 90 ? 'done' : 'doing';
  }
  if (elapsedSeconds > 70) {
    steps[3]!.status = elapsedSeconds >= 100 ? 'done' : 'doing';
  }

  return steps;
};

const getCurrentStep = (steps: InstallStep[]): string => {
  const doingStep = steps.find((step) => step.status === 'doing');
  if (doingStep) {
    return doingStep.step;
  }
  const firstTodo = steps.find((step) => step.status === 'todo');
  return firstTodo?.step ?? steps[steps.length - 1]!.step;
};

const app = express();
app.use(express.json());

app.post('/mock/order', (_request: Request, response: Response) => {
  const orderId = Date.now().toString();
  const order: Order = {
    orderId,
    status: 'checking',
    createdAt: Date.now(),
  };
  orders.set(orderId, order);

  scheduleStatusUpdate(orderId, 'delivering', 10_000);
  scheduleStatusUpdate(orderId, 'delivered', 60_000);

  console.log(`Created mock order ${orderId}`);
  response.status(201).json({ orderId });
});

app.get('/me/order/:id/status', (request: Request, response: Response) => {
  const { id } = request.params;
  const order = orders.get(id);

  if (!order) {
    response.status(404).json({ message: 'Order not found' });
    return;
  }

  response.json({ status: order.status });
});

app.get('/dedicated/server/:name/task/:taskId', (request: Request, response: Response) => {
  const { name, taskId } = request.params;
  const id = parseInt(taskId, 10);

  if (Number.isNaN(id)) {
    response.status(400).json({ message: 'Invalid task ID' });
    return;
  }

  const now = new Date().toISOString();
  response.json({
    id,
    function: 'reinstallServer',
    comment: 'Reinstalling dedicated server',
    status: 'doing',
    startDate: now,
    doneDate: null,
    serverName: name,
  });
});

app.get('/dedicated/server/:name/install/status', (request: Request, response: Response) => {
  const { name } = request.params;
  const { progress, elapsedSeconds } = getInstallProgress(name);
  const steps = buildInstallSteps(elapsedSeconds);

  response.json({
    progress,
    currentStep: getCurrentStep(steps),
    steps,
  });
});

app.listen(PORT, () => {
  console.log(`OVH mock server listening on port ${PORT}`);
});
