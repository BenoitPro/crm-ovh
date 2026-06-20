# CRM OVH Hackathon — POC KAM FSI

POC CRM grands comptes FSI construit sur [Twenty](https://github.com/twentyhq/twenty).

## Démarrage rapide

```bash
# Lancer Twenty (Postgres + Redis + Server/Worker)
docker compose -f docker-compose.yml up -d

# Vérifier la santé
curl http://localhost:3003/healthz

# Ouvrir l'UI
open http://localhost:3003
```

## Ports

- `3003` — UI Twenty + API Twenty (bundle dans le même conteneur)
- `3099` — Mock OVH API (à démarrer séparément)

## Configuration

Copier et compléter :

```bash
cp ovh-crm/.env.local.example ovh-crm/.env.local
```

Variables requises :
- `TWENTY_API_KEY` — créée dans Settings → Developers → API keys
- `DATABASE_URL` — même Postgres que Twenty
- `LLM_API_KEY` — clé OpenCode Go (phase 1) ou OVH AI Endpoints (phase 2)

## Structure

- `packages/twenty-front/src/modules/crm-ovh/` — composants React custom
- `ovh-crm/scripts/` — scripts TypeScript (schema, seed, mock, renewal)
- `ovh-crm/python/` — pipeline IA (extraction PDF, embeddings, RAG)
- `ovh-crm/seed/` — données de seed (Dynamics, catalogue OVH, snapshots)
- `ovh-crm/sql/` — SQL d'initialisation (pgvector)

## Branche de travail

`feat/crm-ovh-poc`
