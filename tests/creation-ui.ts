import assert from 'node:assert/strict';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';
import { projectGroupRepo } from '../src/main/db/repositories/project-groups.repo';

export async function runCreationUI({window,evaluate,until,click,screenshot,pointerClick,outputs}:any){
  const value=(selector:string,text:string)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const press=async(keyCode:string)=>{window.webContents.sendInputEvent({type:'keyDown',keyCode});window.webContents.sendInputEvent({type:'keyUp',keyCode});};
  const unlocked=()=>until("getComputedStyle(document.body).pointerEvents!=='none' && !document.querySelector('[role=dialog]') && !document.querySelector('[role=menu]')");
  const failOnce=(repo:any)=>{
    const original=repo.create;
    repo.create=(...args:any[])=>{repo.create=original;throw new Error('Injected creation failure');};
  };
  await click('今天');
  for(let i=0;i<8;i++){
    await pointerClick('[aria-label=新建项目或项目组]');await until("!!document.querySelector('[role=menu]')");
    // Reopen before the exit animation has finished. The old outside-click
    // listener must not immediately dismiss the newly opened menu.
    await pointerClick('[aria-label=新建项目或项目组]');
    await pointerClick('[aria-label=新建项目或项目组]');
    await until("!!document.querySelector('[role=menu][data-state=open]')");
    // Global quick-add can open while a menu is still modal (keyboard/tray).
    await press('n');await until("!!document.querySelector('.quick-dialog')");
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await pointerClick('.quick-dialog > button:last-child');await until("!document.querySelector('.quick-dialog')");
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await unlocked();
  }
  await pointerClick('.workspace-add');await until("!!document.querySelector('.quick-dialog [aria-label=新任务标题]')");
  await value('[aria-label=新任务标题]','任务失败重试保留输入');failOnce(taskRepo);
  await pointerClick('.quick-dialog button[type=submit]');await until("!!document.querySelector('.quick-dialog [role=alert]')");
  assert.equal(await evaluate("document.querySelector('[aria-label=新任务标题]').value"),'任务失败重试保留输入');
  await pointerClick('.quick-dialog button[type=submit]');await until("!document.querySelector('.quick-dialog')");await unlocked();
  for(let i=0;i<12;i++){
    await pointerClick('.workspace-add');await until("!!document.querySelector('.quick-dialog [aria-label=新任务标题]')");
    await value('[aria-label=新任务标题]','连续创建任务-'+i);
    if(i%3===0){
      await pointerClick('.quick-options button');await until("!!document.querySelector('[data-radix-popper-content-wrapper]')");
      await press('Escape');
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      assert.ok(await evaluate("!!document.querySelector('.quick-dialog')"),'Closing a picker must preserve the task form');
      if(await evaluate("!!document.querySelector('[data-radix-popper-content-wrapper]')"))await press('Escape');
      await until("!document.querySelector('[data-radix-popper-content-wrapper]')");
    }
    await pointerClick('.quick-dialog button[type=submit]');await until("!document.querySelector('.quick-dialog')");
    assert.equal((await evaluate(`window.electronAPI.tasks.search('连续创建任务-${i}')`)).filter((t:any)=>t.title==='连续创建任务-'+i).length,1);
    await unlocked();
    await pointerClick('[aria-label=新建项目或项目组]');await until("!!document.querySelector('[role=menu]')");
    await pointerClick('[role=menuitem]:last-child');await until("!!document.querySelector('.sidebar-create input')");
    await value('.sidebar-create input','连续项目组-'+i);await pointerClick('.sidebar-create button[type=submit]');
    await until("!document.querySelector('.sidebar-create')");await unlocked();
    await pointerClick('[aria-label=新建项目或项目组]');await until("!!document.querySelector('[role=menu]')");
    await pointerClick('[role=menuitem]:first-child');await until("!!document.querySelector('.sidebar-create input')");
    await value('.sidebar-create input','连续项目-'+i);await pointerClick('.sidebar-create button[type=submit]');
    await until("!document.querySelector('.sidebar-create')");await unlocked();
    await click('今天');
  }
  window.setSize(900,850);await click('今天');
  await until("!!document.querySelector('[data-task-id] .task-body')");
  const point=await evaluate("(()=>{const row=document.querySelector('[data-task-id] .task-body');row.scrollIntoView({block:'center'});const r=row.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
  window.webContents.sendInputEvent({type:'mouseDown',...point,button:'right',clickCount:1});window.webContents.sendInputEvent({type:'mouseUp',...point,button:'right',clickCount:1});
  await until("!!document.querySelector('[role=menu]')");await pointerClick('[role=menuitem]:first-child');
  await until("!!document.querySelector('.detail-dialog')");
  await until("!!document.querySelector('.detail-dialog [aria-label=关闭任务详情]')");
  await pointerClick('.detail-dialog [aria-label=关闭任务详情]');await until("!document.querySelector('.detail-dialog')");await unlocked();
  window.setSize(1280,850);
  await click('管理项目集');await until("!!document.querySelector('.pset-btn-primary')");
  await pointerClick('.feature-heading .pset-btn-primary');await until("!!document.querySelector('[aria-label=新项目组名称]')");
  await value('[aria-label=新项目组名称]','管理页创建项目组');failOnce(projectGroupRepo);await pointerClick('[data-state=creating] .pset-add');
  await until("document.querySelector('.feature-page [role=alert]')?.textContent.includes('Injected creation failure')");
  assert.equal(await evaluate("document.querySelector('[aria-label=新项目组名称]').value"),'管理页创建项目组');
  await pointerClick('[data-state=creating] .pset-add');
  await until("!document.querySelector('[data-state=creating]')");
  listRepo.create({name:'未分组测试种子',groupId:null});
  window.webContents.reload();await until("document.body.textContent.includes('未分组测试种子')");await click('管理项目集');await until("!!document.querySelector('.pset-card.is-ungrouped')");
  await pointerClick('.pset-card.is-ungrouped .pset-add');await until("!!document.querySelector('.pset-card.is-ungrouped [aria-label=新项目名称]')");
  await value('.pset-card.is-ungrouped [aria-label=新项目名称]','未分组鼠标创建重试');failOnce(listRepo);
  await pointerClick('.pset-card.is-ungrouped .pset-add-row button');
  await until("document.querySelector('.feature-page [role=alert]')?.textContent.includes('Injected creation failure')");
  assert.equal(await evaluate("document.querySelector('.pset-card.is-ungrouped [aria-label=新项目名称]').value"),'未分组鼠标创建重试');
  await pointerClick('.pset-card.is-ungrouped .pset-add-row button');await until("!document.querySelector('.pset-card.is-ungrouped [aria-label=新项目名称]')");
  assert.equal((await evaluate("window.electronAPI.lists.list()")).find((p:any)=>p.name==='未分组鼠标创建重试')?.groupId,null);
  outputs.push({test:'task-project-group-and-project-errors-preserve-input-and-retry-once',passed:true});
  await screenshot('creation-stress');
  outputs.push({test:'real-pointer-repeat-task-group-project-creation-and-layer-cleanup',passed:true});
}
