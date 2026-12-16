import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { materializeDailyTasks } from '../src/main/db/repositories/task-repeat';
import { dbAll, dbGet, initDatabase, closeDatabase } from '../src/main/db/client';
import { queryStatistics } from '../src/main/services/statistics';
import { taskActivityInterval } from '../types/task-time';
import { emptyOverviewFilter, matchesOverviewFilter } from '../src/renderer/features/tasks/task-filters';
import { renameTaskFlow } from '../src/main/db/repositories/task-board';
import { buildFlowGraph } from '../src/shared/task-graph';
import { matchesFlow } from '../src/renderer/features/task-flow/flow-filters';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { DayActivityChart } from '../src/renderer/features/daily-review/DayActivityChart';
import { ReviewTasks } from '../src/renderer/features/daily-review/DailyReview';

test('每日任务独立生成、保留钟点与子任务、跳过离线旧日并保证重试幂等',async()=>{
  await initDatabase((globalThis as any).__TEST_DATA_PATH__);
  const project=listRepo.create({name:'每日生成专项'});
  const first=taskRepo.create({listId:project.id,title:'每日固定任务',plannedDate:'2030-01-01',repeatDaily:true,estimatedMinutes:30,
    dueDate:new Date(2030,0,1,10).toISOString(),workStartedAt:new Date(2030,0,1,9).toISOString(),workEndedAt:new Date(2030,0,1,10).toISOString(),
    subtasks:[{title:'固定步骤',isDone:true,sortOrder:0}]});
  assert.equal(first.repeatDaily,true);
  const id=materializeDailyTasks(new Date(2030,0,2,0,1)).find(id=>taskRepo.findById(id)?.repeatRuleId===first.repeatRuleId)!;
  assert.ok(id);const second=taskRepo.findById(id)!;
  assert.equal(second.status,'todo');assert.equal(second.plannedDate,'2030-01-02');assert.equal(second.subtasks?.[0].isDone,false);
  assert.equal(new Date(second.workStartedAt!).getHours(),9);assert.equal(new Date(second.dueDate!).getHours(),10);
  assert.equal(taskRepo.findById(first.id)?.status,'todo');
  materializeDailyTasks(new Date(2030,0,2,12));
  assert.equal(dbGet('SELECT COUNT(*) AS n FROM tasks WHERE repeat_rule_id=?',[first.repeatRuleId]).n,2);
  taskRepo.update(id,{status:'done',title:'更新后的固定任务'});
  materializeDailyTasks(new Date(2030,0,5,12));
  const third=dbAll('SELECT * FROM tasks WHERE repeat_rule_id=? ORDER BY occurrence_date DESC',[first.repeatRuleId])[0];
  assert.equal(third.title,'更新后的固定任务');assert.equal(third.status,'todo');assert.equal(third.planned_date,'2030-01-05');
  assert.equal(dbGet('SELECT COUNT(*) AS n FROM tasks WHERE repeat_rule_id=?',[first.repeatRuleId]).n,3);
  taskRepo.update(first.id,{repeatDaily:false});materializeDailyTasks(new Date(2030,0,6,12));
  assert.equal(taskRepo.findById(third.id)?.repeatDaily,false);
  assert.equal(dbGet('SELECT COUNT(*) AS n FROM tasks WHERE repeat_rule_id=?',[first.repeatRuleId]).n,3);
});

test('每日任务未来起始不提前生成，删除最近实例后停止生成',()=>{
  const first=taskRepo.create({listId:'inbox',title:'未来固定任务',plannedDate:'2031-12-31',repeatDaily:true});
  materializeDailyTasks(new Date(2031,11,30,12));
  assert.equal(dbGet('SELECT COUNT(*) AS n FROM tasks WHERE repeat_rule_id=?',[first.repeatRuleId]).n,1);
  taskRepo.delete(first.id);materializeDailyTasks(new Date(2032,0,1,12));
  assert.equal(dbGet('SELECT next_run_at FROM repeat_rules WHERE id=?',[first.repeatRuleId]).next_run_at,null);
});

test('任务分布优先完整区间，否则严格使用点击完成时刻加预计分钟',()=>{
  const task={status:'done',completedAt:'2030-02-01T18:00:00Z',dueDate:'2030-02-01T09:00:00Z',workEndedAt:'2030-02-01T10:00:00Z',estimatedMinutes:45};
  const inferred=taskActivityInterval(task)!;
  assert.equal(new Date(inferred.start).toISOString(),'2030-02-01T18:00:00.000Z');assert.equal(new Date(inferred.end).toISOString(),'2030-02-01T18:45:00.000Z');assert.equal(inferred.estimated,true);
  const explicit=taskActivityInterval({...task,workStartedAt:'2030-02-01T08:00:00Z'})!;
  assert.equal(new Date(explicit.start).toISOString(),'2030-02-01T08:00:00.000Z');assert.equal(explicit.estimated,false);
  assert.equal(taskActivityInterval({...task,status:'todo'}),null);
  assert.deepEqual(taskActivityInterval({...task,estimatedMinutes:null}),{start:Date.parse(task.completedAt),end:Date.parse(task.completedAt),estimated:false});
  assert.ok(taskActivityInterval({...task,status:'todo',startDate:'2030-02-01T08:00:00Z'}));
});

