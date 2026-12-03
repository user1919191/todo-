export const TODAY_MIGRATION='009_task_focus_source';
export const TODAY_SQL=`
ALTER TABLE tasks ADD COLUMN time_source TEXT NOT NULL DEFAULT 'estimate' CHECK(time_source IN ('estimate','pomodoro'));
ALTER TABLE tasks ADD COLUMN focus_seconds REAL NOT NULL DEFAULT 0 CHECK(focus_seconds>=0);
`;
export function upgradeTodaySnapshot(database:any){
  if(database.exec(`SELECT 1 FROM migrations WHERE name='${TODAY_MIGRATION}'`).length)return;
  database.run('BEGIN');try{database.exec(TODAY_SQL);database.run('INSERT INTO migrations(name) VALUES (?)',[TODAY_MIGRATION]);database.run('COMMIT');}catch(error){database.run('ROLLBACK');throw error;}
}
