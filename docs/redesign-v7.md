# 第七轮：v6 回归反馈处理

- 文档日期：2026-11-15
- 基线：`docs/redesign-v6.md`；本文件只处理用户实测 v6 构建后反馈的问题，不重新设计 v6 已完成的能力。
- 背景：用户反馈时使用的安装包是 `npm run make` 在源码改动**之前**生成的旧构建缓存（打包发生在 2026-11-14 23:36，而源码最后一次改动是 2026-11-15 12:01），实际运行的是旧代码。本轮逐项核对当前源码的真实实现状态，区分"真实代码问题"与"旧包导致的误判"。

## 1. 现状核对

| 编号 | 用户反馈 | 核对结论 | 说明 |
| --- | --- | --- | --- |
| 1 | 导出失败：`Cannot find module 'electron'`（`task-export-worker.js` 加载 `tasks.repo` chunk 时报错） | **真实 bug，已修复** | `tasks.repo.ts` 通过 `...taskAttachmentRepo` 静态引入 `task-attachments.repo.ts`，该文件顶层 `import { app } from 'electron'`。导出走 `worker_threads` 子线程运行 `task-export-worker.js`，worker 线程环境不提供 Electron 的 `electron` 模块特殊解析，静态 `import` 在模块求值阶段就会抛错，与是否真正调用 `app.getPath()` 无关 |
| 2 | 今天日历模块未按 3 条折叠 | **代码已正确实现，旧包误判** | `TodayCalendarStrip.tsx` 的 `VISIBLE_LIMIT=3` 折叠逻辑、`TaskWorkspace.tsx` 的渲染引用均核对无误 |
| 3 | 今天时间线未记录/展示完成时刻 | **代码已正确实现，旧包误判** | `tasks.repo.ts` 的 `completed_at` 写入、`TodayTimeline.tsx` 的 `HH:mm` 展示、`getTimelineEntry`/`getEventWeight` 的排序权重均核对无误 |
| 4 | 视图与回顾模块右侧仍有大片空白 | **真实 bug，已修复** | `TaskFlowView.tsx` 的 `.flow-tree > ul` 在任务链很短（1-2 个根节点）时，子项被 `max-width:480px` 封顶且默认左对齐（无 `justify-content`），撑不满 `.feature-page` 给出的最大宽度，导致右侧空白；`MatrixView.tsx` 未使用 `.feature-page`，但这是刻意为之（四象限需要天然撑满，v6 §7.1 已注明），不是缺陷 |
| 5 | 流程总览子任务卡片未分开展示 | **代码已正确实现，旧包误判** | `TaskFlowView.tsx` 的 `.flow-node-row` 把主节点与 `.flow-subtask-card` 并排放置，子任务卡片在节点右侧独立展示、不参与前置/后续连线树，卡片内子任务纵向列出、宽度统一 `flex:0 0 200px` |
| 6 | 四象限未过滤过期任务 | **代码已正确实现，旧包误判** | `MatrixView.tsx` 的 `activeTasks` 已按 `plannedDate`/`dueDate` 与 `today` 比较过滤，过期未完成任务不进入四象限 |
| 7 | 提醒弹窗未固定在主显示器 | **代码已正确实现，旧包误判** | `popup.ts` 第 35 行已使用 `screen.getPrimaryDisplay()`，未发现其他地方调用 `getDisplayMatching` |

以上为静态源码核对结果，核对时间 2026-11-15 下午；编号 2/3/5/6/7 的"问题"在当前工作区源码中不存在，**无需改动代码**，只需用改动之后重新构建的安装包验证即可排除。

## 2. 真实问题 1：导出 worker 加载 `electron` 模块失败

### 2.1 根因

- `src/main/data-export/worker.ts` 运行在 `node:worker_threads` 子线程中，import 链为：`worker.ts` → `service.ts` → `tasks.repo.ts` → `task-attachments.repo.ts`。
- `task-attachments.repo.ts` 顶层 `import { app } from 'electron'`：该文件内仅 `getAttachmentDirectory()`/`getClipboardAttachmentStagingDirectory()` 两个函数用到 `app.getPath()`，导出流程实际不会调用这两个函数（附件路径已存在数据库 `filePath` 字段里，直接 `fs.promises.stat`/`readFile` 即可），但静态 `import` 会在模块求值阶段立即解析 `electron`，worker 线程无法解析该内置模块，直接抛出 `Cannot find module 'electron'`。

### 2.2 修复（已完成）

- `src/main/db/repositories/task-attachments.repo.ts`：移除顶层 `import { app } from 'electron'`，改为仅在 `getAttachmentDirectory()`/`getClipboardAttachmentStagingDirectory()` 函数体内 `require('electron').app.getPath(...)`，推迟到真正调用时才加载该模块；主进程正常调用路径行为不变，worker 线程路径不再触发加载。
- 已验证：`npm run lint`（`tsc --noEmit`）与 `npm test`（31/31）均通过；`backup/worker.ts` 的依赖链核对确认不经过 `task-attachments.repo.ts`，不受影响，不需要同样处理。

