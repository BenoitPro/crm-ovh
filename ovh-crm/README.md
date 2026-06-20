# OVH CRM automation scripts

This folder contains standalone scripts that interact with the OVH mock API and the Twenty CRM REST API.

## Setup

Install dependencies from this folder:

```bash
cd ovh-crm
yarn install
```

Required environment variables are read from `ovh-crm/.env.local`. Copy `.env.local.example` to `.env.local` and fill in at least:

- `TWENTY_API_URL` — base URL of the Twenty server (default: `http://localhost:3003`)
- `TWENTY_API_KEY` — Twenty API key
- `OVH_MOCK_URL` — URL of the mock OVH API (default: `http://localhost:3099`)

## Scripts

### OVH mock server

Starts a local Express server that reproduces OVH API JSON structures on port `3099`.

```bash
yarn mock-server
```

Or in the background:

```bash
npx ts-node scripts/ovh-mock-server.ts &
```

Test it:

```bash
curl -X POST http://localhost:3099/mock/order
curl http://localhost:3099/me/order/<orderId>/status
curl http://localhost:3099/dedicated/server/ns12345/task/123
curl http://localhost:3099/dedicated/server/ns12345/install/status
```

### Contract renewal checker

Queries Twenty for contracts ending within 90 days and creates a renewal task on the linked opportunity if none exists yet.

```bash
# Dry-run: logs what would be created without writing anything
yarn renewal-checker:dry-run

# Live run
yarn renewal-checker

# Use a custom keyword instead of "renouvellement"
npx ts-node scripts/renewal-checker.ts --keyword renewal
```

The checker is idempotent: re-running it will not create duplicate tasks as long as an existing task title contains the keyword.
