import { mock } from 'node:test';
import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { projectGroupRepo } from '../src/main/db/repositories/project-groups.repo';
import { dbRun } from '../src/main/db/client';

export async function runFlowTimeUI(context: any) {
  // Keep the 09:10–09:40 focus fixture in the observed past at every run hour.
  // Only Date is mocked; UI polling and timeout timers keep running normally.
  const observation = new Date(); observation.setHours(20, 0, 0, 0);
  mock.timers.enable({ apis: ['Date'], now: observation });
  try { await runFlowTimeScenario(context); }
  finally { mock.timers.reset(); }
}

async function runFlowTimeScenario({window,evaluate,until,click,screenshot,pointerClick,outputs}:any) {
  const today=new Date().toLocaleDateString('sv-SE'),prev=new Date(today+'T12:00:00');prev.setDate(prev.getDate()-1);
  const yesterday=prev.toLocaleDateString('sv-SE'),at=(day:string,time:string)=>new Date(day+'T'+time+':00').toISOString();
  const group=projectGroupRepo.create({name:'流程时间验收'}),project=listRepo.create({name:'时间轴项目',groupId:group.id});
  const read=taskRepo.create({listId:project.id,title:'BestBlog-新闻阅读',plannedDate:today,estimatedMinutes:30});
  taskRepo.update(read.id,{status:'done',restoreCompletedAt:at(today,'09:50')});
  const next=taskRepo.create({listId:project.id,title:'新闻整理下一步',plannedDate:'2040-01-01',predecessorIds:[read.id]});
  taskRepo.create({listId:project.id,title:'下午设计',plannedDate:today,workStartedAt:at(today,'14:26'),workEndedAt:at(today,'18:44')});
  const prior=taskRepo.create({listId:project.id,title:'昨日新闻阅读',plannedDate:yesterday,estimatedMinutes:30});
  taskRepo.update(prior.id,{status:'done',restoreCompletedAt:at(yesterday,'09:50')});
  dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES ('flow-time-focus',?,?,1800,'finished')",[read.id,at(today,'09:10')]);
  dbRun("INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at) VALUES ('flow-time-interval','flow-time-focus',?,?,?)",[at(today,'09:10'),at(today,'09:40'),at(today,'09:40')]);
  window.setSize(1440,1000);window.webContents.reload();await until("document.body.textContent.includes('时间轴项目')");
  const value=async(selector:string,v:string)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing field');const proto=e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  await click('流程总览');await until("!!document.querySelector('.flow-chain-name')");
  assert.equal(await evaluate("!!document.querySelector('[aria-label=流程时间范围],[aria-label=流程定位日期],[aria-label=流程时间字段]')"),false);
  await click('修改流程名称：BestBlog-新闻阅读');await until("!!document.querySelector('.rename-dialog')");
  await value('.rename-dialog input','Morning_% 新闻流程');await click('保存名称');await until("!document.querySelector('.rename-dialog')");
  await value('[aria-label=搜索流程名称]','morning_%');await until("document.querySelectorAll('.flow-chain').length===1");
  assert.equal(taskRepo.findById(next.id)?.flowName,'Morning_% 新闻流程');
  await value('[aria-label=流程开始日期]',today);await value('[aria-label=流程结束日期]',today);
  assert.ok(await evaluate("document.querySelector('.flow-content').textContent.includes('新闻整理下一步')"));
  await screenshot('flow-names-range-light');
  await value('[aria-label=流程开始日期]','2045-01-01');await value('[aria-label=流程结束日期]','2045-12-31');await until("document.querySelector('.flow-content').textContent.includes('暂无任务链')");
  await click('清空筛选');
  await pointerClick('[aria-label="管理项目组：流程时间验收"]');await until("[...document.querySelectorAll('[role=menuitem]')].some(e=>e.textContent.trim()==='重命名项目集')");await evaluate("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==='重命名项目集').click()");await until("!!document.querySelector('.rename-dialog')");
  await value('.rename-dialog input','工作项目集');await click('保存名称');await until("!!document.querySelector('[aria-label=\"管理项目组：工作项目集\"]')");
  await pointerClick('[aria-label="管理项目：时间轴项目"]');await until("[...document.querySelectorAll('[role=menuitem]')].some(e=>e.textContent.trim()==='重命名项目')");await evaluate("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==='重命名项目').click()");await until("!!document.querySelector('.rename-dialog')");
  await value('.rename-dialog input','新闻与设计');await click('保存名称');await until("!!document.querySelector('[aria-label=\"管理项目：新闻与设计\"]')");
  await click('管理项目集');await until("!!document.querySelector('[aria-label=\"重命名项目：新闻与设计\"]')");
  await click('重命名项目：新闻与设计');await until("!!document.querySelector('.rename-dialog')");await value('.rename-dialog input','每日新闻与设计');await click('保存名称');
  await until("[...document.querySelectorAll('.pset-projects')].some(e=>e.textContent.includes('每日新闻与设计'))");await screenshot('project-rename-management');
  await click('事件统计');await until("!!document.querySelector('.stat-filterbar .stat-segmented')");
  assert.deepEqual(await evaluate("[...document.querySelector('.stat-filterbar .stat-segmented').querySelectorAll('button')].map(b=>b.textContent.trim())"),['周','月']);
  await click('今日看板');await until("!!document.querySelector('.today-board-review')");assert.equal(await evaluate("document.querySelector('.today-board-review').open"),false);
  await evaluate("document.querySelector('.today-board-review summary').click()");
  await until("!!document.querySelector('.activity-label')");
  assert.equal(await evaluate("document.querySelectorAll('.activity-axis [data-minute]').length"),145);
  assert.ok(await evaluate("[...document.querySelectorAll('.activity-label')].some(b=>b.textContent.includes('09:50–10:20')&&b.textContent.includes('BestBlog-新闻阅读'))"));
  assert.ok(await evaluate("[...document.querySelectorAll('.review-task-row')].some(r=>r.textContent.includes('BestBlog-新闻阅读')&&r.querySelectorAll('time').length===2&&r.querySelectorAll('time')[0].textContent.includes('09:50')&&r.querySelectorAll('time')[1].textContent.includes('10:20'))"));
  assert.ok(await evaluate("document.querySelectorAll('.activity-label').length===document.querySelectorAll('.activity-bar').length"));
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.activity-group')).minHeight==='0px'"));
  await evaluate("document.querySelector('.today-board-review').scrollIntoView({block:'start'})");await screenshot('task-time-ten-minute-light');
  await click('番茄专注');await until("document.querySelector('.activity-label.focus')?.textContent.includes('09:10–09:40')");await screenshot('focus-time-compact-light');
  await click('昨日小结');await until("document.querySelector('.activity-label')?.textContent.includes('09:50–10:20')");
  assert.ok(await evaluate("document.querySelector('.activity-group').getBoundingClientRect().height<100"));
  await evaluate("document.querySelector('.review-archive').scrollIntoView({block:'start'})");await screenshot('yesterday-single-task-compact');
  await click('设置');await until("!!document.querySelector('.settings-dialog')");await click('深色');await evaluate("document.querySelector('.settings-dialog button.absolute').click()");await screenshot('yesterday-time-dark');
  window.setSize(900,780);await click('流程总览');await until("document.querySelector('.flow-chain-title')?.textContent.includes('Morning_%')");await screenshot('flow-names-range-compact-dark');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  window.webContents.reload();await until("document.body.textContent.includes('每日新闻与设计')");await click('流程总览');await until("document.querySelector('.flow-chain-title')?.textContent.includes('Morning_%')");
  assert.equal(projectGroupRepo.findById(group.id)?.name,'工作项目集');assert.equal(listRepo.findById(project.id)?.name,'每日新闻与设计');
  outputs.push({test:'flow-names-search-date-range-project-renames-week-month-ten-minute-labels-ranges-and-auto-height',passed:true});
}
