/** Additive migration, shared by live startup and isolated backup upgrades. */
export const V6_MIGRATION = '006_planning_history_export';
export const V6_SQL = `
ALTER TABLE tasks ADD COLUMN estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 525600);
ALTER TABLE tasks ADD COLUMN workflow_stage TEXT NOT NULL DEFAULT 'todo' CHECK (workflow_stage IN ('todo','doing','review'));
ALTER TABLE tasks ADD COLUMN board_order INTEGER NOT NULL DEFAULT 0;
UPDATE tasks SET board_order = sort_order;
CREATE TABLE task_dependencies (task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, predecessor_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, created_at TEXT NOT NULL, CHECK(task_id <> predecessor_id));
CREATE INDEX idx_dependencies_predecessor ON task_dependencies(predecessor_id);
CREATE TABLE task_events (seq INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, occurred_at TEXT NOT NULL, kind TEXT NOT NULL, snapshot_json TEXT NOT NULL, completion_snapshot_json TEXT);
CREATE INDEX idx_task_events_task_time ON task_events(task_id, occurred_at, seq);
CREATE INDEX idx_task_events_time ON task_events(occurred_at, seq);
CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE daily_review_receipts (local_day TEXT PRIMARY KEY, reviewed_day TEXT NOT NULL, time_zone TEXT NOT NULL, claim_token TEXT, claim_expires_at TEXT, auto_shown_at TEXT, read_at TEXT);
CREATE TABLE focus_sessions (id TEXT PRIMARY KEY, task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL, started_at TEXT NOT NULL, ended_at TEXT, target_seconds INTEGER NOT NULL, status TEXT NOT NULL);
CREATE TABLE focus_intervals (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES focus_sessions(id) ON DELETE CASCADE, started_at TEXT NOT NULL, ended_at TEXT, checkpoint_at TEXT NOT NULL);
CREATE INDEX idx_focus_intervals_time ON focus_intervals(started_at, ended_at);
ALTER TABLE reminders ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE reminders ADD COLUMN lease_until TEXT;
ALTER TABLE reminders ADD COLUMN displayed_at TEXT;
ALTER TABLE reminders ADD COLUMN acknowledged_at TEXT;
ALTER TABLE reminders ADD COLUMN dismissed_at TEXT;
ALTER TABLE reminders ADD COLUMN dismiss_reason TEXT;
ALTER TABLE reminders ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reminders ADD COLUMN last_error TEXT;
UPDATE reminders SET delivery_status = 'delivered' WHERE is_sent = 1;
`;
export function upgradeV6Snapshot(database: any) {
 if (database.exec("SELECT 1 FROM migrations WHERE name = '" + V6_MIGRATION + "'").length) return;
 database.run('BEGIN');
 try { database.exec(V6_SQL); database.run('INSERT INTO migrations(name) VALUES (?)', [V6_MIGRATION]); database.run('COMMIT'); }
 catch (error) { database.run('ROLLBACK'); throw error; }
}
