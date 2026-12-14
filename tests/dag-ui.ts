import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import type { BrowserWindow } from 'electron';

export async function runDagUI({window,evaluate,until,click,screenshot,outputs}:{
 window:BrowserWindow;evaluate:(code:string)=>Promise<any>;until:(code:string)=>Promise<void>;
 click:(text:string)=>Promise<void>;screenshot:(name:string)=>Promise<void>;outputs:any[];
}) {
 const day=new Date().toLocaleDateString('sv-SE');
 const project=listRepo.create({name:'DAG验收项目',groupId:'default-group'});
 const a=taskRepo.create({listId:project.id,title:'DAG需求确认',plannedDate:day});
 const b=taskRepo.create({listId:project.id,title:'DAG方案评审',plannedDate:day});
 taskRepo.update(a.id,{status:'done'});
 await window.webContents.reload();await until("document.querySelector('[data-task-id]')!==null");
 await click('添加任务');await until("!!document.querySelector('.quick-dialog [aria-label=新任务标题]')");
 const setValue=(selector:string,value:string)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await setValue('[aria-label=新任务标题]','DAG创建开发任务');
 assert.equal(await evaluate("document.querySelector('.quick-dialog select[aria-label=新任务前置任务]')===null"),true);
 for(const parent of [a,b]){
  await setValue('[aria-label="前置任务 ID"]',parent.id);await click('查找');
  await until(`document.querySelector('.predecessor-result')?.textContent.includes(${JSON.stringify(parent.id)})`);
  await click('添加前置');
 }
 await setValue('.quick-subtasks input:not([type=checkbox])','开发内部检查项');await click('添加子任务');
 await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const footerBounds=await evaluate("(()=>{const r=document.querySelector('.quick-form-footer').getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:innerHeight,layout:[...document.querySelectorAll('.quick-dialog,.quick-dialog form,.quick-dialog fieldset,.quick-fields-scroll')].map(e=>({tag:e.tagName,height:e.getBoundingClientRect().height,max:getComputedStyle(e).maxHeight,flex:getComputedStyle(e).flex,min:getComputedStyle(e).minHeight}))}})()");
 assert.ok(footerBounds.bottom<=footerBounds.height&&footerBounds.top>=0,JSON.stringify(footerBounds));
 await screenshot('dag-create-with-predecessors-subtasks');
 await evaluate("document.querySelector('.quick-dialog button[type=submit]').click()");
 await until("!document.querySelector('.quick-dialog')");
 const c=taskRepo.search('DAG创建开发任务')[0];assert.ok(c);assert.equal(c.predecessorIds?.length,2);assert.equal(c.subtasks?.length,1);
 await evaluate(`(async()=>{const change=await window.electronAPI.tasks.bulkUpdate([${JSON.stringify(c.id)}],{priority:2});if(!change.undo)throw new Error('Missing bulk undo');await window.electronAPI.tasks.undo(change.undo.token);})()`);
 assert.equal(taskRepo.findById(c.id)?.predecessorIds?.length,2,'Undoing a scalar bulk edit must retain all dependencies');
 const d=taskRepo.create({listId:project.id,title:'DAG测试',predecessorIds:[c.id]});
 const e=taskRepo.create({listId:project.id,title:'DAG文档',predecessorIds:[c.id]});
 taskRepo.create({listId:project.id,title:'DAG发布',predecessorIds:[d.id,e.id]});
 await click('流程总览');
 await until("document.querySelectorAll('.flow-node[data-task-id]').length===6");
 assert.equal(await evaluate("document.querySelectorAll('.flow-connectors g').length"),6);
 assert.equal(await evaluate(`document.querySelectorAll('.flow-node[data-task-id="${c.id}"]').length`),1);
 await screenshot('dag-branch-merge-light');
 await click('适应画布');await click('依赖列表');
 assert.equal(await evaluate("document.querySelectorAll('.flow-dependency-summary li').length"),6);
 await click('查看 DAG');
 await click('设置');await until("!!document.querySelector('.settings-dialog')");await click('深色');
 await evaluate("document.querySelector('.settings-dialog button.absolute').click()");
 await screenshot('dag-branch-merge-dark');
 window.setSize(900,760);await click('依赖列表');await screenshot('dag-narrow-dependency-list');
 await click('查看 DAG');window.setSize(1280,850);
 await click('设置');await until("!!document.querySelector('.settings-dialog')");await click('浅色');
 await evaluate("document.querySelector('.settings-dialog button.absolute').click()");
 await evaluate(`document.querySelector('.flow-node[data-task-id="${c.id}"] .flow-node-main').click()`);
 await until("!!document.querySelector('.detail-field select optgroup')");
 assert.ok(await evaluate("document.querySelector('.detail-field select optgroup')!==null"));
 assert.equal(await evaluate("document.querySelectorAll('.predecessor-field[aria-label=前置任务] .dependency-list li').length"),2);
 await screenshot('dag-detail-project-groups');
 await click('关闭任务详情');
 await click('事件统计');await until("!!document.querySelector('.stat-plan-states')");
 assert.ok(await evaluate("document.querySelector('.stat-kpis')?.textContent.includes('计划任务') || document.body.textContent.includes('计划任务')"));
 assert.ok(await evaluate("document.body.textContent.includes('已取消') && document.body.textContent.includes('未完成')"));
 await screenshot('dag-plan-statistics-light');
 await click('实际流量');await until("!document.querySelector('.stat-plan-states')");
 await until("document.body.textContent.includes('创建与实际完成趋势')");
 outputs.push({test:'dag-multi-parent-create-subtasks-merge-project-group-plan-actual-statistics',passed:true});
}
