export const AGENT_MIGRATION = '007_local_agent';
// Preserve the historical schema for upgrades and old journal replay. Migration
// 011 removes the retired delivery table after replay and during backup import.
export const AGENT_SQL = `
CREATE TABLE agent_runs (request_id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, state TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT);
CREATE TABLE agent_operations (operation_id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE agent_pending_actions (token TEXT PRIMARY KEY, session_id TEXT NOT NULL, payload_json TEXT NOT NULL, snapshot_json TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE reminder_deliveries (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, occurrence TEXT NOT NULL, destination_version TEXT NOT NULL, kind TEXT NOT NULL, task_id TEXT, title TEXT NOT NULL, due_at INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL, last_error TEXT, UNIQUE(source_id,occurrence,destination_version));
CREATE INDEX idx_deliveries_due ON reminder_deliveries(state,next_attempt_at);
`;
export function upgradeAgentSnapshot(database: any) {
  if (database.exec(`SELECT 1 FROM migrations WHERE name='${AGENT_MIGRATION}'`).length) return;
  database.run('BEGIN');
  try { database.exec(AGENT_SQL); database.run('INSERT INTO migrations(name) VALUES (?)', [AGENT_MIGRATION]); database.run('COMMIT'); }
  catch (error) { database.run('ROLLBACK'); throw error; }
}
