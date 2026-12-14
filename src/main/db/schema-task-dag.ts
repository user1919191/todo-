export const TASK_DAG_MIGRATION = '014_task_dag';
export const TASK_DAG_SQL = `
CREATE TABLE task_dependencies_new (
 task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 predecessor_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL,
 PRIMARY KEY(task_id,predecessor_id), CHECK(task_id <> predecessor_id)
);
INSERT INTO task_dependencies_new SELECT task_id,predecessor_id,created_at FROM task_dependencies;
DROP TABLE task_dependencies;
ALTER TABLE task_dependencies_new RENAME TO task_dependencies;
CREATE INDEX idx_dependencies_predecessor ON task_dependencies(predecessor_id);
`;
export function validateStoredDag(database: any) {
 const result = database.exec('SELECT task_id,predecessor_id FROM task_dependencies')[0];
 const incoming=new Map<string,number>(),outgoing=new Map<string,string[]>();
 for (const [task,parent] of result?.values ?? []) {
  const target=String(task),source=String(parent);
  incoming.set(target,(incoming.get(target)??0)+1);
  if(!incoming.has(source))incoming.set(source,0);
  const next=outgoing.get(source)??[];next.push(target);outgoing.set(source,next);
 }
 const queue=[...incoming.keys()].filter(id=>incoming.get(id)===0);
 for(let i=0;i<queue.length;i++)for(const id of outgoing.get(queue[i])??[]){incoming.set(id,incoming.get(id)!-1);if(incoming.get(id)===0)queue.push(id);}
 if(queue.length!==incoming.size)throw new Error('已有前置关系存在循环，迁移已回滚，请先处理异常关系');
 if(database.exec('PRAGMA foreign_key_check').length)throw new Error('已有依赖存在悬空引用，迁移已回滚');
}
export function upgradeTaskDag(database: any) {
 if (database.exec(`SELECT 1 FROM migrations WHERE name='${TASK_DAG_MIGRATION}'`).length) return;
 database.run('BEGIN');
 try {
  validateStoredDag(database);
  database.exec(TASK_DAG_SQL);
  if (database.exec('PRAGMA foreign_key_check').length) throw new Error('依赖迁移外键校验失败');
  database.run('INSERT INTO migrations(name) VALUES (?)', [TASK_DAG_MIGRATION]);
  database.run('COMMIT');
 } catch (error) { database.run('ROLLBACK'); throw error; }
}
