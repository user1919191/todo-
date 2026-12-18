import './recurrence-filters.test';
import { buildTaskExport } from '../src/main/data-export/service';
import { buildFlowGraph } from '../src/shared/task-graph';
import { layoutFlowDag } from '../src/renderer/features/task-flow/flowLayout';
import { upgradeTaskDag } from '../src/main/db/schema-task-dag';
import { projectGroupRepo } from '../src/main/db/repositories/project-groups.repo';
import { buildGroupDistribution } from '../src/renderer/features/statistics/statisticsDerive';
import { moveOnBoard, taskFlow } from '../src/main/db/repositories/task-board';
import { dependencyRisk } from '../src/main/db/repositories/task-planning';
import { queryStatistics, refreshStatisticsSnapshots } from '../src/main/services/statistics';
import { snapshotTask } from '../src/main/db/history';
import { dayStart, periodDays } from '../src/main/services/local-time';
import { createDraftMap } from '../src/renderer/features/tasks/draft-storage';
import { normalizeTimestamp } from '../types/validation';
import { validateIpcArgs } from '../src/main/ipc/validated-ipc';
import { IPC_CHANNELS } from '../types/ipc';
import { scanUnusedAttachments, cleanupUnusedAttachments } from '../src/main/maintenance/attachments';
import { usePomodoroStore } from '../src/renderer/features/pomodoro/pomodoroStore';
import { MinuteWheel } from '../src/main/scheduler/minute-wheel';
import { recoverFocus, stopFocus,focusCommand } from '../src/main/services/focus';
import { flushDatabase, getSaveStatus, exportDatabaseSnapshot, replaceDatabaseSnapshot, lockDatabaseWrites } from '../src/main/db/client';
import { gzipSync, gunzipSync } from 'node:zlib';
import { exportBackup, inspectBackup, restoreBackup } from '../src/main/backup/service';
import { recordUndo, undoTaskChange, clearUndo } from '../src/main/db/repositories/task-undo';
import { groupBoardTasks } from '../src/renderer/features/kanban/kanban-model';
import { getTimelineEntry } from '../src/renderer/features/timeline/TimelineView';
import { ReviewTasks } from '../src/renderer/features/daily-review/DailyReview';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { groupPlannedTasks } from '../src/renderer/features/tasks/plan-groups';
import { getMatrixQuadrantUpdates } from '../src/renderer/features/matrix/matrix-utils';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { initDatabase, closeDatabase, dbGet, dbRunMany, dbRun } from '../src/main/db/client';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { subtaskRepo } from '../src/main/db/repositories/subtasks.repo';
import { reminderRepo } from '../src/main/db/repositories/reminders.repo';
import { tagRepo } from '../src/main/db/repositories/tags.repo';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { localDay, selectScope, isTodayTask, needsReschedule, isTodayBoardTask } from '../src/renderer/features/tasks/task-selectors';
import { buildCalendarIndex } from '../src/renderer/features/calendar/calendar-index';
import { useTaskStore } from '../src/renderer/features/tasks/store';
import { useListStore } from '../src/renderer/features/navigation/listStore';
import { upgradeTaskTimeSnapshot } from '../src/main/db/schema-task-time';
import type { Task } from '../types/models';
const dataPath = (globalThis as any).__TEST_DATA_PATH__;
const today = '2026-09-09';

test('补录按计划日期归属：完成、取消、进行中不因创建或完成在今天而进入今日看板',async()=>{
 await initDatabase(dataPath);
 const project=listRepo.create({name:'计划日期归属专项'}),today='2026-12-15',yesterday='2026-12-14';
 const items=['todo','doing','done','canceled'].map(state=>{
  const task=taskRepo.create({listId:project.id,title:'补录昨日-'+state,plannedDate:yesterday,estimatedMinutes:30,dueDate:today+'T15:00:00Z'});
  return state==='doing'?taskRepo.update(task.id,{workflowStage:'doing'}):state==='done'?taskRepo.update(task.id,{status:'done',restoreCompletedAt:today+'T10:00:00Z'}):state==='canceled'?taskRepo.update(task.id,{status:'canceled'}):task;
 });
 const current=taskRepo.create({listId:project.id,title:'今日计划',plannedDate:today,estimatedMinutes:10});
 const undated=taskRepo.create({listId:project.id,title:'未安排但今日截止',dueDate:today+'T10:00:00Z'});
 assert.deepEqual(selectScope([...items,current,undated],'kanban',null,today).map(t=>t.id),[current.id]);
 assert.ok(items.every(t=>isTodayBoardTask(t,yesterday)));
 const query={basis:'plan' as const,mode:'day' as const,date:yesterday,timeZone:'UTC',listId:project.id},now=new Date(today+'T12:00:00Z');
 const previous=queryStatistics(query,now),currentStats=queryStatistics({...query,date:today},now);
 assert.equal(previous.created,4);assert.equal(previous.completed,1);assert.equal(previous.daily.unfinished.length,2);assert.equal(previous.plan?.canceledInPlan,1);assert.equal(previous.rate,1/3);
 assert.equal(previous.board.completed[0].id,items[2].id);assert.equal(previous.board.unfinished.length,2);assert.equal(previous.board.estimatedSeconds,90*60);assert.equal(previous.daily.estimatedSeconds,90*60);
 assert.equal(currentStats.created,1);assert.equal(currentStats.completed,0);assert.equal(currentStats.board.completed.length,0);assert.equal(currentStats.board.estimatedSeconds,10*60);
 assert.equal(previous.daily.activities.some(a=>a.taskId===items[2].id),false,'Do not invent historical activity times');
 taskRepo.update(items[2].id,{plannedDate:today});
 assert.equal(queryStatistics(query,now).completed,0);assert.equal(queryStatistics({...query,date:today},now).completed,1);
 const old=taskRepo.create({listId:project.id,title:'补录很久以前',plannedDate:'2026-11-01'});taskRepo.update(old.id,{status:'done'});
 assert.equal(queryStatistics({...query,date:'2026-11-01'},now).completed,1,'Historical backfill must bypass frozen creation-time snapshots');
});

test('DAG 迁移保留旧边、支持多前置与外键、可重复执行，异常循环回滚',async()=>{
 const SQL=await initSqlJs();
 function legacy(){const database=new SQL.Database();database.exec("PRAGMA foreign_keys=ON;CREATE TABLE migrations(name TEXT PRIMARY KEY);CREATE TABLE tasks(id TEXT PRIMARY KEY);INSERT INTO tasks VALUES ('a'),('b'),('c');CREATE TABLE task_dependencies(task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,predecessor_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,created_at TEXT NOT NULL);INSERT INTO task_dependencies VALUES ('b','a','old');");return database;}
 const database=legacy();
 try{upgradeTaskDag(database);upgradeTaskDag(database);database.run("INSERT INTO task_dependencies VALUES ('b','c','new')");assert.equal(database.exec('SELECT COUNT(*) FROM task_dependencies')[0].values[0][0],2);database.run("DELETE FROM tasks WHERE id='c'");assert.deepEqual(database.exec('SELECT task_id,predecessor_id,created_at FROM task_dependencies')[0].values,[['b','a','old']]);assert.equal(database.exec('PRAGMA foreign_key_check').length,0);}finally{database.close();}
 const invalid=legacy();try{invalid.run("INSERT INTO task_dependencies VALUES ('a','b','cycle')");assert.throws(()=>upgradeTaskDag(invalid),/循环/);assert.equal(invalid.exec('SELECT COUNT(*) FROM task_dependencies')[0].values[0][0],2);assert.equal(invalid.exec('SELECT * FROM migrations').length,0);}finally{invalid.close();}
});

test('多前置 DAG：汇合去重、全前置风险、循环拒绝、关系版本与创建子任务原子性',async()=>{
 await initDatabase(dataPath);
 const project=listRepo.create({name:'DAG 专项'});
 const a=taskRepo.create({listId:project.id,title:'A'}), b=taskRepo.create({listId:project.id,title:'B'});
 const c=taskRepo.create({listId:project.id,title:'C',predecessorIds:[a.id,b.id],subtasks:[{title:'内部步骤',isDone:true,sortOrder:0}]});
 const d=taskRepo.create({listId:project.id,title:'D',predecessorIds:[a.id,c.id]});
 assert.deepEqual(new Set(c.predecessorIds),new Set([a.id,b.id]));assert.equal(c.subtasks?.[0].isDone,true);
 assert.equal(dependencyRisk([c.id],{status:'done'}).warnings.length,2);
 assert.throws(()=>taskRepo.update(a.id,{predecessorIds:[d.id]}),/循环/);
 assert.throws(()=>taskRepo.update(c.id,{predecessorIds:[a.id,a.id]}),/重复/);
 assert.throws(()=>taskRepo.update(c.id,{predecessorIds:[c.id]}),/循环/);
 assert.throws(()=>taskRepo.update(c.id,{predecessorIds:[],expectedDependencyRevision:'stale'}),/刷新/);
 const previous=taskRepo.findById(c.id)!;
 const next=taskRepo.update(c.id,{predecessorIds:[b.id],expectedDependencyRevision:previous.dependencyRevision});
 const undo=recordUndo([previous],[next])!;undoTaskChange(undo.token);
 assert.deepEqual(new Set(taskRepo.findById(c.id)!.predecessorIds),new Set([a.id,b.id]));
 const count=dbGet('SELECT COUNT(*) AS n FROM tasks').n;
 assert.throws(()=>taskRepo.create({listId:project.id,title:'必须回滚',predecessorIds:[a.id,'missing'],subtasks:[{title:'不应存在',isDone:false,sortOrder:0}]}));
 assert.equal(dbGet('SELECT COUNT(*) AS n FROM tasks').n,count);
 const graph=buildFlowGraph(taskFlow({rootId:c.id}).tasks);
 assert.equal(graph.chains.length,1);assert.equal(graph.chains[0].stepCount,4);assert.equal(graph.chains[0].mergeCount,2);
 const layout=await layoutFlowDag(graph.chains[0],new Map([[c.id,250]]),248);
 assert.equal(layout.positions.length,4);assert.equal(layout.edges.length,4);
 for(const source of layout.positions)for(const target of layout.positions)if(source!==target)assert.ok(source.x+source.width<=target.x||target.x+target.width<=source.x||source.y+source.height<=target.y||target.y+target.height<=source.y);
 const exported=JSON.parse((await buildTaskExport({ids:[d.id],includeAttachments:false},'test','UTC')).json);
 assert.equal(exported.version,2);assert.equal(exported.tasks.length,4);
 const risk=dependencyRisk([c.id],{status:'done'});
 taskRepo.update(a.id,{status:'done'});taskRepo.update(b.id,{status:'done'});
 assert.equal(dependencyRisk([c.id],{status:'done'}).warnings.length,0);
 assert.notEqual(risk.token,dependencyRisk([c.id],{status:'done'}).token);
 taskRepo.update(c.id,{status:'done'});taskRepo.update(d.id,{status:'done'});
 const external=listRepo.create({name:'归档前置项目'}),parent=taskRepo.create({listId:external.id,title:'已完成但将归档的前置'});
 taskRepo.update(parent.id,{status:'done'});
 const successor=taskRepo.create({listId:project.id,title:'归档前置后续',predecessorIds:[parent.id]});
 listRepo.update(external.id,{isArchived:true});
 assert.equal(dependencyRisk([successor.id],{status:'done'}).warnings.length,1);
 const unavailableGraph=buildFlowGraph(taskFlow({rootId:successor.id}).tasks);
 assert.ok(unavailableGraph.chains[0].nodes?.find(n=>n.task.id===successor.id)?.blocked);
 assert.ok(unavailableGraph.chains[0].nodes?.find(n=>n.task.id===parent.id)?.task.listArchived);
 assert.throws(()=>taskRepo.create({listId:project.id,title:'不能新关联归档前置',predecessorIds:[parent.id]}),/归档/);
});

