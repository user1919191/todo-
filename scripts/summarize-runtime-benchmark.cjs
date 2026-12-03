const fs=require('node:fs'),os=require('node:os');
const runtime=JSON.parse(fs.readFileSync('.audit/runtime-comparison.json','utf8'));
if(runtime.durationSeconds<60||runtime.trials<2)throw Error('Formal results require >=60 seconds and >=2 trials');
const startup=JSON.parse(fs.readFileSync('.audit/startup-comparison.json','utf8'));
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const change=(before,after)=>before===0?null:(1-after/before)*100;
const summary={measuredAt:new Date().toISOString(),machine:{cpu:os.cpus()[0].model,logicalProcessors:os.cpus().length,ramGiB:os.totalmem()/1024**3,os:os.type()+' '+os.release(),electron:runtime.results[0].electron},method:{baseline:runtime.baseline,tasks:runtime.tasks,futureReminders:runtime.futureReminders,seconds:runtime.durationSeconds,trials:runtime.trials,conditions:runtime.order},scenarios:{},startup:{}};
for(const scenario of ['idle','collapsedFocus']){
 const versions={};
 for(const version of ['before','after']){
  const rows=runtime.results.filter(r=>r.version===version).map(r=>r.results.find(s=>s.scenario===scenario));
  const r={};for(const key of ['elapsedMs','cpuMs','cpuOneCorePercent','privateMiB','workingSetMiB','privatePeakMiB'])r[key]=mean(rows.map(row=>row[key]));
  r.counts={};for(const key of Object.keys(rows[0].counts))r.counts[key]=mean(rows.map(row=>row.counts[key]));
  r.renderer={};for(const key of Object.keys(rows[0].renderer))r.renderer[key]=mean(rows.map(row=>row.renderer[key]));
  versions[version]=r;
 }
 const reductionPercent={};for(const key of ['cpuMs','privateMiB','workingSetMiB'])reductionPercent[key]=change(versions.before[key],versions.after[key]);
 for(const key of Object.keys(versions.before.counts))reductionPercent[key]=change(versions.before.counts[key],versions.after.counts[key]);
 summary.scenarios[scenario]={...versions,reductionPercent};
}
for(const version of ['before','after']){
 const rows=startup.results.filter(r=>r.version===version);
 summary.startup[version]={readyMs:median(rows.map(r=>r.readyMs)),searchIpcMs:median(rows.flatMap(r=>r.search.map(s=>s.ms))),searchUiMs:median(rows.map(r=>r.searchUiMs)),switches:Object.fromEntries(['看板','日历','列表'].map(view=>[view,median(rows.map(r=>r.switches.find(s=>s.view===view).ms))]))};
}
fs.writeFileSync('.audit/performance-summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));

const crypto=require('node:crypto');
const path=require('node:path');
const seed=fs.existsSync('.audit/runtime-seed.json')?JSON.parse(fs.readFileSync('.audit/runtime-seed.json','utf8')).directory:'.audit/runtime-seed';
const fixture=fs.readFileSync(path.join(seed,'ticklike.db'));
const raw={...summary,fixtureSha256:crypto.createHash('sha256').update(fixture).digest('hex'),runtime,startup,functional:JSON.parse(fs.readFileSync('.audit/full-test-results.json','utf8'))};
fs.writeFileSync('docs/performance-results-2026-12-03.json',JSON.stringify(raw,null,2));
const f=(n,d=1)=>n.toFixed(d);
const percent=n=>n===null?'—':`${f(n)}%`;
const idle=summary.scenarios.idle,focus=summary.scenarios.collapsedFocus;
const trialRows=runtime.results.flatMap(run=>run.results.map(s=>`| ${run.version} | ${run.trial} | ${s.scenario} | ${f(s.cpuMs)} ms | ${f(s.privateMiB)} MiB | ${s.counts.databaseWrites} |`)).join('\n');
const row=(label,metric,unit='',digits=1)=>`| ${label} | ${f(metric.before,digits)}${unit} | ${f(metric.after,digits)}${unit} | ${percent(change(metric.before,metric.after))} |`;
function scenarioRows(s){return [
 row('CPU 时间（全进程累计）',{before:s.before.cpuMs,after:s.after.cpuMs},' ms'),
 row('平均 CPU（单核口径）',{before:s.before.cpuOneCorePercent,after:s.after.cpuOneCorePercent},'%',3),
 row('平均私有内存（全进程合计）',{before:s.before.privateMiB,after:s.after.privateMiB},' MiB'),
 row('数据库快照写入量',{before:s.before.counts.databaseWriteBytes/1024**2,after:s.after.counts.databaseWriteBytes/1024**2},' MiB',2),
 row('事务日志写入量',{before:s.before.counts.journalWriteBytes,after:s.after.counts.journalWriteBytes},' B',0),
 row('数据库快照写入次数',{before:s.before.counts.databaseWrites,after:s.after.counts.databaseWrites},'',1),
 row('数据库相关 fsync 次数',{before:s.before.counts.fsyncCalls,after:s.after.counts.fsyncCalls},'',1),
 row('提醒查询次数',{before:s.before.counts.reminderQueries,after:s.after.counts.reminderQueries},'',1),
 row('专注检查点更新语句次数',{before:s.before.counts.focusUpdates,after:s.after.counts.focusUpdates},'',1),
 row('番茄钟秒级回调次数',{before:s.before.renderer.seconds,after:s.after.renderer.seconds},'',1),
 row('番茄钟 localStorage 读取次数',{before:s.before.renderer.getItem,after:s.after.renderer.getItem},'',1),
].join('\n');}
const report=`# 全量功能测试与性能对比（2026-12-03）

## 功能测试结果

| 检查 | 结果 | 覆盖范围 |
| --- | --- | --- |
| 生产构建 / TypeScript | 通过 | 主进程、预加载、界面及共享类型 |
| 核心自动化 | 37 通过，0 失败 | 数据迁移、校验、任务与标签、批量操作、撤销、附件、回收站、备份恢复、统计、番茄钟、分钟时间轮、空闲写入 |
| Electron 界面回归 | 47 通过，0 失败；控制台错误 0 | 连续新建 12 次、详情保存、计划与截止时间、任务 ID、搜索、看板拖动、日历、四象限、时间线、昨日小结、统计、标签与配色、失败重试 |
| 大数据与交互 | 通过 | 1 万条任务；1500 条列表和 1601 条批量操作；64 MiB 备份取消、锁定、恢复与清理；键盘、无障碍、100%–200% 缩放、紧凑布局与深浅色主题 |
| 提醒专项 | 通过 | 120/150 分钟、输入校验、运行时禁改、重置取消、收起面板、共用弹窗与静音、同槽排队、唤醒无重复 |
| 时区 | 7 个时区通过 | UTC、上海、纽约、洛杉矶、柏林、Lord Howe、Apia，包含夏令时边界 |
| 崩溃恢复 | 通过 | 实际强杀、任务与附件恢复、日志残尾恢复、损坏日志拒绝 |
| Windows 系统集成 | 通过 | 托盘、关闭隐藏、快速添加、剪贴板往返恢复、唤醒、系统通知 show-event |
| 安装 / 升级 / 卸载 | 通过 | 隔离应用 ID 的 0.0.1 → 0.0.2 安装升级，任务保留、打包备份工作进程、卸载保留数据 |
| 便携 ZIP | 通过 | CRC、运行库、文档、版本与当前构建一致、无测试数据或程序混入、解压启动、标签与任务保存、导出工作进程、退出与重启持久化 |

上述是现有自动化覆盖范围，不代表已经人工穷举所有功能组合。界面测试中的 Injected failure、非法音频和备份取消日志为预期故障注入；所有对应断言通过。系统探针退出时出现 Chromium GPU 日志，未导致系统功能断言失败。

本轮修正了测试工具的打包污染：提醒测试程序改为输出到 .audit，正式 dist 不再残留 reminder-test.cjs；便携包校验增加生成测试程序的检查，并修正报告中的核心用例数。应用功能代码在本轮未额外调整。

## 测量方法

- 基线：修改前提交 \`6c9b717\`；对比版本：当前工作区的番茄钟、统一调度及资源优化代码。
- 环境：${summary.machine.cpu}，${summary.machine.logicalProcessors} 个逻辑处理器，${f(summary.machine.ramGiB)} GiB 内存，Windows 11 22631，Electron ${summary.machine.electron}。同机同依赖、生产构建、隔离用户数据目录。
- 数据：完全相同的 3000 条任务与 3000 条未来提醒，无附件；输入数据库 SHA-256：\`${raw.fixtureSha256}\`。
- 每个版本分别测量空闲与番茄钟运行但面板收起两个场景，每场景实际运行 65 秒，2 轮，顺序为 before→after、after→before。表中为两轮算术平均；启动另做 3 轮，取中位数。
- 主窗口隐藏，两版均关闭 renderer 后台节流，避免操作系统节流掩盖面板收起后的回调差异。不是可见窗口操作期间的耗电测试。
- CPU 使用 Electron app.getAppMetrics 的累计 CPU 秒数差值，汇总主进程、渲染、GPU 与 Utility。CPU 百分比按单核计算；本机整机百分比需再除以 20。
- 内存为相同进程集合的 privateBytes 合计，每 5 秒采样，取时间样本平均；不把共享内存重复计入私有内存。
- 写入量通过相同 fs 包装统计数据库快照和事务日志的实际写入载荷；fsync 统计这些文件的实际调用。包含文件系统缓存影响，不等于 SSD 物理写入量，也不包含 Chromium 配置及其他文件 I/O。
- 提醒查询统计 SQL prepare；检查点统计 SQL UPDATE 执行次数；秒级回调和本地存储访问在渲染进程实际计数。没有用模拟时间代替这些资源测量。
- 不清理操作系统缓存；没有显著性检验。CPU、内存的低幅差异及启动/交互波动不能推广为稳定的普遍提升。

## 每 65 秒空闲场景

| 指标 | 优化前 | 优化后 | 降幅（负数为增加） |
| --- | ---: | ---: | ---: |
${scenarioRows(idle)}

## 每 65 秒番茄钟运行、面板收起场景

| 指标 | 优化前 | 优化后 | 降幅（负数为增加） |
| --- | ---: | ---: | ---: |
${scenarioRows(focus)}

本轮两版倒计时的 localStorage 实际写入均为 0；原版已有相同值去重，优化消除的是每秒读取与界面更新，不应宣称这部分减少了实际写盘。空闲数据库写入消除及专注检查点由 15 秒改为 60 秒是数据库写入下降的来源。正常暂停、结束与退出仍记录时间；异常中断最多可能少记约一分钟。

## 每轮数据与波动

| 版本 | 轮次 | 场景 | CPU 时间 | 平均私有内存 | 快照写入次数 |
| --- | ---: | --- | ---: | ---: | ---: |
${trialRows}

两轮样本不足以证明 CPU 或内存差异具有统计显著性。表中可检查运行顺序相关的波动；磁盘与回调次数是相同采样窗口内的实际计数。

## 启动与交互（3 轮中位数）

| 指标 | 优化前 | 优化后 |
| --- | ---: | ---: |
| 新进程到任务行出现 | ${summary.startup.before.readyMs} ms | ${summary.startup.after.readyMs} ms |
| 搜索 IPC（每轮 10 次，共 30 次） | ${f(summary.startup.before.searchIpcMs,2)} ms | ${f(summary.startup.after.searchIpcMs,2)} ms |
| 搜索界面结果出现 | ${summary.startup.before.searchUiMs} ms | ${summary.startup.after.searchUiMs} ms |
| 切换看板 | ${summary.startup.before.switches['看板']} ms | ${summary.startup.after.switches['看板']} ms |
| 切换日历 | ${summary.startup.before.switches['日历']} ms | ${summary.startup.after.switches['日历']} ms |
| 切换列表 | ${summary.startup.before.switches['列表']} ms | ${summary.startup.after.switches['列表']} ms |

启动和交互保持同一量级，未据此宣称显著加速。稳定可复现的改善是数据库写入和隐藏面板回调减少。CPU 与内存的测量变化应与每轮数据一起阅读。

## 复现与原始数据

\`docs/performance-results-2026-12-03.json\` 保存功能结果、机器信息、每轮测量及汇总。更多截图和独立探针结果在 .audit。

准备依赖后，在仓库根目录依次执行：

\`\`\`powershell
npm.cmd run build
node scripts/run-full-audit.cjs
node scripts/prepare-runtime-benchmark.cjs 6c9b717
node scripts/run-paired-startup.cjs
node scripts/run-runtime-benchmark.cjs 65 2
node scripts/summarize-runtime-benchmark.cjs
\`\`\`

功能验证命令：\`npm.cmd run lint\`、\`npm.cmd test\`、\`npm.cmd run test:ui\`、\`npm.cmd run test:reminders\`、\`node scripts/run-timezone-tests.cjs\`、\`node scripts/run-crash-tests.cjs\`、\`node scripts/run-system-tests.cjs\`、\`node scripts/run-installer-tests.cjs\`。便携包验证前需要当前生产 ZIP：\`node node_modules/electron-builder/cli.js --win zip --x64 --publish never\`，再运行 \`node scripts/run-portable-tests.cjs\`。
`;
fs.writeFileSync('docs/qa-performance-2026-12-03.md',report);
