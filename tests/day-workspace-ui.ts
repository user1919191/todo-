import assert from 'node:assert/strict';
import { dbRun } from '../src/main/db/client';
import { snapshotTask } from '../src/main/db/history';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';

export async function runDayWorkspaceUI({window,evaluate,until,click,screenshot,outputs}:any) {
  const day=new Date();day.setDate(day.getDate()-1);
  const yesterday=day.toLocaleDateString('sv-SE');
  const dateAt=(hour:number,minute=0)=>{const date=new Date(yesterday+'T00:00:00');date.setHours(hour,minute,0,0);return date.toISOString();};
  const project=listRepo.create({name:'每日回顾验收',groupId:'default-group'});
  const completed=taskRepo.create({title:'完成两小时设计稿',listId:project.id,estimatedMinutes:120,plannedDate:yesterday});
  const pending=taskRepo.create({title:'昨日待整理的资料',listId:project.id,plannedDate:yesterday});
  for(const item of [completed,pending]) {
    dbRun('DELETE FROM task_events WHERE task_id=?',[item.id]);
    const before={...snapshotTask(item.id)!,createdAt:dateAt(8)};
    dbRun('UPDATE tasks SET created_at=? WHERE id=?',[dateAt(8),item.id]);
    dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json) VALUES (?,?,?,?)',[item.id,dateAt(8),'created',JSON.stringify(before)]);
    if(item.id===completed.id) {
      const after={...before,status:'done',completedAt:dateAt(15)};
      dbRun('UPDATE tasks SET status=?,completed_at=? WHERE id=?',['done',dateAt(15),item.id]);
      dbRun('INSERT INTO task_events(task_id,occurred_at,kind,snapshot_json,completion_snapshot_json) VALUES (?,?,?,?,?)',[item.id,dateAt(15),'done',JSON.stringify(after),JSON.stringify(after)]);
    }
  }
  dbRun("INSERT INTO focus_sessions(id,task_id,started_at,target_seconds,status) VALUES (?,?,?,1500,'finished')",['ui-day-focus',completed.id,dateAt(13)]);
  dbRun('INSERT INTO focus_intervals(id,session_id,started_at,ended_at,checkpoint_at) VALUES (?,?,?,?,?)',['ui-day-interval','ui-day-focus',dateAt(13),dateAt(13,25),dateAt(13,25)]);
  dbRun("UPDATE app_metadata SET value=? WHERE key IN ('historyAvailableFrom','focusAvailableFrom')",[dateAt(0)]);
  window.setSize(1440,950);window.webContents.reload();
  await until("document.body.textContent.includes('每日回顾验收')");
  await click('设置');await until("!!document.querySelector('.settings-dialog')");await click('浅色');await evaluate("document.querySelector('.settings-dialog button.absolute').click()");
  await click('昨日小结');await until("document.querySelectorAll('.daily-review-page .day-metric').length===4");
  assert.equal(await evaluate("document.querySelectorAll('.activity-axis > div > span').length"),25);
  assert.equal(await evaluate("document.querySelector('.daily-review-page').textContent.includes('昨日新增')"),false);
  assert.ok(await evaluate("[...document.querySelectorAll('.activity-bar.task')].some(b=>b.getAttribute('aria-label').includes('13:00–15:00'))"));
  assert.ok(await evaluate("[...document.querySelectorAll('.activity-bar.focus')].some(b=>b.getAttribute('aria-label').includes('13:00–13:25'))"));
  assert.ok(await evaluate("document.querySelector('.review-task-groups').textContent.includes('昨日待整理的资料')"));
  assert.ok(await evaluate("document.querySelector('.review-task-groups').textContent.includes('默认项目集 / 每日回顾验收')"));
  await evaluate("document.querySelector('.activity-scroll').scrollLeft=650");await screenshot('daily-review-hours-light');
  await click('设置');await until("!!document.querySelector('.settings-dialog')");await click('深色');await evaluate("document.querySelector('.settings-dialog button.absolute').click()");await screenshot('daily-review-hours-dark');
  window.setSize(800,650);await screenshot('daily-review-hours-compact');
  assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
  outputs.push({test:'yesterday-four-metrics-hour-estimate-focus-task-lists-light-dark-compact',passed:true});
  window.setSize(1280,850);await click('今日看板');await until("document.querySelectorAll('.board-column').length===4");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.board-column-header h2')].map(x=>x.textContent)"),['进行中','已完成','未完成','已取消']);
  assert.equal(await evaluate("document.querySelectorAll('.board-metrics .day-metric').length"),4);
  await until("document.querySelectorAll('[aria-label=\"今日24小时活动分布\"] .activity-axis > div > span').length===25");
  assert.ok(await evaluate("document.querySelector('.today-board-review').innerText.includes('今日已完成的任务') && document.querySelector('.today-board-review').innerText.includes('今日未完成的任务')"));
  assert.equal(await evaluate("document.querySelector('[aria-label=\"专注时间统计口径\"]').value"),'total');
  await evaluate("(()=>{const el=document.querySelector('[aria-label=\"专注时间统计口径\"]');el.value='estimate';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"专注时间统计口径\"]').value"),'estimate');
  await evaluate("(()=>{const el=document.querySelector('[aria-label=\"专注时间统计口径\"]');el.value='pomodoro';el.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await evaluate("document.querySelector('.today-board-review').scrollIntoView({block:'start'})");
  await screenshot('today-board-hour-chart');
  await evaluate("document.querySelector('.today-board-view').scrollTop=0");
  await screenshot('today-board-four-columns');
  outputs.push({test:'today-board-four-statistics-and-four-columns',passed:true});
  await click('今天');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.view-tabs button')].map(b=>b.textContent.trim())"),['列表','今天时间线']);
  assert.equal(await evaluate("[...document.querySelectorAll('.app-sidebar button')].some(b=>b.textContent.trim()==='未来几天')"),false);
  assert.ok(await evaluate("document.querySelector('.sidebar-scroll').innerText.indexOf('视图与回顾') < document.querySelector('.sidebar-scroll').innerText.indexOf('项目\\n')"));
  await click('今天时间线');await until("document.body.innerText.includes('仅显示今天完成的任务')");
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"上一时间段\"]')"),false);
  await screenshot('today-only-timeline');await click('今日看板');await until("document.querySelectorAll('.board-column').length===4");
  await click('添加任务');await until("!!document.querySelector('[aria-label=新任务标题]')");
  const value=(selector:string,text:string)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await value('[aria-label=新任务标题]','多标签界面验收');await click('标签');await until("!!document.querySelector('[aria-label=搜索或创建标签]')");
  for(const label of ['设计工作','个人学习']) {
    await value('[aria-label=搜索或创建标签]',label);await until("!!document.querySelector('.tag-color-picker')");
    await click('标签颜色 #45B7D1');await click('创建 "'+label+'"');await until(`!!document.querySelector('[aria-label="选择标签 ${label}"]')`);
  }
  assert.equal(await evaluate("document.querySelectorAll('.quick-selected-tags .task-tag').length"),2);
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
  await until("!document.querySelector('[data-radix-popper-content-wrapper]')");await screenshot('quick-add-custom-tags');
  await evaluate("document.querySelector('.quick-dialog form').requestSubmit()");await until("!document.querySelector('.quick-dialog')");
  const tagged=taskRepo.search('多标签界面验收')[0];assert.equal(tagged.tags?.length,2);assert.ok(tagged.tags?.every(t=>t.color==='#45B7D1'));
  await value('[aria-label=筛选当前看板任务]','多标签界面验收');
  await until(`!!document.querySelector('[data-card-id="${tagged.id}"] .task-card-open')`);
  await evaluate(`document.querySelector('[data-card-id="${tagged.id}"] .task-card-open').click()`);await until("!!document.querySelector('.detail-tags-heading')");
  await evaluate("document.querySelector('.detail-tags-heading button').click()");await until("!!document.querySelector('[aria-label=\"选择标签 个人学习\"]')");
  await click('选择标签 个人学习');await until(`window.electronAPI.tasks.get(${JSON.stringify(tagged.id)}).then(t=>t.tags.length===1)`);
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await until("!document.querySelector('[data-radix-popper-content-wrapper]')");await click('关闭任务详情');
  outputs.push({test:'create-custom-colored-multiple-tags-and-edit-existing-task',passed:true});
  await click('每日回顾验收');await click('时间线');await until("document.querySelectorAll('.completion-time').length===1");
  assert.ok(await evaluate("/^\\d{4}\\/\\d{2}\\/\\d{2} 15:00$/.test(document.querySelector('.completion-time').textContent)"));
  assert.equal(await evaluate("document.querySelector('.paged-collection').textContent.includes('昨日待整理的资料')"),false);
  await screenshot('completion-timeline');outputs.push({test:'completion-only-timeline-full-date-and-time',passed:true});
}