### 2.3 验收

| 编号 | 场景 | 预期 |
| --- | --- | --- |
| V12 | 任务总览/未来几天/今天任意视图点击"导出当前范围"并确认导出 | 导出成功，不再出现 `Cannot find module 'electron'`，弹出成功对话框并展示文件路径 |

## 3. 真实问题 2：流程总览短任务链时右侧空白

### 3.1 根因

- `globals.css` 中 `.feature-page > * { width:min(100%,1400px); margin-inline:auto }` 只保证 `.feature-page` 的直接子元素（即 `.flow-tree` 所在的外层容器）整体居中、不超过 1400px，不负责容器内部内容如何分布。
- `.flow-tree > ul { flex-wrap:wrap }` 配合 `.flow-tree > ul > li { max-width:480px }`：当根节点数量少（比如 1-2 条任务链）时，这些节点各自被硬性限制在 480px 宽，总宽度远小于可用的 1400px，且 flex 默认 `justify-content:flex-start`，节点全部贴在左侧，右侧出现大片未使用的空白。

### 3.2 修复（已完成）

- `.flow-tree > ul` 增加 `justify-content:center`：节点总宽度小于容器宽度时整体居中，不再贴左留白；节点足够多自动换行时效果不变（`flex-wrap:wrap` 仍按行分布）。
- `.flow-tree > ul > li` 的 `max-width` 由 `480px` 放宽到 `640px`：单条或少量任务链在宽屏下能获得更大的展示宽度，减少"内容本身窄"的空白来源，同时仍保留封顶避免节点在极宽屏下过度拉伸失衡。
- `MatrixView.tsx` 维持不套用 `.feature-page`（四象限需要天然撑满两列网格，套用 1400px 限宽反而会在 2560px 宽屏下产生用户正在抱怨的那种空白，与需求相反），不做改动。

### 3.3 验收

| 编号 | 场景 | 预期 |
| --- | --- | --- |
| V13 | 1920px/2560px 宽窗口打开流程总览，任务链只有 1-2 个节点 | 节点整体在可用宽度内居中展示，不出现贴左、右侧大片空白；窗口拖拽时位置连续跟随，不跳变 |
| V14 | 同窗口宽度下流程总览任务链较多（触发换行） | 节点正常按行排列，不因 `max-width` 调整导致单行节点数异常减少或卡片比例失衡 |

## 4. 复核范围说明（编号 2/3/5/6/7）

- 这五项反馈对应的代码在当前工作区源码中均已核对为正确实现，具体位置：
  - `src/renderer/features/tasks/components/TodayCalendarStrip.tsx`（3 条折叠）
  - `src/main/db/repositories/tasks.repo.ts` 第 121-129 行 + `src/renderer/features/tasks/components/TodayTimeline.tsx`（完成时刻记录与展示）
  - `src/renderer/features/task-flow/TaskFlowView.tsx` 第 35-47 行 + `globals.css` 第 507-513 行（子任务卡片并排展示）
  - `src/renderer/features/matrix/MatrixView.tsx` 第 23-31 行（过期任务过滤）
  - `src/main/reminders/popup.ts` 第 35 行（主显示器定位）
- 本轮不改动以上五处代码；回归时只需确认重新打包的安装包确实包含最新构建（对照 `dist/renderer/assets/*.js` 的文件 hash 或构建时间戳晚于源码最后修改时间），而不是继续排查代码逻辑。

## 5. 文件改动清单

| 文件 | 改动类型 |
| --- | --- |
| `src/main/db/repositories/task-attachments.repo.ts` | 将 `electron` 的 `import` 改为函数内按需 `require`，修复 worker 线程加载失败 |
| `src/renderer/styles/globals.css` | `.flow-tree > ul` 增加居中；`.flow-tree > ul > li` 放宽 `max-width` |

## 6. 回归范围

实施后至少执行：

```bash
npm run lint
npm test
npm run build
```

另需实机验证：重新执行 `npm run make`（或 `electron-builder --win zip`）后，解压新安装包确认：导出功能可用（V12）；流程总览短任务链在宽屏下不再贴左留白（V13/V14）；编号 2/3/5/6/7 对应的既有功能在新包中表现正常（排除旧包缓存问题后应直接通过，无需额外代码改动）。

**打包前置检查**：确认 `dist/` 目录的构建产物时间戳晚于最后一次源码修改时间，避免再次出现"打包用的是改动前的旧构建缓存"问题；必要时打包前先手动执行一次 `npm run build` 并核对 `dist/renderer/assets/index-*.js` 的文件名 hash 是否随源码改动变化。

## 7. 二次回归反馈（实机验证后提出）

### 7.1 今天日历条：固定三条高度，内容不足时内部滚动补齐

