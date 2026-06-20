# CRM OVH Hackathon — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Build a POC KAM CRM for OVH FSI accounts on top of Twenty, with custom objects, power map, contract RAG, live OVH provisioning mock, and CRO dashboard.

**Architecture:** Fork twentyhq/twenty as the monorepo root, add an `ovh-crm/` workspace for standalone scripts/seed/python, extend the React front-end inside Twenty's source tree, and reuse Twenty's Postgres for pgvector embeddings. Scripts call Twenty's Metadata/Core API; Python pipeline uses the LLM provider configured in `.env.local`.

**Tech Stack:** Twenty (NestJS/Postgres/React), TypeScript, Python, pgvector, OVH AI Endpoints (prod) / OpenCode Go (dev), Express mock OVH API.

---

## Notes before starting

### LLM provider

Phase 1 (dev/tests) uses the user's personal **OpenCode Go** key with a lightweight model. Phase 2 (prod) switches to **OVH AI Endpoints**.

`.env.local` must expose generic variables so code never hard-codes the provider:

```bash
# --- LLM (generic) ---
LLM_API_BASE_URL=https://api.opencode.go/v1          # or OVH AI Endpoints URL
LLM_API_KEY=sk-...
LLM_CHAT_MODEL=DeepSync-V4-flash                     # TODO: confirm exact model name
LLM_EMBEDDING_MODEL=text-embedding-nomic-embed-text-v1.5

# --- Twenty ---
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/default
TWENTY_API_URL=http://localhost:3003
TWENTY_API_KEY=...                                   # create in Twenty Settings > API keys

# --- Mock OVH API ---
OVH_MOCK_URL=http://localhost:3099
```

The Python client uses `OpenAI(base_url=LLM_API_BASE_URL, api_key=LLM_API_KEY)` because both providers are OpenAI-compatible.

> **Question for user:** please confirm the exact `LLM_API_BASE_URL`, `LLM_CHAT_MODEL` name, and provide the key so we can fill `.env.local`.

---

## Project layout

```
CRM_OVH/                                 # git root + branch feat/crm-ovh-poc
├── docs/plans/2026-06-20-crm-ovh-hackathon-plan.md
├── ovh-crm/
│   ├── scripts/
│   │   ├── setup-schema.ts              # Task 3
│   │   ├── seed-dynamics.ts             # Task 4
│   │   ├── seed-catalog.ts              # Task 4
│   │   ├── seed-pipeline-snapshots.ts   # Task 4
│   │   ├── ovh-mock-server.ts           # Task 5
│   │   └── renewal-checker.ts           # Task 5
│   ├── python/
│   │   ├── contract_pipeline.py         # Task 7
│   │   ├── contract_rag.py              # Task 7
│   │   └── requirements.txt             # Task 7
│   ├── seed/
│   │   ├── dynamics-export.csv
│   │   ├── ovh-catalog.ts
│   │   └── pipeline-snapshots.ts
│   ├── sql/
│   │   └── init-pgvector.sql            # Task 2
│   └── .env.local.example
└── packages/twenty-front/src/modules/crm-ovh/   # inside Twenty after clone
    ├── PowerMap.tsx                     # Task 6
    ├── ProvisioningWidget.tsx           # Task 8
    └── DashboardCRO.tsx                 # Task 8
```

Twenty itself is cloned into the root of this project (not a nested folder), so our custom front-end code lives inside `packages/twenty-front/src/modules/crm-ovh/`.

---

## Task 1: Clone Twenty and run it with Docker