test('计划统计统一集合：17=14完成+2取消+1未完成，未来计划、真实完成与组筛选可对账',()=>{
 const project=listRepo.create({name:'计划对账专项'}),now=new Date('2026-12-10T12:00:00Z');
 const tasks=Array.from({length:17},(_,i)=>taskRepo.create({listId:project.id,title:'计划'+i,plannedDate:i===16?'2026-12-12':'2026-12-08'}));
 for(const task of tasks.slice(0,14))taskRepo.update(task.id,{status:'done',restoreCompletedAt:'2026-12-09T15:00:00Z',dueDate:'2026-12-30T00:00:00Z'});
 for(const task of tasks.slice(14,16))taskRepo.update(task.id,{status:'canceled'});
 const query={mode:'week' as const,date:'2026-12-10',timeZone:'UTC',listId:project.id,basis:'plan' as const};
 const result=queryStatistics(query,now);
 assert.equal(result.plan?.plannedTotal,17);assert.equal(result.plan?.completedInPlan,14);assert.equal(result.plan?.canceledInPlan,2);assert.equal(result.plan?.unfinishedInPlan,1);assert.equal(result.plan?.planCompletionRate,14/15);
 assert.equal(result.trends.reduce((sum,p)=>sum+(p.created??0),0),17);assert.equal(result.trends.reduce((sum,p)=>sum+(p.completed??0),0),14);
 assert.equal(result.trends.find(p=>p.key==='2026-12-12')?.created,1);
 const categoryIds=Object.values(result.plan!.categories).flat().map(t=>t.id);assert.equal(new Set(categoryIds).size,17);
 const actual=queryStatistics({...query,basis:'actual'},now);
 assert.equal(actual.completed,14);assert.equal(actual.trends.find(p=>p.key==='2026-12-09')?.completed,14);assert.equal(actual.trends.find(p=>p.key==='2026-12-12')?.completed,null);
 taskRepo.update(tasks[16].id,{plannedDate:'2026-12-20'});
 assert.equal(queryStatistics(query,now).plan?.plannedTotal,16);
 const unplanned=taskRepo.create({listId:project.id,title:'未安排'});
 assert.ok(queryStatistics(query,now).plan?.unplanned.some(t=>t.id===unplanned.id));
 for(const task of tasks.slice(14,16))taskRepo.update(task.id,{status:'todo'});
 taskRepo.update(tasks[16].id,{plannedDate:'2026-12-08',workflowStage:'doing',dueDate:'2026-12-01T12:00:00Z'});
 const second=queryStatistics(query,now);assert.equal(second.rate,14/17);assert.equal(second.plan?.categories.overdue.length,1);assert.equal(second.plan?.categories.doing.length,0);
});

test('计划统计按项目组 ID 筛选，同名项目组不合并，不把子任务重复计数',()=>{
 const groups=[projectGroupRepo.create({name:'同名组'}),projectGroupRepo.create({name:'同名组'})];
 const projects=groups.map(group=>listRepo.create({name:'同名项目',groupId:group.id}));
 for(const project of projects){const task=taskRepo.create({listId:project.id,title:'组内任务',plannedDate:'2026-12-08',subtasks:[{title:'不作为任务计数',isDone:false,sortOrder:0}]});taskRepo.update(task.id,{status:'done',restoreCompletedAt:'2026-12-09T00:00:00Z'});}
 const query={basis:'plan' as const,mode:'week' as const,date:'2026-12-10',timeZone:'UTC'},now=new Date('2026-12-10T12:00:00Z');
 for(const group of groups){const result=queryStatistics({...query,groupId:group.id},now);assert.equal(result.created,1);assert.equal(result.completed,1);assert.equal(result.trends.reduce((sum,p)=>sum+(p.created??0),0),1);}
 const distribution=buildGroupDistribution(queryStatistics(query,now));
 assert.ok(groups.every(group=>distribution.some(bucket=>bucket.key===group.id&&bucket.count===1)));
});

test('今日专注统计：任务预估与番茄独立累加，不清空或覆盖预估，支持列表和批量及看板',async context=>{
  // The full 90-minute fixture belongs to one day, including during overnight runs.
  const clock = new Date(); clock.setHours(12, 0, 0, 0);
  context.mock.timers.enable({ apis: ['Date'], now: clock });
  await initDatabase(dataPath);
  const now=new Date(),day=localDay(now),project=listRepo.create({name:'专注口径专项'});
  dbRun("UPDATE app_metadata SET value=? WHERE key IN ('historyAvailableFrom','focusAvailableFrom')",[new Date(now.getTime()-86400000).toISOString()]);
  const estimated=taskRepo.create({title:'预估工作',listId:project.id,plannedDate:day,estimatedMinutes:45});
  const focused=taskRepo.create({title:'番茄工作',listId:project.id,plannedDate:day,estimatedMinutes:120});
  const id='focus-accounting-test',start=new Date(now.getTime()-90*60000).toISOString(),pause=new Date(now.getTime()-60*60000).toISOString(),resume=new Date(now.getTime()-30*60000).toISOString();
  focusCommand({action:'start',sessionId:id,taskId:focused.id,targetSeconds:7200},start);
  assert.equal(taskRepo.findById(focused.id)!.estimatedMinutes,120);
  focusCommand({action:'pause',sessionId:id},pause);focusCommand({action:'resume',sessionId:id},resume);
  taskRepo.update(focused.id,{status:'done',restoreCompletedAt:now.toISOString()});
  const done=taskRepo.findById(focused.id)!;assert.equal(done.estimatedMinutes,120);assert.equal(done.focusSeconds,3600);
  assert.equal(dbGet('SELECT status FROM focus_sessions WHERE id=?',[id]).status,'finished');
  focusCommand({action:'resume',sessionId:id});assert.equal(dbGet('SELECT status FROM focus_sessions WHERE id=?',[id]).status,'finished');
  const stats=queryStatistics({mode:'day',date:day,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,listId:project.id},new Date(now.getTime()+1000));
  assert.equal(stats.board.estimatedSeconds,165*60);assert.equal(stats.board.pomodoroSeconds,3600);assert.equal(stats.board.totalSeconds,225*60);
  assert.equal(stats.board.completed.find(t=>t.id===focused.id)?.totalSeconds,180*60);
  assert.ok(stats.board.completed.some(t=>t.id===focused.id));assert.ok(stats.board.unfinished.some(t=>t.id===estimated.id));
  assert.ok(stats.daily.activities.some(a=>a.taskId===focused.id&&a.kind==='task'&&a.estimated));
  const batch=taskRepo.create({title:'批量完成番茄',listId:project.id,plannedDate:day,estimatedMinutes:100});
  focusCommand({action:'start',sessionId:'batch-focus',taskId:batch.id,targetSeconds:1500},start);focusCommand({action:'finish',sessionId:'batch-focus'},pause);
  taskRepo.bulkUpdate([batch.id],{status:'done'});assert.equal(taskRepo.findById(batch.id)!.estimatedMinutes,100);assert.equal(taskRepo.findById(batch.id)!.focusSeconds,1800);
  const board=taskRepo.create({title:'看板完成番茄',listId:project.id,plannedDate:day,estimatedMinutes:100});
  focusCommand({action:'start',sessionId:'board-focus',taskId:board.id,targetSeconds:1500},start);focusCommand({action:'finish',sessionId:'board-focus'},pause);
  moveOnBoard(board.id,'done',null);assert.equal(taskRepo.findById(board.id)!.estimatedMinutes,100);assert.equal(taskRepo.findById(board.id)!.focusSeconds,1800);
});

test('自定义起止优先、单端回退、番茄叠加及跨午夜裁剪，历史保留起止值',async context=>{
  const clock = new Date(); clock.setHours(12, 0, 0, 0);
  context.mock.timers.enable({ apis: ['Date'], now: clock });
  const now=new Date(),day=localDay(now),project=listRepo.create({name:'自定义起止时间'});
  const start=new Date(now.getTime()-90*60000).toISOString(),end=new Date(now.getTime()-30*60000).toISOString();
  const item=taskRepo.create({title:'自定义区间',listId:project.id,plannedDate:day,estimatedMinutes:120,workStartedAt:start,workEndedAt:end});
  validateIpcArgs('tasks:update',[item.id,{workStartedAt:start,workEndedAt:end}]);
  assert.throws(()=>taskRepo.update(item.id,{workEndedAt:start}));
  assert.throws(()=>taskRepo.create({title:'反向区间',listId:project.id,workStartedAt:end,workEndedAt:start}));
  assert.throws(()=>taskRepo.update(item.id,{workStartedAt:'not-a-date'}));
  focusCommand({action:'start',sessionId:'explicit-focus',taskId:item.id,targetSeconds:3600},start);
  // Estimates remain editable during a focus session and do not reset focus time.
  taskRepo.update(item.id,{estimatedMinutes:75});
  focusCommand({action:'finish',sessionId:'explicit-focus'},new Date(Date.parse(start)+20*60000).toISOString());
  taskRepo.update(item.id,{status:'done',restoreCompletedAt:now.toISOString()});
  const query={mode:'day' as const,date:day,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,listId:project.id};
  const result=queryStatistics(query,new Date(now.getTime()+1000)),metric=result.board.completed[0];
  assert.equal(metric.taskSeconds,3600);assert.equal(metric.focusSeconds,1200);assert.equal(metric.totalSeconds,4800);
  const activity=result.daily.activities.find(a=>a.kind==='task')!;
  assert.equal(activity.start,new Date(Math.max(dayStart(day,query.timeZone),Date.parse(start))).toISOString());
  assert.equal(activity.end,end);assert.equal(activity.estimated,false);
  const history=JSON.parse(dbGet('SELECT snapshot_json FROM task_events WHERE task_id=? ORDER BY seq DESC LIMIT 1',[item.id]).snapshot_json);
  assert.equal(history.workStartedAt,start);assert.equal(history.workEndedAt,end);
  taskRepo.update(item.id,{workEndedAt:null});
  const fallback=queryStatistics(query,new Date(now.getTime()+1000));
  assert.equal(fallback.board.completed[0].taskSeconds,75*60);assert.equal(fallback.board.completed[0].totalSeconds,95*60);
  assert.equal(fallback.daily.activities.find(a=>a.kind==='task')?.estimated,true);
  const midnightStart=new Date(dayStart(day,query.timeZone)-3600000).toISOString(),midnightEnd=new Date(dayStart(day,query.timeZone)+3600000).toISOString();
  taskRepo.update(item.id,{workStartedAt:midnightStart,workEndedAt:midnightEnd});
  const crossing=queryStatistics(query,new Date(now.getTime()+1000));
  const crossingActivity=crossing.daily.activities.find(a=>a.kind==='task')!;
  assert.equal(crossing.board.completed[0].taskSeconds,7200);
  assert.equal(crossingActivity.start,new Date(dayStart(day,query.timeZone)).toISOString());
  // Recorded task intervals keep their entered end; only focus clips to the observation clock.
  assert.equal(crossingActivity.end,midnightEnd);
  taskRepo.update(item.id,{workStartedAt:start,workEndedAt:end});
  closeDatabase();await initDatabase(dataPath);
  assert.equal(taskRepo.findById(item.id)?.workStartedAt,start);assert.equal(taskRepo.findById(item.id)?.workEndedAt,end);
});

test('凌晨统计区分任务累计专注与每日专注，跨午夜按日和观察时刻裁剪',()=>{
  for (const zone of ['Asia/Shanghai', 'UTC', 'America/New_York']) {
    const day = '2026-12-18', midnight = dayStart(day, zone);
    const at = (minutes: number) => new Date(midnight + minutes * 60000).toISOString();
    const project = listRepo.create({ name: '凌晨专注边界 ' + zone });
    const task = taskRepo.create({ title: '跨午夜工作', listId: project.id, plannedDate: day,
      workStartedAt: at(-60), workEndedAt: at(60) });
    const sessionId = 'midnight-focus-' + zone;
    focusCommand({ action: 'start', sessionId, taskId: task.id }, at(-60));
    focusCommand({ action: 'pause', sessionId }, at(-30));
    focusCommand({ action: 'resume', sessionId }, at(0));
    taskRepo.update(task.id, { status: 'done', restoreCompletedAt: at(30) });
    assert.equal(taskRepo.findById(task.id)?.focusSeconds, 3600);

    const query = { mode: 'day' as const, date: day, timeZone: zone, listId: project.id };
    for (const minute of [0, 15, 30, 12 * 60]) {
      const result = queryStatistics(query, new Date(at(minute)));
      const focus = result.daily.activities.filter(activity => activity.kind === 'focus');
      // cutoff includes the observation millisecond, capped at the recorded end.
      const expected = Math.min(30 * 60, minute * 60 + .001);
      assert.equal(result.daily.pomodoroSeconds, expected);
      assert.equal(result.board.pomodoroSeconds, expected);
      assert.equal(result.board.completed[0].focusSeconds, 3600);
      assert.equal(result.board.totalSeconds, 7200 + expected);
      assert.equal(focus.length, 1);
      assert.equal(focus[0].start, at(0));
      assert.equal(Date.parse(focus[0].end), Math.min(Date.parse(at(30)), Date.parse(at(minute)) + 1));
      const activity = result.daily.activities.find(activity => activity.kind === 'task')!;
      assert.equal(activity.start, at(0));
      assert.equal(activity.end, at(60));
    }
    const yesterday = queryStatistics({ ...query, date: '2026-12-17' }, new Date(at(30)));
    assert.equal(yesterday.daily.pomodoroSeconds, 1800);
    assert.equal(yesterday.daily.activities.filter(activity => activity.kind === 'focus').length, 1);
  }
});

