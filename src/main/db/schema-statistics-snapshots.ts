export const STATISTICS_SNAPSHOTS_MIGRATION = '012_statistics_snapshots';
export const STATISTICS_SNAPSHOTS_SQL = `CREATE TABLE statistics_snapshots (
  local_day TEXT NOT NULL, time_zone TEXT NOT NULL, facts_json TEXT NOT NULL,
  updated_at TEXT NOT NULL, PRIMARY KEY(local_day,time_zone)
);`;
export function upgradeStatisticsSnapshots(database: any) {
  if (database.exec(`SELECT 1 FROM migrations WHERE name='${STATISTICS_SNAPSHOTS_MIGRATION}'`).length) return;
  database.run('BEGIN');
  try {
    database.exec(STATISTICS_SNAPSHOTS_SQL);
    database.run('INSERT INTO migrations(name) VALUES (?)', [STATISTICS_SNAPSHOTS_MIGRATION]);
    database.run('COMMIT');
  } catch (error) { database.run('ROLLBACK'); throw error; }
}
