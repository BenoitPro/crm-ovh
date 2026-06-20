CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS contract_embeddings (
    contract_id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    embedding VECTOR(768) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contract_embeddings_embedding
ON contract_embeddings USING hnsw (embedding vector_cosine_ops);