test('旧快照升级恢复原始预估，不将旧番茄回填分钟再累计，升级可重复执行',async()=>{
  const item=taskRepo.create({title:'升级耗时',listId:'inbox',estimatedMinutes:80});
  const SQL=await initSqlJs(),snapshot=new SQL.Database(exportDatabaseSnapshot());
  snapshot.run("UPDATE tasks SET time_source='pomodoro',estimated_minutes=25,focus_seconds=1500 WHERE id=?",[item.id]);
  snapshot.run("DELETE FROM migrations WHERE name='010_independent_task_time'");
  snapshot.run('ALTER TABLE tasks DROP COLUMN work_started_at; ALTER TABLE tasks DROP COLUMN work_ended_at');
  upgradeTaskTimeSnapshot(snapshot);upgradeTaskTimeSnapshot(snapshot);
  const statement=snapshot.prepare('SELECT * FROM tasks WHERE id=?');statement.bind([item.id]);statement.step();const row=statement.getAsObject();statement.free();
  assert.equal(row.estimated_minutes,80);assert.equal(row.focus_seconds,1500);assert.equal(row.work_started_at,null);
  snapshot.close();
});

test('当日看板直接读取任务表，完成后的名称、项目和预估同步，历史快照不参与',()=>{
  const now=new Date(),day=localDay(now),zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const project=listRepo.create({name:'当日实时数据'}),other=listRepo.create({name:'改归属项目'});
  const item=taskRepo.create({title:'完成前名称',listId:project.id,plannedDate:day,estimatedMinutes:10});
  taskRepo.update(item.id,{status:'done'});
  taskRepo.update(item.id,{title:'完成后名称',listId:other.id,estimatedMinutes:35});
  const query={mode:'day' as const,date:day,timeZone:zone,listId:other.id};
  const result=queryStatistics(query,new Date(Date.now()+1000));
  const completed=result.board.completed.find(t=>t.id===item.id)!;
  assert.equal(completed.title,'完成后名称');assert.equal(completed.listId,other.id);
  assert.equal(completed.listName,'改归属项目');assert.equal(completed.estimatedMinutes,35);
  assert.equal(result.board.estimatedSeconds,35*60);
  assert.equal(result.daily.activities.find(a=>a.taskId===item.id)?.title,'完成后名称');
  assert.ok(!queryStatistics({...query,listId:project.id},new Date(Date.now()+1000)).board.completed.some(t=>t.id===item.id));
  dbRun('DELETE FROM task_events WHERE task_id=?',[item.id]);
  assert.equal(queryStatistics(query,new Date(Date.now()+1000)).board.completed.find(t=>t.id===item.id)?.title,'完成后名称');
  taskRepo.update(item.id,{status:'todo',estimatedMinutes:50});
  const reopened=queryStatistics(query,new Date(Date.now()+1000));
  assert.equal(reopened.board.completed.length,0);assert.equal(reopened.board.unfinished[0]?.title,'完成后名称');
  assert.equal(reopened.board.estimatedSeconds,50*60);
});

test('最近七天读取最新任务，编辑同步至小结和周月统计，前天仍实时',()=>{
  const project=listRepo.create({name:'昨日动态专项'}),other=listRepo.create({name:'昨日新归属'});
  const item=taskRepo.create({title:'昨日原名称',listId:project.id,plannedDate:'2026-09-08',estimatedMinutes:10});
  dbRun('UPDATE tasks SET created_at=?,status=?,completed_at=? WHERE id=?',['2026-09-07T01:00:00Z','done','2026-09-08T07:00:00Z',item.id]);
  dbRun('DELETE FROM task_events WHERE task_id=?',[item.id]);
  const original=snapshotTask(item.id)!;
  dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)',[item.id,'2026-09-08T07:00:00Z','done',JSON.stringify(original),JSON.stringify(original)]);
  // Current task data deliberately differs from both event and completion snapshots.
  taskRepo.update(item.id,{title:'昨日已改名称',listId:other.id,estimatedMinutes:40});
  const now=new Date('2026-09-09T04:00:00Z');
  for(const timeZone of ['Asia/Shanghai','America/New_York']) {
    const query={mode:'day' as const,date:'2026-09-08',timeZone,listId:other.id};
    const result=queryStatistics(query,now);
    assert.equal(result.completed,1);assert.equal(result.tasks.completed[0].title,'昨日已改名称');
    assert.equal(result.tasks.completed[0].listName,'昨日新归属');
    assert.equal(result.daily.totalSeconds,40*60);assert.equal(result.board.estimatedSeconds,40*60);
    assert.equal(result.daily.activities.find(a=>a.taskId===item.id)?.title,'昨日已改名称');
    assert.equal(queryStatistics({...query,listId:project.id},now).completed,0);
    for(const mode of ['week','month'] as const) {
      const mixed=queryStatistics({...query,mode},now);
      assert.equal(mixed.tasks.completed.filter(t=>t.id===item.id).length,1);
      assert.equal(mixed.tasks.completed.find(t=>t.id===item.id)?.title,'昨日已改名称');
      assert.equal(mixed.trends.find(t=>t.key==='2026-09-08')?.completed,1);
    }
    const historical=queryStatistics(query,new Date('2026-09-10T12:00:00Z'));
    assert.equal(historical.tasks.completed[0].title,'昨日已改名称');
    assert.equal(historical.daily.totalSeconds,40*60);
  }
  taskRepo.update(item.id,{status:'todo',plannedDate:'2026-09-08',estimatedMinutes:50});
  const query={mode:'day' as const,date:'2026-09-08',timeZone:'Asia/Shanghai',listId:other.id};
  const reopened=queryStatistics(query,now);
  assert.equal(reopened.completed,0);assert.equal(reopened.daily.unfinished[0].title,'昨日已改名称');
  assert.equal(reopened.daily.totalSeconds,50*60);
  taskRepo.update(item.id,{plannedDate:'2026-09-09'});
  assert.equal(queryStatistics(query,now).daily.unfinished.length,0);
  taskRepo.update(item.id,{plannedDate:'2026-09-08'});
  taskRepo.trash([item.id]);
  assert.equal(queryStatistics(query,now).daily.unfinished.length,0);
});

test('今天补录昨日任务即时计入完成、未完成、耗时和趋势，创建数仍归今天',()=>{
  const project=listRepo.create({name:'补录昨天回归'});
  const done=taskRepo.create({title:'今天补录昨天完成',listId:project.id,workStartedAt:'2026-12-09T10:01:00+08:00',workEndedAt:'2026-12-09T12:21:00+08:00'});
  const pending=taskRepo.create({title:'今天补录昨天未完成',listId:project.id,plannedDate:'2026-12-09',estimatedMinutes:20});
  const dueOnly=taskRepo.create({title:'今天补录昨天到期',listId:project.id,dueDate:'2026-12-09T18:00:00+08:00',estimatedMinutes:30});
  taskRepo.update(done.id,{status:'done'});
  // Creation stays on today, after yesterday's cutoff, as in a real backfill.
  const created='2026-12-10T01:00:00Z',clock=new Date('2026-12-10T04:00:00Z');
  for(const item of [done,pending,dueOnly])dbRun('UPDATE tasks SET created_at=? WHERE id=?',[created,item.id]);
  const query={mode:'day' as const,date:'2026-12-09',timeZone:'Asia/Shanghai',listId:project.id};
  const result=queryStatistics(query,clock);
  assert.equal(result.completed,1);assert.equal(result.created,0);
  assert.deepEqual(new Set(result.daily.unfinished.map(t=>t.id)),new Set([pending.id,dueOnly.id]));
  assert.equal(result.daily.totalSeconds,190*60);assert.equal(result.daily.rate,1/3);
  assert.equal(result.trends.reduce((n,t)=>n+(t.completed??0),0),1);
  assert.equal(result.board.completed[0].id,done.id);assert.equal(result.board.estimatedSeconds,190*60);
  assert.equal(result.daily.activities.find(a=>a.taskId===done.id)?.end,'2026-12-09T04:21:00.000Z');
  for(const mode of ['week','month'] as const){
    const mixed=queryStatistics({...query,mode},clock);
    assert.equal(mixed.created,3);assert.equal(mixed.completed,1);
    assert.equal(mixed.trends.find(t=>t.key==='2026-12-09')?.completed,1);
  }
  taskRepo.update(done.id,{title:'补录后继续改名',workEndedAt:'2026-12-09T13:21:00+08:00'});
  const updated=queryStatistics(query,clock);
  assert.equal(updated.tasks.completed[0].title,'补录后继续改名');assert.equal(updated.daily.totalSeconds,250*60);
  const historical=queryStatistics(query,new Date('2026-12-11T04:00:00Z'));
  assert.equal(historical.completed,1);assert.equal(historical.daily.unfinished.length,2);
});

test('小结、看板与时间线统一截止优先，跨日归属、时间标签、排序及预计区间一致',()=>{
  const project=listRepo.create({name:'统一时间归属'});
  const make=(title:string,dueDate:string|null,completedAt:string,minutes=30)=>{
    const item=taskRepo.create({title,listId:project.id,dueDate,estimatedMinutes:minutes||null});
    dbRun('UPDATE tasks SET created_at=?,status=?,completed_at=? WHERE id=?',['2026-09-07T01:00:00Z','done',completedAt,item.id]);
    return taskRepo.findById(item.id)!;
  };
  const dueYesterday=make('截止昨天今天才点完成','2026-09-08T07:00:00Z','2026-09-09T01:00:00Z');
  const fallback=make('无截止按点击完成',null,'2026-09-08T06:00:00Z',0);
  const dueToday=make('截止今天昨天提前完成','2026-09-09T10:00:00Z','2026-09-08T02:00:00Z');
  const query={mode:'day' as const,date:'2026-09-08',timeZone:'Asia/Shanghai',listId:project.id};
  const now=new Date('2026-09-09T04:00:00Z');
  const yesterday=queryStatistics(query,now),todayStats=queryStatistics({...query,date:'2026-09-09'},now);
  assert.deepEqual(new Set(yesterday.tasks.completed.map(t=>t.id)),new Set([dueYesterday.id,fallback.id]));
  assert.deepEqual(todayStats.board.completed.map(t=>t.id),[dueToday.id]);
  assert.equal(todayStats.board.estimatedSeconds,30*60);
  assert.equal(todayStats.trends.reduce((n,t)=>n+(t.completed??0),0),1);
  assert.equal(yesterday.tasks.completed.find(t=>t.id===dueYesterday.id)?.completedAt,dueYesterday.completedAt);
  for(const [stats,item,anchor] of [[yesterday,dueYesterday,dueYesterday.dueDate!],[yesterday,fallback,fallback.completedAt!],[todayStats,dueToday,dueToday.dueDate!]] as const){
    assert.equal(getTimelineEntry(item)?.sortTime,Date.parse(anchor));
    const activity=stats.daily.activities.find(a=>a.taskId===item.id)!;
    assert.equal(Date.parse(activity.end),Date.parse(anchor));
    assert.equal(Date.parse(activity.start),Date.parse(anchor)-(item.estimatedMinutes??0)*60000);
    assert.ok(stats.heatmap.some(cell=>cell.taskIds.includes(item.id)&&cell.hour===new Date(anchor).getUTCHours()+8));
  }
  assert.equal(isTodayBoardTask(dueYesterday,'2026-09-09'),false);
  assert.equal(isTodayBoardTask(dueToday,'2026-09-09'),false);
  assert.equal(isTodayBoardTask({...dueToday,plannedDate:'2026-09-09'},'2026-09-09'),true);
  assert.equal(selectScope([dueYesterday,dueToday],'today',null,'2026-09-09').length,0);
  assert.equal(selectScope([{...dueToday,plannedDate:'2026-09-09'}],'today',null,'2026-09-09')[0].id,dueToday.id);
  const html=renderToStaticMarkup(createElement(ReviewTasks,{title:'已完成',items:yesterday.tasks.completed,onOpen:()=>{},timeline:true}));
  assert.ok(html.indexOf(fallback.title)<html.indexOf(dueYesterday.title));
  assert.ok(html.includes('dateTime="2026-09-09T01:00:00.000Z"')&&html.includes('dateTime="2026-09-09T01:30:00.000Z"'));
  taskRepo.update(dueYesterday.id,{dueDate:null});
  assert.equal(queryStatistics(query,now).completed,1);
  assert.ok(queryStatistics({...query,date:'2026-09-09'},now).board.completed.some(t=>t.id===dueYesterday.id));
});