- 现状 `TodayCalendarStrip.tsx`：`visible = expanded ? dayTasks : dayTasks.slice(0, VISIBLE_LIMIT)`，容器高度随 `visible.length` 自然变化——任务少于 3 条时容器只有 1-2 条的高度。
- 需求：无论当天任务多少，折叠态下容器固定展示"3 条可视高度"；任务不足 3 条时，容器仍保持 3 条高度的视觉空间（允许底部留白或该区域可滚动），不随内容收缩；任务超过 3 条时按原有折叠/展开逻辑不变（`.today-calendar-strip-list` 本身在超出固定高度时可上下滚动查看完整 3 条内的所有 chip，而不是先裁剪）。
- 实施：`.today-calendar-strip-list` 增加固定 `max-height`（对应 3 行 `calendar-task-chip` 的高度）与 `overflow-y:auto`；折叠态（`!expanded`）始终渲染 `dayTasks` 的前若干条但用固定高度容器约束显示区域，不再用 `.slice(0, 3)` 直接裁剪数组——改为渲染全部 `dayTasks`（配合展开/收起的展示范围控制），由固定高度 + 滚动来呈现"折叠态只看到 3 条"的效果；不足 3 条时容器高度不收缩，底部为空白。

### 7.2 今天时间线：每条展示预计耗时

- 现状 `TodayTimeline.tsx` 每条时间线项只展示时间 (`HH:mm`)、任务标题、事件类型徽标三项，未展示预计耗时。
- 需求：时间线每个任务条目同时展示三个值：任务名称、预计耗时（`task.estimatedMinutes`，无该字段时不展示此项）、点击完成的具体时间（`completedAt` 对应的 `HH:mm`，该值已通过 `timeLabel` 展示，继续保留）。
- 实施：在 `.today-timeline-title` 与 `.today-timeline-badge` 之间插入预计耗时展示（仅 `task.estimatedMinutes` 存在时渲染，格式参考 `TaskCard.tsx` 中 `{task.estimatedMinutes} 分钟` 的既有写法），不影响排序逻辑和时间展示。

### 7.3 滚动条视觉增强

- 现状 `globals.css` 第 41-43 行：`::-webkit-scrollbar` 宽/高 6px，滑块颜色 `hsl(var(--muted-foreground)/.23)`，透明轨道——整体较细、不透明度较低，在深色/浅色背景下都不明显。
- 需求：全局横向/纵向滚动条（包括侧边栏、看板列表、流程总览、日历等所有可滚动区域）的滚动条更明显，便于用户感知当前区域可滚动。
- 实施：提高 `::-webkit-scrollbar` 的宽/高（6px → 9px）与滑块不透明度（`.23` → `.4`），滑块 hover 态加深（新增 `::-webkit-scrollbar-thumb:hover`，不透明度提升到 `.6`），轨道保持透明不新增底色；只调整全局基础规则，不新增针对单个区域的覆盖规则。

### 7.4 流程总览：不同任务链默认竖排，链内前置/子任务结构不变

- 现状 `.flow-tree > ul { flex-direction:row; flex-wrap:wrap; justify-content:center }`（v7 §3.2 刚调整的居中/封顶规则）：多条根任务链（彼此无前置关系的不同任务）之间是横向并排、换行布局。
- 需求：**不同的根任务链之间**默认改为纵向（从上到下）排列，一条链占一行；**同一条链内部**的前置→后续关系树（`.flow-tree li > ul`，现有的缩进+连线样式）和每个节点右侧的子任务卡片（`.flow-node-row`/`.flow-subtask-card`）布局保持不变，不受此次调整影响。
- 实施：`.flow-tree > ul`（根节点列表）由 `flex-direction:row; flex-wrap:wrap; justify-content:center` 改为 `flex-direction:column`（恢复纵向堆叠，去掉 wrap/居中，因为纵向堆叉不需要换行逻辑），`li` 的 `max-width:640px` 改为沿用更早的 `width:min(100%,960px)` 一类不横向抢位的宽度策略，避免单条链在宽屏下被拉伸过宽；`.flow-tree li > ul`（链内前置/后续的嵌套 `<ul>`）和 `.flow-node-row` 不改动。
- 注意：v7 §3 的"短任务链宽屏空白"问题在改为纵向排列后自然不存在（纵向堆叠不存在"多条链横向占不满一行"的空白场景），§3.2 中为解决横排空白新增的 `justify-content:center` 与 `max-width:640px` 随本节改动一并调整，不再需要。

### 7.5 回归范围

实施后至少执行：

```bash
npm run lint
npm test
```

实机验证：今天视图日历条在任务数为 0/1/2/3/5 条时的高度与滚动表现一致（固定高度，不收缩）；今天时间线存在预计耗时的任务能看到该字段；全局滚动条（侧边栏、看板、流程总览等）视觉更明显；流程总览存在多条互不相关的根任务链时默认纵向排列，单条链内部的前置/后续树形结构和子任务卡片布局不变。
