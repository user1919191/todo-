import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { clipboard } from 'electron';
import { taskRepo } from '../src/main/db/repositories/tasks.repo';
import { listRepo } from '../src/main/db/repositories/lists.repo';

export async function runOverviewPaginationUI({ window, evaluate, until, click, screenshot, outputs }: any) {
  const project = listRepo.create({ name: '分页验收项目' });
  for (let i = 0; i < 55; i++) {
    const task = taskRepo.create({ title: `分页完成 ${i}`, listId: project.id });
    taskRepo.update(task.id, { status: 'done' });
  }
  const roots = [];
  for (let i = 0; i < 13; i++) {
    const root = taskRepo.create({ title: `分页流程 ${i}`, listId: project.id });
    roots.push(root);
    taskRepo.create({ title: `分页后续 ${i}`, listId: project.id, predecessorIds: [root.id] });
  }
  const branch = taskRepo.create({ title: '分支 "引号" [括号] <标签> & # end\n第二行', listId: project.id, predecessorIds: [roots[0].id] });
  taskRepo.create({ title: '汇合节点', listId: project.id, predecessorIds: [roots[0].id, branch.id] });
  const value = async (selector: string, value: string) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  window.setSize(1440, 1000); window.webContents.reload();
  await until("document.body.textContent.includes('分页验收项目')");
  await click('任务总览');
  const doneRows = "document.querySelector('[role=list][aria-label=已完成]').children.length";
  await until(doneRows + '===20');
  const first = await evaluate("document.querySelector('[role=list][aria-label=已完成] [data-task-id]').dataset.taskId");
  await click('已完成任务下一页'); await until(doneRows + '===20');
  assert.notEqual(await evaluate("document.querySelector('[role=list][aria-label=已完成] [data-task-id]').dataset.taskId"), first);
  await click('已完成任务下一页'); await until(doneRows + '===16');
  assert.equal(await evaluate("document.querySelector('[aria-label=已完成任务下一页]').disabled"), true);
  for (const size of [30, 50]) {
    await value('[aria-label=已完成任务每页数量]', String(size)); await until(doneRows + '===' + size);
    await click('已完成任务下一页'); await until(doneRows + '===' + (56 - size));
  }
  await screenshot('overview-completed-pagination');
  await value('.overview-filters input[type=search]', '分页完成 0');
  await until(doneRows + '===1');
  assert.ok(await evaluate("document.querySelector('[aria-label=已完成任务分页]').textContent.includes('第 1 / 1 页')"));
  await click('清空条件'); await until(doneRows + '===50');
  assert.ok(await evaluate("document.querySelector('[aria-label=已完成任务分页]').textContent.includes('第 1 / 2 页')"));
  await click('流程总览');
  await until("document.querySelectorAll('.flow-chain').length===6");
  await value('[aria-label=筛选项目]', project.id);
  // Scope the list to the 13 test chains.
  await value('[aria-label=搜索流程名称]', '分页流程');
  await until("document.querySelector('[aria-label=流程总览分页]').textContent.includes('共 13 条')");
  await click('流程总览下一页'); await click('流程总览下一页');
  await until("document.querySelectorAll('.flow-chain').length===1");
  assert.equal(await evaluate("document.querySelector('[aria-label=流程总览下一页]').disabled"), true);
  await value('[aria-label=流程总览每页数量]', '10');
  await until("document.querySelectorAll('.flow-chain').length===10");
  await click('流程总览下一页'); await until("document.querySelectorAll('.flow-chain').length===3");
  await value('[aria-label=搜索流程名称]', '分页流程 0');
  await until("document.querySelectorAll('.flow-chain').length===1");
  assert.ok(await evaluate("document.querySelector('[aria-label=流程总览分页]').textContent.includes('第 1 / 1 页')"));
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='定位当前任务')"), false);
  await click('导出 flowchart'); await until("!!document.querySelector('.flow-export-code')");
  const code = await evaluate("document.querySelector('.flow-export-code').value");
  assert.ok(code.startsWith('flowchart LR\n'));
  assert.equal((code.match(/ --> /g) ?? []).length, 4);
  assert.ok(code.includes('#34;引号#34;') && code.includes('汇合节点'));
  window.webContents.session.setPermissionRequestHandler((_wc: unknown, permission: string, callback: (allowed: boolean) => void) => callback(permission === 'clipboard-sanitized-write'));
  window.show(); window.focus(); window.webContents.focus();
  await until('document.hasFocus()');
  await click('复制代码'); await until("document.querySelector('.flow-export-dialog').textContent.includes('代码已复制')");
  assert.equal((await clipboard.readText()).replace(/\r\n/g, '\n'), code);
  const downloadPath = path.resolve('.audit/pagination-flow-export.mmd');
  const downloaded = new Promise<void>((resolve, reject) => {
    window.webContents.session.once('will-download', (_event: unknown, item: any) => {
      assert.equal(item.getFilename(), '分页流程 0.mmd'); item.setSavePath(downloadPath);
      item.once('done', (_e: unknown, state: string) => state === 'completed' ? resolve() : reject(new Error(state)));
    });
  });
  await click('下载 .mmd'); await downloaded;
  assert.equal(await fs.readFile(downloadPath, 'utf8'), code);
  await screenshot('flowchart-export-light'); await click('关闭');
  await value('[aria-label=搜索流程名称]', '不存在的流程');
  await until("document.querySelector('.flow-content').textContent.includes('暂无任务链')");
  assert.equal(await evaluate("document.querySelector('[aria-label=流程总览下一页]').disabled"), true);
  await value('[aria-label=搜索流程名称]', '分页流程');
  await until("document.querySelectorAll('.flow-chain').length===10");
  window.setSize(900, 780); await screenshot('flow-pagination-compact');
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  await click('设置'); await until("!!document.querySelector('.settings-dialog')");
  await click('深色'); await evaluate("document.querySelector('.settings-dialog button.absolute').click()");
  await click('导出 flowchart'); await until("!!document.querySelector('.flow-export-code')");
  await screenshot('flowchart-export-compact-dark'); await click('关闭');
  outputs.push({ test: 'completed-20-30-50-flow-6-10-filter-reset-export-copy-download-and-remove-locate', passed: true });
}
