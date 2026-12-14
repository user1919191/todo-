import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { initDatabase,getDatabase,closeDatabase } from '../src/main/db/client';
import { queryStatistics } from '../src/main/services/statistics';
import { buildReportFacts } from '../src/main/reports/facts';
import { DEFAULT_REPORT_PROFILE } from '../types/reports';
async function main(){
 const directory=(globalThis as any).__AGENT_DATA__;await initDatabase(directory);const db=getDatabase();
 // Isolated, synthetic database. Populate directly to avoid timing journal/history
 // creation as part of this read/aggregation benchmark.
 db.run(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<10000)
 INSERT INTO tasks(id,list_id,title,status,priority,created_at,updated_at,planned_date,completed_at,estimated_minutes)
 SELECT 'bench-'||x,'inbox','基准任务 '||x,CASE WHEN x%5=0 THEN 'todo' ELSE 'done' END,x%4,
 '2026-11-01T08:00:00Z','2026-11-15T10:00:00Z','2026-11-15',CASE WHEN x%5=0 THEN NULL ELSE printf('2026-11-%02dT10:00:00Z',1+x%28) END,20 FROM n`);
 db.run("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES ('bench-session','bench-1','2026-11-01T08:00:00Z',1500,'finished')");
 db.run(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100000)
 INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at)
 SELECT 'interval-'||x,'bench-session',printf('2026-11-%02dT08:00:00Z',1+x%28),printf('2026-11-%02dT08:25:00Z',1+x%28),printf('2026-11-%02dT08:25:00Z',1+x%28) FROM n`);
 const query={mode:'month' as const,date:'2026-11-10',timeZone:'Asia/Shanghai'},now=new Date('2026-12-10T10:00:00Z');
 let start=performance.now();queryStatistics(query,now);const cold=performance.now()-start;
 const hot:number[]=[];for(let i=0;i<5;i++){start=performance.now();queryStatistics(query,now);hot.push(performance.now()-start);}
 start=performance.now();const facts=buildReportFacts({query,profile:structuredClone(DEFAULT_REPORT_PROFILE)},now);const report=performance.now()-start;
 const result={tasks:10000,focusIntervals:100000,coldMonthMs:cold,hotMonthMs:hot,hotP95Ms:[...hot].sort((a,b)=>a-b)[hot.length-1],reportFactsMs:report,factsCharacters:JSON.stringify(facts).length,
  monthlyTargetMs:300,metMonthlyTarget:Math.max(...hot)<300,note:'本机合成数据，5 次热查询的近似 P95；包含 JSON 解码与聚合，不代表所有设备。'};
 fs.writeFileSync(path.resolve('docs/llm-report-benchmark.json'),JSON.stringify(result,null,2));console.log(result);closeDatabase();
}
void main();
