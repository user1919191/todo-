export const FLOW_NAMES_MIGRATION='016_flow_names';
export const FLOW_NAMES_SQL='ALTER TABLE tasks ADD COLUMN flow_name TEXT;';
export function upgradeFlowNamesSnapshot(db:any) {
  if(db.exec(`SELECT 1 FROM migrations WHERE name='${FLOW_NAMES_MIGRATION}'`).length)return;
  db.run('BEGIN');
  try { db.exec(FLOW_NAMES_SQL);db.run('INSERT INTO migrations(name) VALUES (?)',[FLOW_NAMES_MIGRATION]);db.run('COMMIT'); }
  catch(error){db.run('ROLLBACK');throw error;}
}
