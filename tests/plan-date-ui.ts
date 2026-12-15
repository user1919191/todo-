import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';

export async function runPlanDateUI({window,evaluate,until,click,screenshot,outputs}:any){
 const today=new Date().toLocaleDateString('sv-SE'),date=new Date(today+'T12:00:00');date.setDate(date.getDate()-1);
 const yesterday=date.toLocaleDateString('sv-SE'),project=listRepo.create({name:'补录归属验收'});
 const prior=taskRepo.create({title:'今日补录昨日已完成',listId:project.id,plannedDate:yesterday,estimatedMinutes:30,dueDate:new Date().toISOString()});
 taskRepo.update(prior.id,{status:'done'});
 const pending=taskRepo.create({title:'今日补录昨日待办',listId:project.id,plannedDate:yesterday});
 const current=taskRepo.create({title:'本日计划任务',listId:project.id,plannedDate:today});
 const undated=taskRepo.create({title:'今日完成但未安排',listId:project.id});taskRepo.update(undated.id,{status:'done'});
 window.webContents.reload();await until("document.body.textContent.includes('补录归属验收')");
 await click('今日看板');await until("!!document.querySelector('.board-columns')");
 assert.equal(await evaluate(`!!document.querySelector('[data-card-id="${prior.id}"]')`),false);
 assert.equal(await evaluate(`!!document.querySelector('[data-card-id="${pending.id}"]')`),false);
 assert.equal(await evaluate(`!!document.querySelector('[data-card-id="${undated.id}"]')`),false);
 assert.ok(await evaluate(`!!document.querySelector('[data-card-id="${current.id}"]')`));
 await screenshot('plan-date-today-board');
 await click('昨日小结');await until(`document.querySelector('.review-task-groups')?.textContent.includes('今日补录昨日已完成')`);
 assert.ok(await evaluate("document.querySelector('.review-task-groups').textContent.includes('今日补录昨日待办')"));
 assert.equal(await evaluate("document.querySelector('.review-task-groups').textContent.includes('今日完成但未安排')"),false);
 await screenshot('plan-date-yesterday-review');
 await click('事件统计');await until("!!document.querySelector('.stat-plan-states')");
 await evaluate(`(()=>{const e=document.querySelector('[aria-label=筛选项目]');e.value=${JSON.stringify(project.id)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await click('日');await until("document.querySelector('.stat-kpi[aria-label=\"计划任务：1\"]')!==null");
 await click('上一周期');await until("document.querySelector('.stat-kpi[aria-label=\"计划任务：2\"]')!==null");
 assert.ok(await evaluate("document.querySelector('.stat-kpi[aria-label=\"完成：1\"]')!==null"));
 await screenshot('plan-date-yesterday-statistics');
 await click('今日看板');await until("!!document.querySelector('.board-columns')");
 await evaluate(`window.electronAPI.tasks.update(${JSON.stringify(prior.id)},{plannedDate:${JSON.stringify(today)}})`);
 await until(`!!document.querySelector('[data-board-column=done] [data-card-id="${prior.id}"]')`);
 outputs.push({test:'plan-date-backfill-today-yesterday-statistics-and-live-reschedule',passed:true});
}