test('截图回归：终止23:59次日00:32点完成仍归昨天，终止18:50不显示点击21:07',()=>{
  const project=listRepo.create({name:'用户截图终止时间回归'});
  const cases=[
    {title:'跨午夜任务',start:'2026-09-08T21:00:00+08:00',end:'2026-09-08T23:59:00+08:00',clicked:'2026-09-09T00:32:00+08:00'},
    {title:'功能界面优化',start:'2026-09-08T17:21:00+08:00',end:'2026-09-08T18:50:00+08:00',clicked:'2026-09-08T21:07:00+08:00'},
  ];
  const items=cases.map(c=>{
    const item=taskRepo.create({title:c.title,listId:project.id,workStartedAt:c.start,workEndedAt:c.end});
    dbRun('UPDATE tasks SET created_at=?,status=?,completed_at=? WHERE id=?',['2026-09-08T00:00:00+08:00','done',c.clicked,item.id]);
    return taskRepo.findById(item.id)!;
  });
  const query={mode:'day' as const,date:'2026-09-08',timeZone:'Asia/Shanghai',listId:project.id};
  const now=new Date('2026-09-09T04:00:00Z'),review=queryStatistics(query,now);
  assert.equal(review.completed,2);assert.equal(review.daily.totalSeconds,(179+89)*60);
  assert.equal(queryStatistics({...query,date:'2026-09-09'},now).board.completed.length,0);
  for(const [i,item] of items.entries()){
    assert.equal(getTimelineEntry(item)?.sortTime,Date.parse(cases[i].end));
    assert.equal(isTodayBoardTask(item,'2026-09-09'),false);
    assert.equal(isTodayBoardTask(item,'2026-09-08'),false);
    assert.equal(isTodayBoardTask({...item,plannedDate:'2026-09-08'},'2026-09-08'),true);
    const metric=review.tasks.completed.find(t=>t.id===item.id)!;
    assert.equal(Date.parse(metric.workEndedAt!),Date.parse(cases[i].end));
    assert.equal(metric.completedAt,cases[i].clicked);
  }
  const html=renderToStaticMarkup(createElement(ReviewTasks,{title:'已完成',items:review.tasks.completed,onOpen:()=>{},timeline:true}));
  assert.ok(html.includes('2026-09-08T15:59:00.000Z'));assert.ok(html.includes('2026-09-08T10:50:00.000Z'));
  assert.ok(!html.includes('2026-09-08T13:07:00'));
  // A configured task end also takes priority when a separate deadline exists.
  taskRepo.update(items[0].id,{dueDate:'2026-09-09T10:00:00+08:00'});
  assert.equal(queryStatistics(query,now).completed,2);
  assert.equal(getTimelineEntry(taskRepo.findById(items[0].id)!)?.sortTime,Date.parse(cases[0].end));
});

test('流程总览只显示依赖链和含子任务的任务，不让独立任务触发500项限制',()=>{
  const project=listRepo.create({name:'流程过滤专项'}),root=taskRepo.create({title:'链首',listId:project.id}),child=taskRepo.create({title:'链尾',listId:project.id,predecessorId:root.id});
  const withSub=taskRepo.create({title:'子任务根',listId:project.id});subtaskRepo.create({taskId:withSub.id,title:'步骤'});
  const standalone=taskRepo.create({title:'独立任务',listId:project.id});
  dbRunMany('INSERT INTO tasks(id,list_id,title) VALUES (?,?,?)',Array.from({length:510},(_,i)=>['standalone-flow-'+i,project.id,'独立'+i]));
  const result=taskFlow({listId:project.id});assert.deepEqual(new Set(result.tasks.map(t=>t.id)),new Set([root.id,child.id,withSub.id]));assert.equal(taskFlow({rootId:standalone.id}).tasks.length,0);
});
test('分钟时间轮：120分钟、同槽多任务、取消改期、跨日与唤醒补发且不重复', () => {
  const wheel = new MinuteWheel<{id:string;dueAt:number}>();
  const noon = Date.parse('2026-12-03T12:00:00+08:00');
  const end = noon + 120 * 60000;
  wheel.put({id:'pomodoro',dueAt:end}); wheel.put({id:'task',dueAt:end});
  wheel.put({id:'canceled',dueAt:end}); wheel.remove('canceled');
  wheel.put({id:'rescheduled',dueAt:end}); wheel.put({id:'rescheduled',dueAt:end+60000});
  assert.deepEqual(wheel.drain(end-1),[]);
  assert.deepEqual(wheel.drain(end).map(j=>j.id),['pomodoro','task']);
  assert.deepEqual(wheel.drain(end),[]);
  assert.deepEqual(wheel.drain(end+60000).map(j=>j.id),['rescheduled']);
  wheel.put({id:'seconds',dueAt:end+60001});
  assert.deepEqual(wheel.drain(end+60001),[]);
  assert.deepEqual(wheel.drain(end+120000).map(j=>j.id),['seconds']);
  wheel.put({id:'next-day',dueAt:noon+86400000});
  wheel.put({id:'sleep',dueAt:end+3600000});
  assert.deepEqual(wheel.drain(noon+2*86400000).map(j=>j.id),['sleep','next-day']);
  assert.deepEqual(wheel.drain(noon+2*86400000),[]);
});

test('番茄钟时长边界为1至150分钟，计时更新不会重复写本地存储', () => {
  const store=usePomodoroStore;
  store.getState().reset();
  store.getState().updateSettings({workDuration:120,shortBreakDuration:150,longBreakDuration:999});
  assert.equal(store.getState().timeRemaining,7200);
  assert.equal(store.getState().settings.longBreakDuration,150);
  store.getState().updateSettings({workDuration:0});
  assert.equal(store.getState().settings.workDuration,1);
  const original=localStorage.setItem;
  let writes=0;
  localStorage.setItem=(key,value)=>{writes++;original(key,value);};
  try {
    store.getState().start();
    for(let i=0;i<60;i++) store.setState({timeRemaining:60-i});
    assert.equal(writes,0);
  } finally {localStorage.setItem=original;store.getState().reset();store.getState().updateSettings({workDuration:25,shortBreakDuration:5,longBreakDuration:15});}
});

test('空闲专注检查点不会产生数据库写入', async () => {
  await initDatabase(dataPath); flushDatabase();
  const original=globalThis.setInterval;
  let checkpoint:(()=>void)|undefined;
  globalThis.setInterval=((handler:()=>void,ms:number)=>{checkpoint=handler;return original(handler,ms);}) as typeof setInterval;
  try {
    recoverFocus(); assert.ok(checkpoint); checkpoint();
    assert.equal(getSaveStatus().pending,false);
    stopFocus(); assert.equal(getSaveStatus().pending,false);
  } finally {globalThis.setInterval=original;stopFocus();closeDatabase();}
});
const task = (data: Partial<Task> = {}): Task => ({ id: 'a', listId: 'inbox', title: '任务', notes: null, status: 'todo', priority: 0, startDate: null, dueDate: null, plannedDate: null, completedAt: null, completion: 0, sortOrder: 0, isArchived: false, repeatRuleId: null, createdAt: '2026-09-09T01:00:00Z', updatedAt: '2026-09-09T01:00:00Z', ...data });
test('今日计划独立于截止日期，合并去重并保留待重排任务', () => {
  const both = task({ plannedDate: today, dueDate: '2026-09-09T12:00:00+08:00' });
  const previous = task({ id: 'b', plannedDate: '2026-09-08' });
  const tomorrow = task({ id: 'c', plannedDate: '2026-09-10' });
  assert.equal(isTodayTask(both, today), true);
  assert.equal(needsReschedule(both, today), false);
  assert.equal(needsReschedule(previous, today), true);
  assert.deepEqual(selectScope([both, previous, tomorrow], 'today', null, today).map(t => t.id), ['a', 'b']);
  assert.equal(selectScope([both, previous], 'list', 'other', today).length, 0);
  assert.equal(localDay(new Date(2026, 8, 9, 0, 1)), today);
});
test('日历按天/小时索引，全天不会重复进入午夜格', () => {
  const planned = task({ plannedDate: today, dueDate: '2026-09-20T10:00:00+08:00' });
  const timed = task({ id: 'b', dueDate: '2026-09-09T10:30:00' });
  const midnight = task({ id: 'c', dueDate: '2026-09-09T00:00:00' });
  const index = buildCalendarIndex([planned, timed, midnight, task({ id: 'bad', dueDate: 'invalid' })]);
  assert.deepEqual(index.get(today)?.allDay.map(t => t.id), ['a']);
  assert.equal(index.get(today)?.hours[0][0].id, 'c');
  assert.equal(index.get(today)?.hours[10][0].id, 'b');
  assert.equal(index.size, 1);
});

test('日历解析计划同日截止和起始时间，按小时排序且日期任务保留全天', () => {
  const index = buildCalendarIndex([
    task({ id: 'plan', plannedDate: today, dueDate: today + 'T10:45:00' }),
    task({ id: 'start', plannedDate: today, workStartedAt: today + 'T09:15:00', dueDate: today + 'T18:00:00' }),
    task({ id: 'earlier', plannedDate: today, dueDate: today + 'T10:05:00' }),
    task({ id: 'date', plannedDate: today }),
    task({ id: 'end-of-day', dueDate: today + 'T23:59:59' }),
    task({ id: 'startDate', startDate: today + 'T11:20:00' }),
  ]);
  assert.deepEqual(index.get(today)?.hours[9].map(task => task.id), ['start']);
  assert.deepEqual(index.get(today)?.hours[10].map(task => task.id), ['earlier', 'plan']);
  assert.deepEqual(index.get(today)?.hours[11].map(task => task.id), ['startDate']);
  assert.deepEqual(index.get(today)?.allDay.map(task => task.id), ['date', 'end-of-day']);
});
test('增量迁移保留旧任务及截止日期，生成备份并允许重新启动', async () => {
  await initDatabase(dataPath);
  const legacy = taskRepo.create({ title: '旧任务', listId: 'inbox', dueDate: '2026-09-20T10:00:00Z' });
  closeDatabase();
  const SQL = await initSqlJs();
  const dbPath = path.join(dataPath, 'ticklike.db');
  const old = new SQL.Database(fs.readFileSync(dbPath));
  old.run('DROP INDEX idx_tasks_planned; ALTER TABLE tasks DROP COLUMN planned_date;');
  old.run('DROP INDEX idx_tasks_deleted; ALTER TABLE tasks DROP COLUMN deleted_at;');
  old.run("DELETE FROM migrations WHERE name IN ('004_daily_plan', '005_task_trash')");
  fs.writeFileSync(dbPath, Buffer.from(old.export())); old.close();
  await initDatabase(dataPath);
  assert.equal(taskRepo.findById(legacy.id)?.dueDate, legacy.dueDate);
  assert.equal(taskRepo.findById(legacy.id)?.plannedDate, null);
  assert.equal(fs.existsSync(dbPath + '.before-004_daily_plan.bak'), true);
  assert.equal(fs.existsSync(dbPath + '.before-005_task_trash.bak'), true);
  assert.equal(taskRepo.findById(legacy.id)?.deletedAt, null);
  const planned = taskRepo.update(legacy.id, { plannedDate: today });
  assert.equal(planned.dueDate, legacy.dueDate);
  assert.throws(() => taskRepo.update(legacy.id, { plannedDate: '2026-02-30' }));
  taskRepo.update(legacy.id, { plannedDate: null });
  closeDatabase();
  await initDatabase(dataPath);
  assert.equal(taskRepo.findById(legacy.id)?.plannedDate, null);
  assert.equal(dbGet('PRAGMA foreign_keys').foreign_keys, 1);
  assert.throws(() => taskRepo.create({ title: '孤立任务', listId: 'missing' }));
  closeDatabase();
});
test('过期加载不能覆盖较新的任务，修改串行保持输入顺序', async () => {
  let resolveFirst!: (tasks: Task[]) => void;
  let calls = 0;
  (globalThis as any).window = { electronAPI: { tasks: {
    list: () => ++calls === 1 ? new Promise<Task[]>(r => resolveFirst = r) : Promise.resolve([task({ title: '最新' })]),
    update: async (_id: string, data: any) => ({ task: task(data), undo: null })
  } } };
  const first = useTaskStore.getState().fetchTasks();
  await useTaskStore.getState().fetchTasks();
  resolveFirst([task({ title: '过期' })]); await first;
  assert.equal(useTaskStore.getState().tasks[0].title, '最新');
  await Promise.all([useTaskStore.getState().updateTask('a', { title: '第一版' }), useTaskStore.getState().updateTask('a', { title: '第二版' })]);
  assert.equal(useTaskStore.getState().tasks[0].title, '第二版');
});
test('过期项目加载不会抹掉刚创建的项目与项目组，刷新不重复追加',async()=>{
  const savedWindow=(globalThis as any).window;
  let resolveLists!:(value:any[])=>void,resolveGroups!:(value:any[])=>void;
  let listCalls=0,groupCalls=0;
  const project={id:'race-project',name:'新项目',groupId:'race-group'} as any;
  const group={id:'race-group',name:'新项目组'} as any;
  (globalThis as any).window={electronAPI:{
    lists:{list:()=>++listCalls===1?new Promise(r=>resolveLists=r):Promise.resolve([project]),create:async()=>project},
    projectGroups:{list:()=>++groupCalls===1?new Promise(r=>resolveGroups=r):Promise.resolve([group]),create:async()=>group},
  }};
  try{
    useListStore.setState({lists:[],projectGroups:[]});
    const pending=useListStore.getState().fetchLists();
    await useListStore.getState().createProjectGroup({name:group.name});
    await useListStore.getState().createList({name:project.name,groupId:group.id});
    resolveLists([]);resolveGroups([]);await pending;
    assert.deepEqual(useListStore.getState().lists.map(p=>p.id),[project.id]);
    assert.deepEqual(useListStore.getState().projectGroups.map(g=>g.id),[group.id]);
    assert.equal(useListStore.getState().activeProjectGroupId,group.id);
    assert.equal(useListStore.getState().isLoading,false);
    await useListStore.getState().fetchLists();
    assert.equal(useListStore.getState().lists.length,1);
  }finally{(globalThis as any).window=savedWindow;}
});

