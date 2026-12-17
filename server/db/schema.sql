CREATE TABLE IF NOT EXISTS users (
	id SERIAL PRIMARY KEY,
	email TEXT UNIQUE NOT NULL,
	password_hash TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workflows (
	id SERIAL PRIMARY KEY,
	user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	data JSONB NOT NULL DEFAULT '{}',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS block_definitions (
	type TEXT PRIMARY KEY,
	label TEXT NOT NULL,
	color TEXT NOT NULL DEFAULT '#6b7280',
	trigger BOOLEAN NOT NULL DEFAULT false,
	inputs INTEGER NOT NULL DEFAULT 1,
	outputs JSONB NOT NULL DEFAULT '["main"]',
	params JSONB NOT NULL DEFAULT '{}',
	fields JSONB NOT NULL DEFAULT '[]',
	builtin BOOLEAN NOT NULL DEFAULT false,
	code TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE block_definitions ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE block_definitions ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'code';
ALTER TABLE block_definitions ADD COLUMN IF NOT EXISTS returns TEXT NOT NULL DEFAULT 'data';
ALTER TABLE block_definitions ADD COLUMN IF NOT EXISTS original_code TEXT;
ALTER TABLE block_definitions ADD COLUMN IF NOT EXISTS original_fields JSONB;
UPDATE block_definitions SET original_code = code, original_fields = fields
	WHERE builtin = false AND original_code IS NULL;
-- Custom blocks from before owners existed go to the first user.
UPDATE block_definitions SET owner_id = (SELECT min(id) FROM users)
	WHERE builtin = false AND owner_id IS NULL;

CREATE TABLE IF NOT EXISTS credentials (
	id SERIAL PRIMARY KEY,
	owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	type TEXT NOT NULL,
	data TEXT NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS executions (
	id SERIAL PRIMARY KEY,
	workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
	owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	status TEXT NOT NULL,
	results JSONB NOT NULL DEFAULT '{}',
	order_ids JSONB NOT NULL DEFAULT '[]',
	error TEXT,
	started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	finished_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS executions_workflow_idx ON executions (workflow_id, id DESC);

ALTER TABLE workflows ADD COLUMN IF NOT EXISTS pin_data JSONB NOT NULL DEFAULT '{}';

ALTER TABLE workflows ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE executions ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS executions_mode_idx ON executions (workflow_id, mode, id DESC);
ALTER TABLE executions ADD COLUMN IF NOT EXISTS workflow_snapshot JSONB;
ALTER TABLE executions ADD COLUMN IF NOT EXISTS variables JSONB;
