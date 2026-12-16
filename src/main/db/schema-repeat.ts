export const REPEAT_MIGRATION = '015_daily_repeat';
export const REPEAT_SQL = `ALTER TABLE tasks ADD COLUMN occurrence_date TEXT;
CREATE UNIQUE INDEX idx_task_occurrence ON tasks(repeat_rule_id, occurrence_date) WHERE repeat_rule_id IS NOT NULL AND occurrence_date IS NOT NULL;`;
export function upgradeRepeatSnapshot(db: any) {
  if (db.exec("SELECT 1 FROM migrations WHERE name='" + REPEAT_MIGRATION + "'").length) return;
  db.run(REPEAT_SQL);
  db.run('INSERT INTO migrations(name) VALUES (?)', [REPEAT_MIGRATION]);
}