after(() => { closeDatabase(); });

test('四象限仅调整重要性时保留已有截止时间', () => {
  const urgent = task({ dueDate: new Date(Date.now() + 3600000).toISOString() });
  assert.deepEqual(getMatrixQuadrantUpdates('urgent-important', urgent), { priority: 3 });
  const later = task({ dueDate: new Date(Date.now() + 10 * 86400000).toISOString() });
  assert.deepEqual(getMatrixQuadrantUpdates('not-urgent-important', later), { priority: 3 });
});

test('计划分组跨年排序，计划日期优先且不修改截止日期', () => {
  const future = task({ id: 'future', plannedDate: '2027-01-03', dueDate: '2026-12-01T12:00:00' });
  const groups = groupPlannedTasks([
    future,
    task({ id: 'tomorrow', dueDate: '2027-01-01T12:00:00' }),
    task({ id: 'past', plannedDate: '2026-12-30' }),
    task({ id: 'today', plannedDate: '2026-12-31' }),
    task({ id: 'earlier', plannedDate: '2027-01-02' }),
    task({ id: 'later', plannedDate: '2027-02-01' }),
    task({ id: 'done', status: 'done', plannedDate: '2026-12-31' }),
    task({ id: 'unscheduled' }),
  ], '2026-12-31');
  assert.deepEqual(groups.map(g => [g.id, g.tasks.map(t => t.id)]), [
    ['past', ['past']], ['today', ['today']], ['tomorrow', ['tomorrow']], ['week', ['earlier', 'future']], ['later', ['later']],
  ]);
  assert.equal(future.dueDate, '2026-12-01T12:00:00');
});

test('批量排序原子提交，失败回滚，重启保留顺序及任务字段', async () => {
  await initDatabase(dataPath);
  const a = taskRepo.create({ title: '批量 A', listId: 'inbox', plannedDate: today, priority: 3 });
  const b = taskRepo.create({ title: '批量 B', listId: 'inbox', dueDate: '2026-09-15T12:00:00Z' });
  taskRepo.reorder([b.id, a.id]);
  assert.equal(taskRepo.findById(b.id)?.sortOrder, 0);
  assert.equal(taskRepo.findById(a.id)?.sortOrder, 1);
  assert.throws(() => taskRepo.reorder([a.id, a.id]));
  assert.throws(() => dbRunMany('INSERT INTO lists (id,name) VALUES (?,?)', [['rollback-list','第一次'], ['rollback-list','重复键']]));
  assert.equal(dbGet('SELECT id FROM lists WHERE id = ?', ['rollback-list']), null);
  closeDatabase();
  await initDatabase(dataPath);
  assert.equal(taskRepo.findById(a.id)?.sortOrder, 1);
  assert.equal(taskRepo.findById(a.id)?.priority, 3);
  assert.equal(taskRepo.findById(a.id)?.plannedDate, today);
  assert.equal(taskRepo.findById(b.id)?.dueDate, b.dueDate);
  closeDatabase();
});

test('看板按状态分组，筛选备注且保留任务顺序', () => {
  const groups = groupBoardTasks([task({ id: 'last', sortOrder: 5, notes: 'UI 讨论' }), task({ id: 'first', notes: 'ui 设计' }), task({ id: 'done', status: 'done', title: 'UI 完成' }), task({ id: 'skip', title: '其他' })], ' UI ');
  assert.deepEqual(groups.todo.map(t => t.id), ['first', 'last']);
  assert.deepEqual(groups.done.map(t => t.id), ['done']);
  assert.equal(groups.canceled.length, 0);
});
test('撤销状态变更可恢复原完成时间，不改计划和截止日期', async () => {
  await initDatabase(dataPath);
  const original = taskRepo.create({ title: '历史完成任务', listId: 'inbox', plannedDate: today, dueDate: '2026-09-10T12:00:00Z' });
  taskRepo.update(original.id, { status: 'done', restoreCompletedAt: '2025-08-01T10:00:00Z' });
  taskRepo.update(original.id, { status: 'todo' });
  const restored = taskRepo.update(original.id, { status: 'done', restoreCompletedAt: '2025-08-01T10:00:00Z' });
  assert.equal(restored.completedAt, '2025-08-01T10:00:00Z');
  assert.equal(restored.dueDate, original.dueDate);
  assert.equal(restored.plannedDate, today);
  assert.throws(() => taskRepo.update(original.id, { status: 'todo', restoreCompletedAt: '2025-08-01T10:00:00Z' }));
  assert.throws(() => taskRepo.update(original.id, { status: 'done', restoreCompletedAt: 'invalid' }));
  closeDatabase();
});

test('日历索引沿用更新后的排序值，不依赖任务集合的旧数组顺序', () => {
  const index = buildCalendarIndex([task({ id: 'a', plannedDate: today, sortOrder: 2 }), task({ id: 'b', plannedDate: today, sortOrder: 0 }), task({ id: 'c', plannedDate: today, sortOrder: 1 })]);
  assert.deepEqual(index.get(today)?.allDay.map(task => task.id), ['b', 'c', 'a']);
});

test('回收站保留关系和附件，暂停提醒，重启后可恢复并限制永久删除', async () => {
  await initDatabase(dataPath);
  const source = path.join(dataPath, 'attachment.txt'); fs.writeFileSync(source, '保留的附件');
  const original = taskRepo.create({ title: '回收站完整任务', listId: 'inbox', plannedDate: today, dueDate: '2026-10-01T12:00:00Z', attachments: [{ sourcePath: source, name: '附件.txt' }] });
  const sub = subtaskRepo.create({ taskId: original.id, title: '一个步骤' });
  const reminder = reminderRepo.create({ taskId: original.id, remindAt: '2020-01-01T00:00:00Z' });
  const tag = tagRepo.create('回收站测试');
  dbRun('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)', [original.id, tag.id]);
  assert.ok(reminderRepo.findPending().some(r => r.id === reminder.id));
  const attachment = taskRepo.findById(original.id)!.attachments![0];
  taskRepo.delete(original.id);
  assert.equal(taskRepo.findById(original.id), null);
  assert.ok(!taskRepo.findAll().some(t => t.id === original.id));
  assert.equal(taskRepo.search('回收站完整任务').length, 0);
  assert.ok(!reminderRepo.findPending().some(r => r.id === reminder.id));
  assert.throws(() => taskRepo.update(original.id, { title: '不能编辑' }));
  assert.throws(() => subtaskRepo.update(sub.id, { title: '不能编辑' }));
  assert.throws(() => taskRepo.removeAttachment(attachment.id));
  assert.ok(fs.existsSync(attachment.filePath));
  closeDatabase(); await initDatabase(dataPath);
  const recycled = taskRepo.findTrash().find(t => t.id === original.id)!;
  assert.ok(recycled.deletedAt);
  assert.equal(recycled.subtasks![0].id, sub.id);
  assert.equal(recycled.tags![0].id, tag.id);
  assert.equal(recycled.reminders![0].id, reminder.id);
  const restored = taskRepo.restore([original.id])[0];
  assert.equal(restored.plannedDate, original.plannedDate);
  assert.equal(restored.dueDate, original.dueDate);
  assert.equal(restored.status, original.status);
  assert.ok(reminderRepo.findPending().some(r => r.id === reminder.id));
  assert.throws(() => taskRepo.purge([original.id]));
  assert.ok(fs.existsSync(attachment.filePath));
  taskRepo.delete(original.id); taskRepo.purge([original.id]);
  assert.equal(dbGet('SELECT * FROM tasks WHERE id = ?', [original.id]), null);
  assert.equal(subtaskRepo.findById(sub.id), null);
  assert.equal(reminderRepo.findById(reminder.id), null);
  assert.equal(fs.existsSync(attachment.filePath), false);
  closeDatabase();
});

test('批量修改全部成功或全部失败，并保留截止日期和历史完成时间', async () => {
  await initDatabase(dataPath);
  const project = listRepo.create({ name: '批量目标' });
  const a = taskRepo.create({ title: '批量原子 A', listId: 'inbox', dueDate: '2027-01-01T08:00:00Z' });
  const b = taskRepo.create({ title: '批量原子 B', listId: 'inbox' });
  taskRepo.update(b.id, { status: 'done', restoreCompletedAt: '2025-01-01T08:00:00Z' });
  for (const data of [{ plannedDate: '2026-02-30' }, { listId: 'missing' }, { priority: 9 }, { title: '非法字段' }]) {
    assert.throws(() => taskRepo.bulkUpdate([a.id, b.id], data as any));
    assert.equal(taskRepo.findById(a.id)?.plannedDate, null);
  }
  assert.throws(() => taskRepo.bulkUpdate([a.id, 'missing'], { plannedDate: today }));
  assert.throws(() => taskRepo.trash([a.id, 'missing']));
  assert.ok(taskRepo.findById(a.id));
  // Force a failure during the second write, not just during validation.
  dbRun(`CREATE TRIGGER fail_bulk BEFORE UPDATE ON tasks WHEN NEW.id = '${b.id}' AND NEW.planned_date = '2026-09-09' BEGIN SELECT RAISE(ABORT, 'injected'); END`);
  assert.throws(() => taskRepo.bulkUpdate([a.id, b.id], { plannedDate: today }));
  assert.equal(taskRepo.findById(a.id)?.plannedDate, null);
  dbRun('DROP TRIGGER fail_bulk');
  taskRepo.bulkUpdate([a.id, b.id], { plannedDate: today, status: 'done', listId: project.id });
  assert.equal(taskRepo.findById(a.id)?.dueDate, a.dueDate);
  assert.equal(taskRepo.findById(b.id)?.completedAt, '2025-01-01T08:00:00Z');
  assert.equal(taskRepo.findById(a.id)?.listId, project.id);
  taskRepo.trash([a.id, b.id]); taskRepo.restore([a.id, b.id]);
  assert.equal(taskRepo.findById(b.id)?.completedAt, '2025-01-01T08:00:00Z');
  closeDatabase();
});

test('删除项目将现有和已删除任务保留在回收站，恢复到收件箱', async () => {
  await initDatabase(dataPath);
  const project = listRepo.create({ name: '待删除项目' });
  const a = taskRepo.create({ title: '项目任务 A', listId: project.id });
  const b = taskRepo.create({ title: '项目任务 B', listId: project.id });
  subtaskRepo.create({ taskId: a.id, title: '保留步骤' });
  taskRepo.delete(b.id);
  const deletedAt = taskRepo.findTrash().find(t => t.id === b.id)!.deletedAt;
  listRepo.delete(project.id);
  assert.equal(listRepo.findById(project.id), null);
  assert.equal(taskRepo.findById(a.id), null);
  assert.equal(taskRepo.findTrash().find(t => t.id === b.id)?.deletedAt, deletedAt);
  const restored = taskRepo.restore([a.id, b.id]);
  assert.ok(restored.every(t => t.listId === 'inbox'));
  assert.equal(restored.find(t => t.id === a.id)?.subtasks?.length, 1);
  assert.throws(() => listRepo.delete('inbox'));
  closeDatabase();
});

test('3000 项批量计划、删除和恢复覆盖整个选择', async () => {
  await initDatabase(dataPath);
  const ids = Array.from({ length: 3000 }, (_, i) => 'bulk-large-' + i);
  dbRunMany('INSERT INTO tasks (id, list_id, title) VALUES (?, ?, ?)', ids.map(id => [id, 'inbox', id]));
  assert.equal(taskRepo.bulkUpdate(ids, { plannedDate: today }).length, 3000);
  taskRepo.trash(ids);
  assert.equal(taskRepo.findTrash().filter(t => t.id.startsWith('bulk-large-')).length, 3000);
  assert.equal(taskRepo.restore(ids).length, 3000);
  closeDatabase();
});

test('单项修改与批量删除串行，过期任务响应不能复活任务', async () => {
  let resolveUpdate!: (task: Task) => void;
  let trashed = false;
  (globalThis as any).window = { electronAPI: { tasks: {
    update: () => new Promise<Task>(resolve => resolveUpdate = resolve).then(task => ({ task, undo: null })),
    trash: async () => { trashed = true; },
    restore: async () => [task({ id: 'queue-task' })],
  } } };
  const store = useTaskStore.getState();
  store.setTask(task({ id: 'queue-task' }));
  const update = store.updateTask('queue-task', { title: '先保存' });
  const deletion = store.trashTasks(['queue-task']);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(trashed, false);
  resolveUpdate(task({ id: 'queue-task', title: '先保存' }));
  await Promise.all([update, deletion]);
  store.setTask(task({ id: 'queue-task', title: '延迟响应' }));
  assert.ok(!useTaskStore.getState().tasks.some(t => t.id === 'queue-task'));
  await store.restoreTasks(['queue-task']);
  assert.ok(useTaskStore.getState().tasks.some(t => t.id === 'queue-task'));
});

