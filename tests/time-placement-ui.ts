import assert from 'node:assert/strict';
import { dbRun } from '../src/main/db/client';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';

export async function runTimePlacementUI({window,evaluate,until,click,screenshot,outputs}:any){
  const today=new Date().toLocaleDateString('sv-SE');
  const previous=new Date(today+'T12:00:00');previous.setDate(previous.getDate()-1);
  const yesterday=previous.toLocaleDateString('sv-SE');
  const at=(day:string,hour:number)=>new Date(`${day}T${String(hour).padStart(2,'0')}:00:00`).toISOString();
  const project=listRepo.create({name:'时间优先级验收'});
  const seed=(title:string,dueDate:string|null,completedAt:string)=>{
    const anchor=dueDate??completedAt,plan=new Date(anchor).toLocaleDateString('sv-SE');
    const item=taskRepo.create({title,listId:project.id,plannedDate:plan,dueDate,estimatedMinutes:60,workEndedAt:anchor});
    dbRun('UPDATE tasks SET created_at=?,status=?,completed_at=? WHERE id=?',[at(yesterday,0),'done',completedAt,item.id]);
    return item;
  };
  const dueYesterday=seed('验收：截止昨天今天点完成',at(yesterday,15),at(today,10));
  const fallback=seed('验收：没有截止按完成',null,at(yesterday,13));
  const dueToday=seed('验收：截止今天提前完成',at(today,18),at(yesterday,14));
  window.webContents.reload();await until("document.body.textContent.includes('时间优先级验收')");
  await click('昨日小结');
  await until(`document.querySelector('.daily-review-page .review-task-groups')?.textContent.includes(${JSON.stringify(dueYesterday.title)})`);
  assert.equal(await evaluate(`document.querySelector('.daily-review-page .review-task-groups').textContent.includes(${JSON.stringify(dueToday.title)})`),false);
  const reviewRows=await evaluate("[...document.querySelectorAll('.daily-review-page .is-timeline .review-task-row')].map(row=>({title:row.querySelector('strong').textContent,time:row.querySelectorAll('time')[0].getAttribute('datetime')}))");
  assert.equal(Date.parse(reviewRows.find((row:any)=>row.title===dueYesterday.title)?.time),Date.parse(at(today,10)));
  assert.ok(reviewRows.findIndex((row:any)=>row.title===fallback.title)<reviewRows.findIndex((row:any)=>row.title===dueYesterday.title));
  assert.ok(await evaluate("document.querySelector('.daily-review-page .review-archive .archive-details').open"));
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.daily-review-page .activity-bar.task')).some(bar=>bar.title.includes(${JSON.stringify(dueYesterday.title)}))`),false);
  assert.ok(await evaluate(`Array.from(document.querySelectorAll('.daily-review-page .activity-bar.task')).some(bar=>bar.title.includes(${JSON.stringify(fallback.title)})&&bar.title.includes('13:00–14:00'))`));
  await screenshot('time-priority-yesterday');
  // Add a task while the review stays mounted. Do not backdate created_at.
  await evaluate(`(async()=>{
    const task=await window.electronAPI.tasks.create({title:'今天补录昨日验收',plannedDate:${JSON.stringify(yesterday)},listId:${JSON.stringify(project.id)},workStartedAt:${JSON.stringify(at(yesterday,16))},workEndedAt:${JSON.stringify(at(yesterday,17))}});
    await window.electronAPI.tasks.update(task.id,{status:'done'});
  })()`);
  await until("document.querySelector('.daily-review-page .is-timeline')?.textContent.includes('今天补录昨日验收')");
  await until("Array.from(document.querySelectorAll('.daily-review-page .activity-bar.task')).some(bar=>bar.title.includes('今天补录昨日验收')&&bar.title.includes('16:00–17:00'))");
  await screenshot('backfilled-yesterday-live');
  outputs.push({test:'task-created-today-backfilled-to-yesterday-refreshes-mounted-review-and-chart',passed:true});
  await click('今日看板');await until(`document.querySelector('.board-view')?.textContent.includes(${JSON.stringify(dueToday.title)})`);
  assert.equal(await evaluate(`document.querySelector('.board-view').textContent.includes(${JSON.stringify(dueYesterday.title)})`),false);
  await until("!!document.querySelector('.today-board-review summary')");
  assert.equal(await evaluate("document.querySelector('.today-board-review').open"),false);
  await evaluate("document.querySelector('.today-board-review summary').click()");
  await until(`Array.from(document.querySelectorAll('.today-board-review .review-task-row')).some(row=>row.textContent.includes(${JSON.stringify(dueToday.title)})&&row.querySelectorAll('time')[0]?.getAttribute('datetime')===${JSON.stringify(at(yesterday,14))})`);
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.today-board-review .activity-bar.task')).some(bar=>bar.title.includes(${JSON.stringify(dueToday.title)}))`),false);
  await screenshot('time-priority-board');
  await click('时间优先级验收');await click('时间线');
  await until(`Array.from(document.querySelectorAll('.timeline-entry')).some(row=>row.textContent.includes(${JSON.stringify(dueToday.title)}))`);
  const entries=await evaluate("Array.from(document.querySelectorAll('.timeline-entry')).map(row=>({title:row.querySelector('.completion-content').textContent,time:row.querySelector('time').getAttribute('datetime')}))");
  assert.equal(entries.find((entry:any)=>entry.title===dueToday.title)?.time,at(today,18));
  assert.equal(entries.find((entry:any)=>entry.title===dueYesterday.title)?.time,at(yesterday,15));
  await screenshot('time-priority-task-timeline');
  outputs.push({test:'deadline-before-completion-in-review-board-and-task-timeline',passed:true});
}