**Files:**
- Create: `packages/twenty-front/src/modules/crm-ovh/.gitkeep` (placeholder until Task 6)
- Modify: `.env` (created from Twenty's example)

**Step 1: Clone Twenty**

Run:
```bash
git clone https://github.com/twentyhq/twenty.git .
```
Expected: root now contains `packages/`, `packages/twenty-server/`, `docker-compose.yml`, etc.

**Step 2: Copy environment file**

Run:
```bash
cp .env.example .env
```

**Step 3: Start services**

Run:
```bash
docker compose -f docker-compose.yml up -d
```
Expected: `docker ps` shows `twenty-db-1`, `twenty-redis-1`, `twenty-server-1`, `twenty-worker-1`.

**Step 4: Verify Twenty is accessible**

Run:
```bash
curl -s http://localhost:3003/healthz | head
```
Expected: HTTP 200 or health response.
Open `http://localhost:3003` in browser and complete first-time setup.

**Step 5: Create an API key**

In Twenty UI: Settings → Developers → API keys → create key. Save it for `.env.local`.

**Step 6: Commit**

```bash
git add .
git commit -m "chore: clone Twenty and setup Docker environment"
```

---

## Task 2: Enable pgvector and create contract_embeddings table

**Files:**
- Create: `ovh-crm/sql/init-pgvector.sql`
- Modify: `ovh-crm/.env.local.example`

**Step 1: Activate extension**

Run:
```bash
docker exec -it twenty-postgres-1 psql -U postgres -d default -c "CREATE EXTENSION IF NOT EXISTS vector;"
```
Expected: `CREATE EXTENSION`.

**Step 2: Create table**

Create `ovh-crm/sql/init-pgvector.sql`:
```sql
CREATE TABLE IF NOT EXISTS contract_embeddings (
    contract_id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    embedding VECTOR(768)
);
```

Run:
```bash
docker exec -i twenty-postgres-1 psql -U postgres -d default < ovh-crm/sql/init-pgvector.sql
```
Expected: `CREATE TABLE`.

**Step 3: Verify**

Run:
```bash
docker exec -it twenty-postgres-1 psql -U postgres -d default -c "SELECT extname FROM pg_extension WHERE extname = 'vector';"
docker exec -it twenty-postgres-1 psql -U postgres -d default -c "\dt contract_embeddings"
```
Expected: `vector` row + table exists.

**Step 4: Commit**

```bash
git add ovh-crm/sql/init-pgvector.sql ovh-crm/.env.local.example
git commit -m "feat: enable pgvector and create contract_embeddings table"
```

---

## Task 3: Create custom objects and RGPD fields via Metadata API

**Files:**
- Create: `ovh-crm/scripts/setup-schema.ts`
- Modify: `ovh-crm/.env.local.example`

**Step 1: Write setup-schema.ts**

The script reads `TWENTY_API_URL` and `TWENTY_API_KEY` from `.env.local` and calls:
- `POST /rest/metadata/objects` for `contract`, `stakeholderLink`, `productLineItem`, `provisioningStatus`
- `POST /rest/metadata/fields` for the 6 RGPD fields (with `objectMetadataId` pointing to the Person object)

Use payloads exactly as defined in the build brief.

**Step 2: Run**

```bash
npx ts-node ovh-crm/scripts/setup-schema.ts
```
Expected: logs each created object/field.

**Step 3: Verify**

```bash
curl -s -H "Authorization: Bearer $TWENTY_API_KEY" http://localhost:3003/rest/metadata/objects | jq '.[] | .namePlural'
```
Expected: `contracts`, `stakeholderLinks`, `productLineItems`, `provisioningStatuses` plus native objects.

**Step 4: Commit**

```bash
git add ovh-crm/scripts/setup-schema.ts
git commit -m "feat: create custom CRM objects and RGPD fields"
```

---

## Task 4: Seed Dynamics accounts, OVH catalog, pipeline snapshots

**Files:**
- Create: `ovh-crm/seed/dynamics-export.csv`
- Create: `ovh-crm/seed/ovh-catalog.ts`
- Create: `ovh-crm/seed/pipeline-snapshots.ts`
- Create: `ovh-crm/scripts/seed-dynamics.ts`
- Create: `ovh-crm/scripts/seed-catalog.ts`
- Create: `ovh-crm/scripts/seed-pipeline-snapshots.ts`

**Step 1: Write CSV and seed scripts**

`dynamics-export.csv` contains at least:
- Crédit Agricole SA
- BNP Paribas CIB
- Société Générale
- BPCE
- AXA

Each row has `accountid`, `name`, `industry`, `opportunityid`, `estimatedvalue`, `source_id`.

`seed-dynamics.ts` reads the CSV and creates Company + Opportunity records via Core API, storing the Dynamics account GUID in a custom `sourceId` text field on Company and the Dynamics opportunity GUID in a custom `sourceId` text field on Opportunity. Both scripts are idempotent by `sourceId`.

`seed-catalog.ts` attaches one ProductLineItem per catalog entry to every seeded opportunity (identified by a non-null `sourceId`), so each demo account gets the same product basket.

`seed-pipeline-snapshots.ts` inserts rows into a new `pipeline_snapshots` table (create it first in `init-pgvector.sql` or via raw SQL) for the last 90 days.

**Step 2: Run seeds**

```bash
npx ts-node ovh-crm/scripts/seed-dynamics.ts
npx ts-node ovh-crm/scripts/seed-catalog.ts
npx ts-node ovh-crm/scripts/seed-pipeline-snapshots.ts
```

**Step 3: Verify**

Open Twenty UI: Companies list shows the banks; Opportunities list shows deals; ProductLineItems visible on an opportunity record.

**Step 4: Commit**

```bash
git add ovh-crm/seed ovh-crm/scripts/seed-*
git commit -m "feat: seed Dynamics accounts, OVH catalog and pipeline snapshots"
```

---

## Task 5: Mock OVH API and renewal checker

**Files:**
- Create: `ovh-crm/scripts/ovh-mock-server.ts`
- Create: `ovh-crm/scripts/renewal-checker.ts`

**Step 1: Mock server**

Implement the Express server described in the brief with endpoints:
- `POST /mock/order`
- `GET /me/order/:id/status`
- `GET /dedicated/server/:name/task/:taskId`
- `GET /dedicated/server/:name/install/status`

**Step 2: Renewal checker**

Node cron script that runs daily (for demo can be run manually). It:
1. Queries Twenty for contracts where `endDate` is within 90 days.
2. Checks whether a renewal task already exists on the linked opportunity.
3. Creates a Task if missing.

**Step 3: Run and verify**

```bash
npx ts-node ovh-crm/scripts/ovh-mock-server.ts &
curl -X POST http://localhost:3099/mock/order
```

```bash
npx ts-node ovh-crm/scripts/renewal-checker.ts --dry-run
```

**Step 4: Commit**

```bash
git add ovh-crm/scripts/ovh-mock-server.ts ovh-crm/scripts/renewal-checker.ts
git commit -m "feat: add OVH mock API and contract renewal checker"
```

---

## Task 6: Power Map component on Company record

**Files:**
- Create: `packages/twenty-front/src/modules/crm-ovh/PowerMap.tsx`
- Modify: `packages/twenty-front/src/pages/object-record/RecordShowPage.tsx` or appropriate Company show page

**Step 1: Install dependencies**

```bash
cd packages/twenty-front
yarn add reactflow dagre
```

**Step 2: Build component**

- Query `stakeholderLinks` via GraphQL for the current company.
- Build nodes/edges from `person`, `meddicRole`, `accessLevel`, `reportsTo`.
- Color nodes by `accessLevel` (green/yellow/red).
- Use dagre for automatic layout.
- Allow drag-and-drop to update meddicRole (optional for demo, nice-to-have).

**Step 3: Mount component**

Add a "Power Map" tab or card on the Company show page. Keep changes minimal and isolated in `crm-ovh/`.

**Step 4: Verify**

Open Crédit Agricole company record, click Power Map, see the graph.

**Step 5: Commit**

```bash
git add packages/twenty-front/src/modules/crm-ovh packages/twenty-front/src/pages/object-record/RecordShowPage.tsx packages/twenty-front/package.json yarn.lock
git commit -m "feat: add Power Map component on company record"
```

---

## Task 7: Python contract pipeline and RAG

**Files:**
- Create: `ovh-crm/python/requirements.txt`
- Create: `ovh-crm/python/contract_pipeline.py`
- Create: `ovh-crm/python/contract_rag.py`
- Create: `ovh-crm/python/test_contract.py`
- Create: `ovh-crm/seed/sample-contract.pdf` (or generate one)

**Step 1: Requirements**

```txt
openai
pdfplumber
psycopg2-binary
python-dotenv
pytest
```

**Step 2: contract_pipeline.py**

Implement extraction + structured LLM call + embeddings + pgvector insert exactly as in the brief. Read config from `.env.local`.

**Step 3: contract_rag.py**

Implement similarity search + LLM answer from context.

**Step 4: Tests**

Write a small pytest that:
- Loads a sample PDF
- Runs `extract_and_embed` and checks `contract_embeddings` has a row
- Runs `query_contract` and checks the answer contains expected keywords

**Step 5: Run**

```bash
cd ovh-crm/python
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python contract_pipeline.py ../seed/sample-contract.pdf contract-1
python contract_rag.py "Quelles sont les clauses de pénalité ?" contract-1
pytest
```

**Step 6: Commit**

```bash
git add ovh-crm/python ovh-crm/seed/sample-contract.pdf
git commit -m "feat: add contract extraction, embeddings and RAG pipeline"
```

---

## Task 8: Provisioning widget and CRO dashboard

**Files:**
- Create: `packages/twenty-front/src/modules/crm-ovh/ProvisioningWidget.tsx`
- Create: `packages/twenty-front/src/modules/crm-ovh/DashboardCRO.tsx`

**Step 1: ProvisioningWidget**

- Poll `OVH_MOCK_URL` every 10s for a linked `provisioningStatus` record.
- Display progress bar, current step, and install steps.
- Mount on Opportunity show page.

**Step 2: DashboardCRO**

- New route/page `/crm-ovh/dashboard`.
- Cards: coverage, win rate, weighted forecast.
- Waterfall chart from `pipeline_snapshots`.
- Use lightweight charting library (e.g. `recharts`) or simple SVG.

**Step 3: Verify**

- Create a mock order, link it to an opportunity, refresh page → progress bar moves.
- Open `/crm-ovh/dashboard` → waterfall visible.

**Step 4: Commit**

```bash
git add packages/twenty-front/src/modules/crm-ovh
git commit -m "feat: add provisioning widget and CRO dashboard"
```

---

## Task 9: UI polish and demo preparation

**Files:**
- Modify: `packages/twenty-front/src/modules/crm-ovh/` styles
- Create: `docs/demo-script.md`

**Step 1: Branding**

- Apply OVH navy `#000E9C` accents on custom components.
- Add OVH logo to dashboard header.

**Step 2: Demo script**

Write `docs/demo-script.md` with the 3-act scenario from the brief, including click targets and expected timings.

**Step 3: Rehearse**

Run through the 3 acts once end-to-end, fix any broken transitions.

**Step 4: Commit**

```bash
git add packages/twenty-front/src/modules/crm-ovh docs/demo-script.md
git commit -m "polish: OVH branding and demo script"
```

---

## Testing strategy

- Each task includes a manual verification step.
- Python pipeline has pytest tests.
- TypeScript scripts use console assertions or simple `if (!x) throw` checks.
- No full e2e test suite (out of scope for a 1-week POC).

---

## Open questions

1. Confirm exact OpenCode Go base URL and chat model name for `.env.local`.
2. Confirm Twenty docker compose service names after clone ( Twenty may rename them).
3. Confirm whether we commit `yarn.lock` changes from Twenty's repo.