test('完整备份预览、恢复及安全备份保留任务和附件，重启后仍可用', async () => {
  await initDatabase(dataPath);
  const source = path.join(dataPath, 'backup-source.txt'); fs.writeFileSync(source, '备份附件内容');
  const a = taskRepo.create({ title: '备份中的任务', listId: 'inbox', workStartedAt:'2026-09-08T01:00:00Z',workEndedAt:'2026-09-08T02:00:00Z',attachments: [{ sourcePath: source, name: '资料.txt' }] });
  const sub = subtaskRepo.create({ taskId: a.id, title: '备份步骤' });
  const deleted = taskRepo.create({ title: '备份回收站任务', listId: 'inbox' }); taskRepo.delete(deleted.id);
  const archive = path.join(dataPath, 'round5.dolist-backup');
  exportBackup(archive);
  const preview = inspectBackup(archive);
  assert.ok(preview.summary.tasks > 0); assert.ok(preview.summary.trashed > 0); assert.equal(preview.summary.attachments, 1);
  const later = taskRepo.create({ title: '导出后新增', listId: 'inbox' });
  const { safetyBackupPath } = restoreBackup(archive, preview.fingerprint);
  assert.ok(fs.existsSync(safetyBackupPath));
  assert.equal(taskRepo.findById(later.id), null);
  const restored = taskRepo.findById(a.id)!;
  assert.equal(restored.workStartedAt,'2026-09-08T01:00:00.000Z');assert.equal(restored.workEndedAt,'2026-09-08T02:00:00.000Z');
  assert.equal(restored.subtasks![0].id, sub.id);
  assert.equal(fs.readFileSync(restored.attachments![0].filePath, 'utf8'), '备份附件内容');
  assert.ok(restored.attachments![0].filePath.includes('restored-attachments'));
  assert.ok(taskRepo.findTrash().some(t => t.id === deleted.id));
  closeDatabase(); await initDatabase(dataPath);
  assert.ok(taskRepo.findById(a.id));
  const safety = inspectBackup(safetyBackupPath);
  restoreBackup(safetyBackupPath, safety.fingerprint);
  assert.ok(taskRepo.findById(later.id));
  closeDatabase();
});

test('备份损坏、预览后被替换以及写入失败均不会覆盖当前数据', async () => {
  await initDatabase(dataPath);
  const marker = taskRepo.create({ title: '不得覆盖的任务', listId: 'inbox' });
  const file = path.join(dataPath, 'failure.dolist-backup'); exportBackup(file);
  const valid = fs.readFileSync(file), preview = inspectBackup(file);
  fs.writeFileSync(file, 'broken'); assert.throws(() => inspectBackup(file));
  fs.writeFileSync(file, valid);
  const changed = JSON.parse(gunzipSync(valid).toString('utf8')); changed.createdAt = '2020-01-01T00:00:00Z';
  fs.writeFileSync(file, gzipSync(JSON.stringify(changed)));
  assert.throws(() => restoreBackup(file, preview.fingerprint));
  assert.ok(taskRepo.findById(marker.id));
  fs.writeFileSync(file, valid);
  const renamed = fs.renameSync;
  fs.renameSync = ((from: any, to: any) => { if (String(from).endsWith('.restore.tmp')) throw new Error('Injected disk failure'); return renamed(from, to); }) as typeof fs.renameSync;
  try { assert.throws(() => restoreBackup(file, preview.fingerprint)); }
  finally { fs.renameSync = renamed; }
  assert.ok(taskRepo.findById(marker.id));
  assert.equal(dbGet('PRAGMA foreign_keys').foreign_keys, 1);
  // A missing current attachment prevents a supposedly complete safety backup.
  const attachment = taskRepo.findAll().flatMap(t => t.attachments ?? [])[0];
  const content = fs.readFileSync(attachment.filePath); fs.unlinkSync(attachment.filePath);
  try { assert.throws(() => restoreBackup(file, preview.fingerprint)); assert.ok(taskRepo.findById(marker.id)); }
  finally { fs.writeFileSync(attachment.filePath, content); }
  closeDatabase();
});

test('拒绝不完整附件或额外触发器，恢复路径只使用受控目录', async () => {
  await initDatabase(dataPath);
  const file = path.join(dataPath, 'validation.dolist-backup'); exportBackup(file);
  const original = JSON.parse(gunzipSync(fs.readFileSync(file)).toString('utf8'));
  const corrupt = structuredClone(original); corrupt.files[0].data = Buffer.from('伪造').toString('base64');
  fs.writeFileSync(file, gzipSync(JSON.stringify(corrupt))); assert.throws(() => inspectBackup(file));
  const SQL = await initSqlJs();
  const db = new SQL.Database(Buffer.from(original.database, 'base64'));
  db.run("CREATE TRIGGER injected AFTER INSERT ON tasks BEGIN DELETE FROM tasks; END");
  const unsafe = { ...original, database: Buffer.from(db.export()).toString('base64') }; db.close();
  fs.writeFileSync(file, gzipSync(JSON.stringify(unsafe))); assert.throws(() => inspectBackup(file));
  const portable = new SQL.Database(Buffer.from(original.database, 'base64'));
  portable.run("UPDATE task_attachments SET file_path = 'C:/untrusted/outside.txt', stored_name = '../../outside.txt'");
  original.database = Buffer.from(portable.export()).toString('base64'); portable.close();
  fs.writeFileSync(file, gzipSync(JSON.stringify(original)));
  const preview = inspectBackup(file); restoreBackup(file, preview.fingerprint);
  const files = taskRepo.findAll().flatMap(t => t.attachments ?? []);
  assert.ok(files.every(f => path.relative(path.join(dataPath, 'restored-attachments'), f.filePath).startsWith('..') === false));
  closeDatabase();
});

test('统一撤销只还原本次字段，保留新备注，冲突时整个批次不变', async () => {
  await initDatabase(dataPath);
  const a = taskRepo.create({ title: '撤销 A', listId: 'inbox', plannedDate: today });
  const b = taskRepo.create({ title: '撤销 B', listId: 'inbox' });
  const after = taskRepo.bulkUpdate([a.id, b.id], { status: 'done', plannedDate: '2027-01-01' });
  const info = recordUndo([a,b], after)!;
  taskRepo.update(a.id, { notes: '之后补充的备注' });
  const restored = undoTaskChange(info.token);
  assert.equal(restored.find(t=>t.id===a.id)?.plannedDate, today);
  assert.equal(restored.find(t=>t.id===a.id)?.notes, '之后补充的备注');
  assert.ok(restored.every(t=>t.status === 'todo' && t.completedAt === null));
  assert.throws(() => undoTaskChange(info.token));
  const before = [taskRepo.findById(a.id)!, taskRepo.findById(b.id)!];
  const next = taskRepo.bulkUpdate([a.id,b.id], { plannedDate: '2027-01-01' });
  const conflict = recordUndo(before,next)!;
  taskRepo.update(b.id, { plannedDate: '2027-02-01' });
  assert.throws(() => undoTaskChange(conflict.token));
  assert.equal(taskRepo.findById(a.id)?.plannedDate, '2027-01-01');
  assert.equal(taskRepo.findById(b.id)?.plannedDate, '2027-02-01');
  const project = listRepo.create({name:'撤销移动目标'});
  const old = taskRepo.findById(a.id)!;
  const move = taskRepo.update(a.id,{listId:project.id});
  const moving = recordUndo([old],[move])!;
  assert.equal(undoTaskChange(moving.token)[0].listId, 'inbox');
  clearUndo(); closeDatabase();
});

test('没有待迁移内容时启动不会重写数据库文件', async () => {
  await initDatabase(dataPath); closeDatabase();
  const file = path.join(dataPath, 'ticklike.db');
  const before = fs.statSync(file).mtimeMs;
  await initDatabase(dataPath);
  assert.equal(fs.statSync(file).mtimeMs, before);
  closeDatabase();
});


test('附件导入失败完整回滚任务、标签及文件，保留源文件以便重试', async () => {
  await initDatabase(dataPath);
  const source = path.join(dataPath, 'audit-source.txt'); fs.writeFileSync(source, '附件内容');
  const tag = tagRepo.create('audit-tag');
  const count = taskRepo.findAll().length;
  const directory = path.join(dataPath, 'attachments');
  const before = fs.existsSync(directory) ? fs.readdirSync(directory).sort() : [];
  const attachments = [{ sourcePath: source, name: 'source.txt' }, { sourcePath: source + '.missing', name: 'missing.txt' }];
  assert.throws(() => taskRepo.create({ title: '不能部分创建', listId: 'inbox', tags: [tag.id], attachments }));
  assert.equal(taskRepo.findAll().length, count);
  assert.deepEqual(fs.readdirSync(directory).sort(), before);
  assert.ok(fs.existsSync(source));
  assert.throws(() => taskRepo.create({ title: '坏标签', listId: 'inbox', tags: ['missing'] }));
  assert.equal(taskRepo.findAll().length, count);
  const created = taskRepo.create({ title: '附件重试成功', listId: 'inbox', tags: [tag.id], attachments: attachments.slice(0, 1) });
  assert.equal(created.attachments?.length, 1); assert.equal(created.tags?.[0].id, tag.id);
  closeDatabase();
});

test('磁盘保存失败不关闭内存数据库，外键持续生效且重试后可重启读取', async () => {
  await initDatabase(dataPath); flushDatabase();
  const created = taskRepo.create({ title: '等待落盘', listId: 'inbox' });
  const rename = fs.renameSync;
  fs.renameSync = (() => { throw new Error('Injected disk write failure'); }) as typeof fs.renameSync;
  try {
    assert.throws(flushDatabase, /Injected/);
    assert.equal(getSaveStatus().pending, true); assert.ok(getSaveStatus().error);
    assert.equal(dbGet('PRAGMA foreign_keys').foreign_keys, 1);
    assert.throws(closeDatabase, /Injected/);
    assert.equal(taskRepo.findById(created.id)?.title, '等待落盘');
  } finally { fs.renameSync = rename; }
  flushDatabase(); assert.deepEqual(getSaveStatus(), { pending: false, error: null });
  closeDatabase(); await initDatabase(dataPath); assert.ok(taskRepo.findById(created.id)); closeDatabase();
});

test('无效任务字段不会污染数据库，重复完成不改写历史完成时间', async () => {
  await initDatabase(dataPath);
  const created = taskRepo.create({ title: '字段检查', listId: 'inbox' });
  for (const data of [{ title: ' ' }, { status: 'bad' }, { dueDate: 'invalid' }, { priority: 99 }, { listId: 'missing' }]) {
    assert.throws(() => taskRepo.update(created.id, data as any));
  }
  const timestamp = '2024-01-01T01:00:00Z';
  taskRepo.update(created.id, { status: 'done', restoreCompletedAt: timestamp });
  assert.equal(taskRepo.update(created.id, { status: 'done' }).completedAt, timestamp);
  closeDatabase();
});

test('专注计时按实际经过时间更新，暂停不计时，延迟唤醒只完成一轮', () => {
  const clock = Date.now; let now = 100000;
  Date.now = () => now;
  try {
    const store = usePomodoroStore;
    store.getState().reset(); store.getState().updateSettings({ workDuration: 1, autoStartBreaks: false });
    store.getState().start(); now += 17500; store.getState().tick();
    assert.equal(store.getState().timeRemaining, 43);
    store.getState().pause(); now += 3600000; store.getState().tick();
    assert.equal(store.getState().timeRemaining, 43);
    store.getState().resume(); now += 43000; store.getState().tick();
    assert.equal(store.getState().completedPomodoros, 1); assert.equal(store.getState().totalWorkTime, 60);
    store.getState().tick(); assert.equal(store.getState().completedPomodoros, 1);
    store.getState().reset(); store.getState().start(); store.getState().updateSettings({ workDuration: 5 });
    now += 3600000; store.getState().tick();
    assert.equal(store.getState().completedPomodoros, 2); assert.equal(store.getState().totalWorkTime, 120);
    store.setState({ lastResetDate: 'yesterday', todayPomodoros: 9 }); store.getState().tick();
    assert.equal(store.getState().todayPomodoros, 0);
    store.getState().updateSettings({ workDuration: 0, longBreakInterval: NaN });
    assert.equal(store.getState().settings.workDuration, 1); assert.equal(store.getState().settings.longBreakInterval, 4);
  } finally { Date.now = clock; usePomodoroStore.getState().reset(); }
});


