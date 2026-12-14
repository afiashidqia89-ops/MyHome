-- OpenCode Backend Schema (Neon PostgreSQL)
-- Initialize with: psql $DATABASE_URL < schema.sql

CREATE TABLE IF NOT EXISTS opencode_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) UNIQUE NOT NULL,
  key VARCHAR(255) UNIQUE NOT NULL,
  status VARCHAR(50) DEFAULT 'OFFLINE',
  last_seen TIMESTAMP DEFAULT NOW(),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS opencode_chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(50) NOT NULL, -- 'user' | 'assistant' | 'system'
  content TEXT NOT NULL,
  agent_id UUID REFERENCES opencode_agents(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_opencode_chats_created_at ON opencode_chats(created_at);
CREATE INDEX idx_opencode_chats_agent_id ON opencode_chats(agent_id);
CREATE INDEX idx_opencode_agents_key ON opencode_agents(key);
