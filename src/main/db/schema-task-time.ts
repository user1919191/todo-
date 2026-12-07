export const TASK_TIME_MIGRATION='010_independent_task_time';
export const TASK_TIME_SQL=`
ALTER TABLE tasks ADD COLUMN work_started_at TEXT;
ALTER TABLE tasks ADD COLUMN work_ended_at TEXT;
`;

// Old pomodoro estimates contain focus minutes, not task estimates. Recover the
// last independently entered estimate where history exists, without counting focus twice.
export function recoverIndependentEstimates(database:any){
  const rows=(sql:string)=>{
    const statement=database.prepare(sql),result:any[]=[];
    try{while(statement.step())result.push(statement.getAsObject());}finally{statement.free();}
    return result;
  };
  const estimates=new Map<string,number|null>();
  for(const event of rows('SELECT task_id,snapshot_json FROM task_events ORDER BY seq')){
    const snapshot=JSON.parse(event.snapshot_json);
    if((snapshot.timeSource??'estimate')==='estimate')estimates.set(event.task_id,snapshot.estimatedMinutes??null);
  }
  for(const task of rows("SELECT id FROM tasks WHERE time_source='pomodoro'"))
    database.run("UPDATE tasks SET estimated_minutes=?,time_source='estimate' WHERE id=?",[estimates.get(task.id)??null,task.id]);
}
export function upgradeTaskTimeSnapshot(database:any){
  if(database.exec(`SELECT 1 FROM migrations WHERE name='${TASK_TIME_MIGRATION}'`).length)return;
  database.run('BEGIN');
  try{
    database.exec(TASK_TIME_SQL);recoverIndependentEstimates(database);
    database.run('INSERT INTO migrations(name) VALUES (?)',[TASK_TIME_MIGRATION]);database.run('COMMIT');
  }catch(error){database.run('ROLLBACK');throw error;}
}