test('永久删除遇到磁盘失败保留任务和附件，重试后才移除文件', async () => {
  await initDatabase(dataPath);
  const source = path.join(dataPath, 'purge-audit.txt'); fs.writeFileSync(source, '不能丢失');
  const created = taskRepo.create({ title: '删除落盘保护', listId: 'inbox', attachments: [{ sourcePath: source, name: 'audit.txt' }] });
  taskRepo.trash([created.id]); flushDatabase();
  const sync = fs.fsyncSync;
  fs.fsyncSync = (() => { throw new Error('Injected delete persistence failure'); }) as typeof fs.fsyncSync;
  try {
    assert.throws(() => taskRepo.purge([created.id]));
    assert.ok(taskRepo.findTrash().some(task => task.id === created.id));
    assert.ok(fs.existsSync(created.attachments![0].filePath));
  } finally { fs.fsyncSync = sync; }
  taskRepo.purge([created.id]);
  assert.equal(fs.existsSync(created.attachments![0].filePath), false);
  closeDatabase(); await initDatabase(dataPath); assert.equal(taskRepo.findTrash().some(task => task.id === created.id), false); closeDatabase();
});

test('IPC 模糊参数与严格日期校验拒绝非法值', () => {
  const bad = [null, 1, true, [], {}, '', ' '.repeat(4)];
  for (const value of bad) assert.throws(() => validateIpcArgs('tasks:update', [value, { title: 'ok' }]));
  for (const value of [null, [], 0, { title: '' }, { priority: 4 }, { dueDate: '2026-02-30' }, { plannedDate:'2026-13-01' }, { title:'ok', deletedAt:'now' }]) {
    assert.throws(() => validateIpcArgs('tasks:create', [value]));
  }
  for (const date of ['2026-02-30','2026-09-09T25:00:00Z','2026-09-09T12:61:00Z','2026-09-09T12:00:00+14:30',42]) assert.throws(() => normalizeTimestamp(date));
  assert.equal(normalizeTimestamp('2026-09-09T12:00:00+08:00'),'2026-09-09T04:00:00.000Z');
  assert.throws(() => validateIpcArgs('reminders:create', [{taskId:'valid',remindAt:null}]));
  for (const channel of Object.values(IPC_CHANNELS)) assert.throws(() => validateIpcArgs(channel, Array(8).fill({})));
});

test('附件清理保留引用文件，锁定失败可再次清理', async () => {
  await initDatabase(dataPath);
  const source = path.join(dataPath,'cleanup-source.txt'); fs.writeFileSync(source,'正在使用');
  const created = taskRepo.create({title:'清理保护',listId:'inbox',attachments:[{sourcePath:source,name:'使用中.txt'}]});
  const unused = path.join(dataPath,'attachments','unused-audit.txt');fs.writeFileSync(unused,'孤立');
  assert.ok((await scanUnusedAttachments()).files >= 1);
  const unlink = fs.promises.unlink;
  fs.promises.unlink = async file => { if (String(file) === unused) throw new Error('EBUSY'); return unlink(file); };
  try { assert.ok((await cleanupUnusedAttachments()).failed >= 1); } finally { fs.promises.unlink = unlink; }
  assert.ok(fs.existsSync(unused)); await cleanupUnusedAttachments();
  assert.equal(fs.existsSync(unused),false);assert.ok(fs.existsSync(created.attachments![0].filePath));closeDatabase();
});


test('草稿存储失败保留内存输入，恢复空间后可再次保存，丢弃损坏条目', () => {
  const key = 'audit-drafts';
  localStorage.setItem(key, JSON.stringify([['broken', { title: 12 }], ['valid', { title: '保留' }]]));
  const drafts = createDraftMap<{title:string}>(key, value => typeof value.title === 'string');
  assert.equal(drafts.has('broken'), false); assert.equal(drafts.get('valid')?.title, '保留');
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try { drafts.set('task', {title:'不能丢失'}); assert.equal(drafts.get('task')?.title,'不能丢失'); assert.ok(drafts.persistenceError); }
  finally { localStorage.setItem = set; }
  drafts.set('task', {title:'重试成功'}); assert.equal(drafts.persistenceError,'');
  assert.equal(createDraftMap<{title:string}>(key).get('task')?.title,'重试成功');
  drafts.delete('task'); assert.equal(createDraftMap(key).has('task'), false);
});

test('前置任务防止循环、风险确认后看板推进，流程范围包含前后节点', async () => {
  await initDatabase(dataPath);
  const first = taskRepo.create({ title:'设计链条前置', listId:'inbox', estimatedMinutes:45 });
  const second = taskRepo.create({ title:'设计链条后续', listId:'inbox', predecessorId:first.id, estimatedMinutes:30 });
  assert.equal(second.predecessorId,first.id);
  assert.throws(() => taskRepo.update(first.id,{predecessorId:second.id}), /循环/);
  assert.throws(() => moveOnBoard(second.id,'doing',null), /前置/);
  const risk=dependencyRisk([second.id],{status:'todo',workflowStage:'doing'});
  assert.equal(risk.warnings.length,1);
  moveOnBoard(second.id,'doing',null,risk.token);
  assert.equal(taskRepo.findById(second.id)?.workflowStage,'doing');
  assert.ok(taskFlow({rootId:second.id}).tasks.some(t=>t.id===first.id));
  taskRepo.update(first.id,{status:'done'});
  moveOnBoard(second.id,'review',null);
  assert.equal(taskRepo.findById(second.id)?.workflowStage,'review');
  closeDatabase();
});

test('事件统计按指定时区归属；格式化导出补齐前置并保留预计分钟', async () => {
  await initDatabase(dataPath);
  const first=taskRepo.create({title:'导出链条前置',listId:'inbox',estimatedMinutes:20});
  const child=taskRepo.create({title:'导出链条后续',listId:'inbox',predecessorId:first.id,estimatedMinutes:60});
  taskRepo.update(first.id,{status:'done'});
  const day=new Date().toISOString().slice(0,10);
  const stats=queryStatistics({mode:'day',date:day,timeZone:'UTC'},new Date(Date.now()+1000));
  assert.ok(stats.tasks.created.some(t=>t.id===child.id));
  assert.ok(stats.tasks.completed.some(t=>t.id===first.id));
  const output=JSON.parse((await buildTaskExport({ids:[child.id],includeAttachments:false},'test','UTC')).json);
  assert.equal(output.format,'DoListTodo');assert.equal(output.scope.includedPredecessorCount,1);
  assert.deepEqual(output.tasks.map((t:any)=>t.id),[first.id,child.id].sort());
  assert.equal(output.tasks.find((t:any)=>t.id===child.id).estimatedMinutes,60);
  assert.equal(output.tasks.find((t:any)=>t.id===child.id).listId,null);
  assert.equal(dayStart('2026-03-08','America/New_York'),Date.parse('2026-03-08T05:00:00Z'));
  assert.equal(dayStart('2026-03-09','America/New_York')-dayStart('2026-03-08','America/New_York'),23*3600000);
  assert.deepEqual(periodDays('week','2026-01-01'),{from:'2025-12-29',to:'2026-01-05'});
  closeDatabase();
});
test('恢复没有历史元数据的旧快照后立即建立基线', async () => {
  await initDatabase(dataPath);
  const original=taskRepo.create({title:'旧备份任务',listId:'inbox'});
  const SQL=await initSqlJs();
  const snapshot=new SQL.Database(exportDatabaseSnapshot());
  snapshot.run("DELETE FROM app_metadata WHERE key IN ('historyAvailableFrom','focusAvailableFrom'); DELETE FROM task_events;");
  const bytes=snapshot.export(); snapshot.close();
  replaceDatabaseSnapshot(bytes);
  assert.ok(dbGet("SELECT value FROM app_metadata WHERE key='historyAvailableFrom'")?.value);
  assert.ok(dbGet("SELECT seq FROM task_events WHERE task_id=? AND kind='baseline'",[original.id])?.seq);
  closeDatabase(); await initDatabase(dataPath);
  assert.ok(dbGet("SELECT seq FROM task_events WHERE task_id=? AND kind='baseline'",[original.id])?.seq);
  closeDatabase();
});

test('前天小结使用最新状态、13至15点预计区间、跨午夜裁剪与真实专注暂停', async () => {
  await initDatabase(dataPath);
  const project=listRepo.create({name:'昨日区间测试',groupId:'default-group'});
  const complete=taskRepo.create({title:'两小时任务',listId:project.id,estimatedMinutes:120,plannedDate:'2026-09-08'});
  const pending=taskRepo.create({title:'昨天未完成今天才完成',listId:project.id,plannedDate:'2026-09-08',estimatedMinutes:90,workStartedAt:'2026-09-08T01:00:00Z',workEndedAt:'2026-09-08T01:30:00Z'});
  const midnight=taskRepo.create({title:'跨午夜任务',listId:project.id,estimatedMinutes:120,plannedDate:'2026-09-08'});
  const future=taskRepo.create({title:'明天的任务',listId:project.id,plannedDate:'2026-09-10'});
  for(const item of [complete,pending,midnight,future]) {
    dbRun('DELETE FROM task_events WHERE task_id=?',[item.id]);
    const snapshot={...snapshotTask(item.id)!,createdAt:'2026-09-07T01:00:00.000Z'};
    dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json) VALUES (?,?,?,?)',[item.id,'2026-09-07T01:00:00.000Z','created',JSON.stringify(snapshot)]);
    if(item.id===complete.id||item.id===midnight.id) {
      const end=item.id===complete.id?'2026-09-08T07:00:00.000Z':'2026-09-07T16:30:00.000Z';
      const done={...snapshot,status:'done',completedAt:end};
      dbRun('UPDATE tasks SET status=?,completed_at=? WHERE id=?',['done',end,item.id]);
      dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)',[item.id,end,'done',JSON.stringify(done),JSON.stringify(done)]);
    }
    if(item.id===pending.id) {
      const done={...snapshot,status:'done',completedAt:'2026-09-09T01:00:00.000Z'};
      dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)',[item.id,done.completedAt,'done',JSON.stringify(done),JSON.stringify(done)]);
    }
  }
  const noFocus=queryStatistics({mode:'day',date:'2026-09-08',timeZone:'Asia/Shanghai',listId:project.id},new Date('2026-09-10T04:00:00Z'));
  assert.equal(noFocus.daily.estimatedSeconds,270*60);
  assert.equal(noFocus.daily.pomodoroSeconds,0);
  assert.equal(noFocus.daily.totalSeconds,270*60);
  dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES (?,?,?,?,'finished')",['review-focus',complete.id,'2026-09-08T04:00:00.000Z',1500]);
  for(const [index,from,to] of [[0,'2026-09-08T04:00:00.000Z','2026-09-08T04:25:00.000Z'],[1,'2026-09-08T06:00:00.000Z','2026-09-08T06:25:00.000Z'],[2,'2026-09-08T15:50:00.000Z','2026-09-08T16:10:00.000Z']] as const)
    dbRun('INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at) VALUES (?,?,?,?,?)',['review-focus-'+index,'review-focus',from,to,to]);
  dbRun("UPDATE app_metadata SET value='2026-09-01T00:00:00Z' WHERE key IN ('historyAvailableFrom','focusAvailableFrom')");
  const result=queryStatistics({mode:'day',date:'2026-09-08',timeZone:'Asia/Shanghai',listId:project.id},new Date('2026-09-10T04:00:00Z'));
  assert.equal(result.completed,2);assert.equal(result.daily.unfinished.length,1);assert.equal(result.daily.unfinished[0].id,pending.id);assert.equal(result.daily.rate,2/3);
  const block=result.daily.activities.find(a=>a.id==='task:'+complete.id)!;
  assert.equal(block.start,'2026-09-08T05:00:00.000Z');assert.equal(block.end,'2026-09-08T07:00:00.000Z');
  assert.equal(result.daily.activities.find(a=>a.id==='task:'+midnight.id)?.start,'2026-09-07T16:00:00.000Z');
  assert.equal(result.focusSeconds,3600);assert.equal(result.daily.activities.filter(a=>a.kind==='focus').length,3);
  assert.equal(result.daily.estimatedSeconds,270*60);
  assert.equal(result.daily.pomodoroSeconds,3600);
  assert.equal(result.daily.totalSeconds,330*60);
  assert.ok(result.daily.activities.every(a=>a.start>='2026-09-07T16:00:00.000Z'&&a.end<='2026-09-08T16:00:00.000Z'));
  assert.equal(result.tasks.completed[0].listName,'昨日区间测试');assert.ok(result.tasks.completed[0].groupName);
  // Recent seven days must follow edits without storing a frozen snapshot.
  taskRepo.update(complete.id,{title:'完成后改名'});
  taskRepo.update(pending.id,{title:'未完成任务改名'});
  taskRepo.update(midnight.id,{title:'跨午夜任务改名'});
  const renamed=queryStatistics(result.query,new Date('2026-09-10T04:00:00Z'));
  assert.equal(renamed.tasks.completed.find(t=>t.id===complete.id)?.title,'完成后改名');
  assert.equal(renamed.daily.totalSeconds,result.daily.totalSeconds);
  for(const mode of ['week','month'] as const){
    const mixed=queryStatistics({...result.query,mode,date:'2026-09-09'},new Date('2026-09-10T04:00:00Z'));
    assert.equal(mixed.tasks.completed.find(t=>t.id===complete.id)?.title,'完成后改名');
    assert.equal(mixed.trends.find(t=>t.key==='2026-09-08')?.completed,2);
  }
  closeDatabase();
});

