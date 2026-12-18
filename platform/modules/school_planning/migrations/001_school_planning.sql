CREATE TABLE IF NOT EXISTS school_planning_workspaces (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    state_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS school_planning_receipts (
    workspace_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    command_id TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    response_json TEXT NOT NULL,
    PRIMARY KEY (workspace_id,user_id,command_id)
);
CREATE TABLE IF NOT EXISTS school_planning_audit (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