test('计划时间分布包含未完成显式区间，完成推算不采用截止时间，跨午夜裁切',()=>{
  const project=listRepo.create({name:'时间分布专项'}),day='2030-03-02';
  const pending=taskRepo.create({listId:project.id,title:'有区间未完成',plannedDate:day,workStartedAt:day+'T08:00:00Z',workEndedAt:day+'T09:00:00Z'});
  const inferred=taskRepo.create({listId:project.id,title:'按点击时刻推算',plannedDate:day,estimatedMinutes:60,dueDate:day+'T09:00:00Z'});
  taskRepo.update(inferred.id,{status:'done',restoreCompletedAt:day+'T00:30:00Z'});
  const legacy=taskRepo.create({listId:project.id,title:'开始至截止区间',plannedDate:day,startDate:day+'T10:00:00Z',dueDate:day+'T11:00:00Z'});
  const result=queryStatistics({basis:'plan',mode:'day',date:day,timeZone:'UTC',listId:project.id},new Date(day+'T23:00:00Z'));
  const activity=result.daily.activities.find(a=>a.taskId===inferred.id)!;
  assert.equal(activity.start,day+'T00:30:00.000Z');assert.equal(activity.end,day+'T01:30:00.000Z');
  assert.ok(result.daily.activities.some(a=>a.taskId===pending.id));assert.ok(result.daily.activities.some(a=>a.taskId===legacy.id));
});

test('组合筛选按项目集、项目、时间、优先级、状态和关键词取交集',()=>{
  const project=listRepo.create({name:'筛选专项',groupId:'default-group'}),lists=listRepo.findAll();
  const task=taskRepo.create({listId:project.id,title:'项目报告',priority:3,plannedDate:'2030-12-31'});
  const filter={...emptyOverviewFilter,groupId:'default-group',listId:project.id,priority:'3',status:'todo',search:'报告',from:'2030-12-31',to:'2030-12-31'};
  assert.equal(matchesOverviewFilter(task,filter,lists),true);
  for(const patch of [{priority:'2'},{listId:'inbox'},{status:'done'},{search:'不存在'},{to:'2030-12-30'},{timeField:'completedAt' as const}])assert.equal(matchesOverviewFilter(task,{...filter,...patch},lists),false);
});

test('流程名称独立保存、命名覆盖整个连通分量，搜索包含匹配并保留范围上下文',async()=>{
  const list=listRepo.create({name:'流程名称专项'});
  const first=taskRepo.create({listId:list.id,title:'流程开始任务',plannedDate:'2030-06-01'});
  const second=taskRepo.create({listId:list.id,title:'流程结束任务',plannedDate:'2030-06-12',predecessorIds:[first.id]});
  renameTaskFlow(second.id,'  Release_100% 评审流程  ');
  const tasks=[taskRepo.findById(first.id)!,taskRepo.findById(second.id)!];
  assert.ok(tasks.every(task=>task.flowName==='Release_100% 评审流程'));
  assert.equal(tasks[0].title,'流程开始任务');
  const chain=buildFlowGraph(tasks).chains[0];
  assert.equal(chain.name,'Release_100% 评审流程');
  assert.equal(matchesFlow(chain,'release_100%','2030-06-12','2030-06-12'),true);
  assert.equal(matchesFlow(chain,'评审','2030-06-02','2030-06-11'),false);
  assert.equal(matchesFlow(chain,'评审','','2030-06-01'),true);
  assert.equal(matchesFlow(chain,'评审','2030-06-13',''),false);
  assert.equal(matchesFlow(chain,'%','',''),true);
  assert.equal(matchesFlow(chain,'流程开始任务','',''),false);
  assert.equal(matchesFlow(chain,'','2030-07-01','2030-06-01'),false);
  assert.throws(()=>renameTaskFlow(first.id,'  '));assert.throws(()=>renameTaskFlow(first.id,'a'.repeat(201)));
  const third=taskRepo.create({listId:list.id,title:'新增步骤',predecessorIds:[second.id]});
  assert.equal(third.flowName,chain.name);
  closeDatabase();await initDatabase((globalThis as any).__TEST_DATA_PATH__);
  assert.equal(taskRepo.findById(first.id)?.flowName,'Release_100% 评审流程');
});

test('十分钟网格始终渲染短时段名称和起止，完成列表 09:50+30=10:20',()=>{
  const stamp=new Date(2030,5,1,9,50).toISOString();
  const interval=taskActivityInterval({status:'done',completedAt:stamp,estimatedMinutes:30})!;
  const end=new Date(interval.end).toISOString();
  const chart=renderToStaticMarkup(createElement(DayActivityChart,{activities:[{id:'short',taskId:'test',title:'新闻阅读',kind:'task',start:stamp,end,estimated:true}],day:'2030-06-01',onOpen:()=>{}}));
  assert.equal((chart.match(/data-minute=/g)??[]).length,145);
  assert.ok(chart.includes('09:50–10:20'));assert.ok(chart.includes('activity-label task'));assert.ok(chart.includes('新闻阅读'));assert.ok(!chart.includes('240px'));
  const list=renderToStaticMarkup(createElement(ReviewTasks,{title:'已完成',timeline:true,onOpen:()=>{},items:[{id:'test',title:'新闻阅读',status:'done',currentStatus:'done',listId:'inbox',listName:'无项目',groupName:'未分组',plannedDate:'2030-06-01',completedAt:stamp,estimatedMinutes:30,dueDate:null,taskSeconds:1800,focusSeconds:0,totalSeconds:1800}]}));
  assert.ok(list.includes('09:50'));assert.ok(list.includes('10:20'));assert.equal((list.match(/<time /g)??[]).length,2);
  const cross=taskActivityInterval({status:'done',completedAt:'2030-06-01T23:50:00Z',estimatedMinutes:30})!;
  assert.equal(new Date(cross.end).toISOString(),'2030-06-02T00:20:00.000Z');
});
