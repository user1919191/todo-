export const REMOVE_FEISHU_MIGRATION = '011_remove_feishu';
export const REMOVE_FEISHU_SQL = 'DROP TABLE IF EXISTS reminder_deliveries';

/** Old backups must be normalized before comparing their schema with the live DB. */
export function upgradeRemoveFeishuSnapshot(database: any) {
  database.run('BEGIN');
  try {
    database.run(REMOVE_FEISHU_SQL);
    database.run('INSERT OR IGNORE INTO migrations(name) VALUES (?)', [REMOVE_FEISHU_MIGRATION]);
    database.run('COMMIT');
  } catch (error) { database.run('ROLLBACK'); throw error; }
}
