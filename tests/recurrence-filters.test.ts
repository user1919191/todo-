import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { materializeDailyTasks } from '../src/main/db/repositories/task-repeat';
import { dbAll, dbGet, initDatabase } from '../src/main/db/client';
import { queryStatistics } from '../src/main/services/statistics';
import { taskActivityInterval } from '../types/task-time';
import { emptyOverviewFilter, flowPeriodRange, matchesOverviewFilter } from '../src/renderer/features/tasks/task-filters';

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

test('任务分布优先完整区间，否则严格使用点击完成时刻减预计分钟',()=>{
  const task={status:'done',completedAt:'2030-02-01T18:00:00Z',dueDate:'2030-02-01T09:00:00Z',workEndedAt:'2030-02-01T10:00:00Z',estimatedMinutes:45};
  const inferred=taskActivityInterval(task)!;
  assert.equal(new Date(inferred.start).toISOString(),'2030-02-01T17:15:00.000Z');assert.equal(inferred.estimated,true);
  const explicit=taskActivityInterval({...task,workStartedAt:'2030-02-01T08:00:00Z'})!;
  assert.equal(new Date(explicit.start).toISOString(),'2030-02-01T08:00:00.000Z');assert.equal(explicit.estimated,false);
  assert.equal(taskActivityInterval({...task,status:'todo'}),null);
  assert.equal(taskActivityInterval({...task,estimatedMinutes:null}),null);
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
  assert.equal(activity.start,day+'T00:00:00.000Z');assert.equal(activity.end,day+'T00:30:00.000Z');
  assert.ok(result.daily.activities.some(a=>a.taskId===pending.id));assert.ok(result.daily.activities.some(a=>a.taskId===legacy.id));
});

test('组合筛选按项目集、项目、时间、优先级、状态和关键词取交集，周月年包含边界',()=>{
  const project=listRepo.create({name:'筛选专项',groupId:'default-group'}),lists=listRepo.findAll();
  const task=taskRepo.create({listId:project.id,title:'项目报告',priority:3,plannedDate:'2030-12-31'});
  const filter={...emptyOverviewFilter,groupId:'default-group',listId:project.id,priority:'3',status:'todo',search:'报告',from:'2030-12-31',to:'2030-12-31'};
  assert.equal(matchesOverviewFilter(task,filter,lists),true);
  for(const patch of [{priority:'2'},{listId:'inbox'},{status:'done'},{search:'不存在'},{to:'2030-12-30'},{timeField:'completedAt' as const}])assert.equal(matchesOverviewFilter(task,{...filter,...patch},lists),false);
  assert.deepEqual(flowPeriodRange('week','2030-01-01'),{from:'2029-12-31',to:'2030-01-06'});
  assert.deepEqual(flowPeriodRange('month','2032-02-29'),{from:'2032-02-01',to:'2032-02-29'});
  assert.deepEqual(flowPeriodRange('year','2030-12-31'),{from:'2030-01-01',to:'2030-12-31'});
});