test('任务标签支持多选、去重、原子失败、清空及重启保留',async()=>{
  await initDatabase(dataPath);
  const one=tagRepo.create('学习类别','#245CA8'),two=tagRepo.create('文档类别','#168575');
  const item=taskRepo.create({title:'多标签任务',listId:'inbox',tags:[one.id,two.id]});
  assert.equal(item.tags?.length,2);
  validateIpcArgs('tasks:update',[item.id,{tags:[two.id]}]);
  validateIpcArgs('feature:dependencyRisk',[[item.id],{status:'done',tags:[two.id]}]);
  assert.throws(()=>taskRepo.update(item.id,{title:'不能保存',tags:['missing']}));
  assert.equal(taskRepo.findById(item.id)?.title,'多标签任务');
  taskRepo.update(item.id,{tags:[two.id,two.id]});
  closeDatabase();await initDatabase(dataPath);
  assert.deepEqual(taskRepo.findById(item.id)?.tags?.map(t=>t.id),[two.id]);
  taskRepo.update(item.id,{tags:[]});assert.equal(taskRepo.findById(item.id)?.tags?.length,0);
  closeDatabase();
});

test('四列看板兼容旧待验收；时间线仅使用已完成任务的完整完成时间',()=>{
  const groups=groupBoardTasks([task({id:'doing',workflowStage:'doing'}),task({id:'legacy',workflowStage:'review'}),task({id:'pending'}),task({id:'done',status:'done'}),task({id:'cancel',status:'canceled'})],'');
  assert.equal(Object.keys(groups).length,4);assert.deepEqual(groups.doing.map(t=>t.id),['doing','legacy']);
  assert.equal(groups.todo.length,1);assert.equal(groups.done.length,1);assert.equal(groups.canceled.length,1);
  assert.equal(getTimelineEntry(task({plannedDate:'2026-09-08',dueDate:'2026-09-08T15:00:00Z'})),null);
  assert.equal(getTimelineEntry(task({status:'done',completedAt:'2026-09-08T07:00:00Z'}))?.sortTime,Date.parse('2026-09-08T07:00:00Z'));
  assert.equal(getTimelineEntry(task({status:'canceled',completedAt:'2026-09-08T07:00:00Z'})),null);
});

test('时间线已完成任务优先按截止时间，没有截止时间才按点击完成的时间',()=>{
  const withDue=getTimelineEntry(task({status:'done',completedAt:'2026-09-08T07:00:00Z',dueDate:'2026-09-09T15:00:00Z'}));
  assert.equal(withDue?.sortTime,Date.parse('2026-09-09T15:00:00Z'));
  assert.equal(withDue?.type,'due');
  const withoutDue=getTimelineEntry(task({status:'done',completedAt:'2026-09-08T07:00:00Z'}));
  assert.equal(withoutDue?.sortTime,Date.parse('2026-09-08T07:00:00Z'));
  assert.equal(withoutDue?.type,'completed');
  const invalidDue=getTimelineEntry(task({status:'done',completedAt:'2026-09-08T07:00:00Z',dueDate:'invalid'}));
  assert.equal(invalidDue?.sortTime,Date.parse('2026-09-08T07:00:00Z'));
  assert.equal(invalidDue?.type,'completed');
});

test('历史小结只计入有计划或截止日期的未完成任务，保留仅截止日期任务且不改变看板口径', async () => {
  await initDatabase(dataPath);
  const project = listRepo.create({ name: '小结日期口径回归', groupId: 'default-group' });
  const completed = taskRepo.create({ title: '昨日完成', listId: project.id, estimatedMinutes: 10 });
  const planned = taskRepo.create({ title: '昨天计划', listId: project.id, plannedDate: '2026-09-08', estimatedMinutes: 20 });
  const dueOnly = taskRepo.create({ title: '只有截止日期', listId: project.id, dueDate: '2026-09-08T10:00:00Z', estimatedMinutes: 30 });
  const unscheduled = taskRepo.create({ title: '没有任何日期', listId: project.id, estimatedMinutes: 600 });
  const future = taskRepo.create({ title: '未来计划', listId: project.id, plannedDate: '2026-09-10', estimatedMinutes: 90 });
  for (const task of [completed, planned, dueOnly, unscheduled, future]) {
    dbRun('DELETE FROM task_events WHERE task_id=?', [task.id]);
    const snapshot = { ...snapshotTask(task.id)!, createdAt: '2026-09-07T01:00:00.000Z' };
    dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json) VALUES (?,?,?,?)', [task.id, snapshot.createdAt, 'created', JSON.stringify(snapshot)]);
    if (task.id === completed.id) {
      const done = { ...snapshot, status: 'done', completedAt: '2026-09-08T07:00:00.000Z' };
      dbRun('UPDATE tasks SET status=?,completed_at=? WHERE id=?',['done',done.completedAt,task.id]);
      dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)', [task.id, done.completedAt, 'done', JSON.stringify(done), JSON.stringify(done)]);
    }
  }
  dbRun("UPDATE app_metadata SET value='2026-09-01T00:00:00Z' WHERE key IN ('historyAvailableFrom','focusAvailableFrom')");
  const result = queryStatistics({ mode: 'day', date: '2026-09-08', timeZone: 'Asia/Shanghai', listId: project.id }, new Date('2026-09-10T04:00:00Z'));
  assert.deepEqual(result.daily.unfinished.map(task => task.id).sort(), [planned.id, dueOnly.id].sort());
  assert.ok(!result.daily.unfinished.some(task => task.id === unscheduled.id));
  assert.ok(result.daily.unfinished.some(task => task.id === dueOnly.id));
  assert.equal(result.daily.rate, 1 / 3);
  assert.equal(result.daily.estimatedSeconds, 60 * 60);
  assert.equal(result.daily.totalSeconds, 60 * 60);
  assert.deepEqual(result.board.unfinished.map(task => task.id).sort(), [planned.id, dueOnly.id].sort());
  assert.equal(result.board.estimatedSeconds, 60 * 60);
  assert.equal(result.completed, 1);
  assert.equal(result.dueOpen, 1);
  assert.equal(result.overdue, 0);
  assert.equal(result.rate, 1);
  closeDatabase();
});

test('七天边界：最近七天不落快照，旧日冻结且重启保留，按周重算全部筛选', async () => {
  await initDatabase(dataPath);
  const project=listRepo.create({name:'滚动七天快照专项'}),other=listRepo.create({name:'快照移入项目'});
  const tag=tagRepo.create('快照新标签');
  const old=taskRepo.create({title:'旧日原名',listId:project.id,estimatedMinutes:10});
  const recent=taskRepo.create({title:'边界实时',listId:project.id,estimatedMinutes:20});
  taskRepo.update(old.id,{status:'done',restoreCompletedAt:'2026-11-02T10:00:00Z'});
  taskRepo.update(recent.id,{status:'done',restoreCompletedAt:'2026-11-04T10:00:00Z'});
  const clock=new Date('2026-11-10T12:00:00Z');
  const base={mode:'day' as const,date:'2026-11-02',timeZone:'UTC',listId:project.id};
  assert.equal(queryStatistics(base,clock).tasks.completed[0].title,'旧日原名');
  const recentQuery={...base,date:'2026-11-04'};
  assert.equal(queryStatistics(recentQuery,clock).completed,1);
  assert.equal(dbGet("SELECT 1 FROM statistics_snapshots WHERE local_day='2026-11-04' AND time_zone='UTC'"),null);
  taskRepo.update(recent.id,{title:'边界更新'});
  assert.equal(queryStatistics(recentQuery,clock).tasks.completed[0].title,'边界更新');
  taskRepo.update(old.id,{title:'旧日修改',listId:other.id,tags:[tag.id],priority:3,estimatedMinutes:45});
  assert.equal(queryStatistics(base,clock).tasks.completed[0].title,'旧日原名');
  assert.equal(queryStatistics({...base,listId:other.id},clock).completed,0);
  closeDatabase();await initDatabase(dataPath);
  assert.equal(queryStatistics(base,clock).tasks.completed[0].title,'旧日原名');
  // Refresh initiated under one filter updates the unfiltered facts for all filters.
  refreshStatisticsSnapshots({...base,mode:'week',listId:other.id,tagId:tag.id,priority:3},clock);
  assert.equal(queryStatistics(base,clock).completed,0);
  const refreshed=queryStatistics({...base,listId:other.id,tagId:tag.id,priority:3},clock);
  assert.equal(refreshed.tasks.completed[0].title,'旧日修改');
  assert.equal(refreshed.daily.estimatedSeconds,45*60);
  const before=dbGet("SELECT facts_json FROM statistics_snapshots WHERE local_day='2026-11-02' AND time_zone='UTC'").facts_json;
  taskRepo.update(old.id,{estimatedMinutes:60});
  const unlock=lockDatabaseWrites();
  try { assert.throws(()=>refreshStatisticsSnapshots({...base,mode:'week'},clock)); }
  finally { unlock(); }
  assert.equal(dbGet("SELECT facts_json FROM statistics_snapshots WHERE local_day='2026-11-02' AND time_zone='UTC'").facts_json,before);
  const sync=fs.fsyncSync;
  fs.fsyncSync=(()=>{throw new Error('snapshot journal write failure');}) as typeof fs.fsyncSync;
  try { assert.throws(()=>refreshStatisticsSnapshots({...base,mode:'week'},clock),/snapshot journal write failure/); }
  finally { fs.fsyncSync=sync; }
  assert.equal(dbGet("SELECT facts_json FROM statistics_snapshots WHERE local_day='2026-11-02' AND time_zone='UTC'").facts_json,before);
  const month=refreshStatisticsSnapshots({...base,mode:'month'},clock);
  assert.equal(month.snapshot?.liveFrom,'2026-11-04');
  assert.ok(!month.snapshot?.frozenDays.includes('2026-11-04'));
  assert.equal(queryStatistics({...base,listId:other.id},clock).daily.estimatedSeconds,60*60);
  assert.throws(()=>refreshStatisticsSnapshots(base,clock));
  assert.throws(()=>refreshStatisticsSnapshots({...base,mode:'month',timeZone:'invalid/zone'},clock));
  closeDatabase();
});

test('月快照重算同步跨日移动与专注区间，周月复用相同日期事实，其他周期不受影响',async()=>{
  await initDatabase(dataPath);
  const project=listRepo.create({name:'月快照移动专项'});
  const item=taskRepo.create({title:'一月任务',listId:project.id,estimatedMinutes:30});
  taskRepo.update(item.id,{status:'done',restoreCompletedAt:'2026-01-10T12:00:00Z'});
  const clock=new Date('2026-03-10T12:00:00Z');
  const query={mode:'month' as const,date:'2026-01-10',timeZone:'UTC',listId:project.id};
  assert.equal(queryStatistics(query,clock).completed,1);
  queryStatistics({...query,date:'2026-02-10'},clock);
  const unrelated=dbGet("SELECT facts_json FROM statistics_snapshots WHERE local_day='2026-02-10' AND time_zone='UTC'").facts_json;
  taskRepo.update(item.id,{workEndedAt:'2026-01-12T12:00:00Z',estimatedMinutes:90});
  dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES (?,?,?,?,'finished')",['snapshot-focus',item.id,'2026-01-11T23:50:00Z',1500]);
  dbRun('INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at) VALUES (?,?,?,?,?)',['snapshot-focus-interval','snapshot-focus','2026-01-11T23:50:00Z','2026-01-12T00:10:00Z','2026-01-12T00:10:00Z']);
  assert.equal(queryStatistics(query,clock).trends.find(t=>t.key==='2026-01-10')?.completed,1);
  const refreshed=refreshStatisticsSnapshots(query,clock);
  assert.equal(refreshed.completed,1);assert.equal(refreshed.daily.estimatedSeconds,90*60);
  assert.equal(refreshed.trends.find(t=>t.key==='2026-01-10')?.completed,0);
  assert.equal(refreshed.trends.find(t=>t.key==='2026-01-12')?.completed,1);
  const day=(date:string)=>queryStatistics({...query,mode:'day',date},clock);
  assert.equal(day('2026-01-11').daily.pomodoroSeconds,600);
  assert.equal(day('2026-01-12').daily.pomodoroSeconds,600);
  assert.equal(queryStatistics({...query,mode:'week',date:'2026-01-12'},clock).completed,1);
  assert.equal(dbGet("SELECT facts_json FROM statistics_snapshots WHERE local_day='2026-02-10' AND time_zone='UTC'").facts_json,unrelated);
  taskRepo.trash([item.id]);assert.equal(queryStatistics(query,clock).completed,1);
  assert.equal(refreshStatisticsSnapshots(query,clock).completed,0);
  closeDatabase();
});
