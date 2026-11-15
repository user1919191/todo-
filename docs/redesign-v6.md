# 第六轮：界面美化与功能修复

- 文档日期：2026-11-15
- 基线：`docs/redesign-v5.md`、`docs/feature-design-v6.md`、`docs/ui-task-id-reminder-redesign.md`；本文件只覆盖下列 12 项修复，其余已实现能力继续保留。
- 范围边界：不新增视图、不新增数据模型实体；涉及数据库字段的改动（完成时间点记录、四象限日期范围）在现有迁移链基础上追加，不改写历史迁移。

## 1. 现状核对

| 编号 | 需求 | 当前实现与位置 | 问题 |
| --- | --- | --- | --- |
| 1 | 今天列表“导出当前范围”按钮样式 | `TaskWorkspace.tsx` 工具条中的朴素 `<button>`，与顶部“添加任务”（`Button` 组件，主色填充）视觉不一致；导出成功后用 `window.confirm` 预览、无结果展示 | 样式不统一；成功后不展示导出文件路径 |
| 2 | 今天的日历模块只显示 3 条，其余折叠 | `TaskWorkspace.tsx` 的“今天”视图不包含日历模块；日历是独立的 `CalendarView.tsx`，通过顶部“日历”标签切换，月视图格子用 `calendar-index.ts` 的 `calendarDayTasks()` 全部列出，超出格子高度由 CSS 裁剪，没有“查看更多”折叠交互 | 今天视图没有嵌入式日历组件；现有日历格子任务超出时直接溢出裁剪，而非“显示 3 条，其余折叠” |
| 3 | 今天的时间线按完成时间排列、展示完成时间 | `TimelineView.tsx` 的 `getTimelineEntry()` 已用 `task.completedAt` 作为已完成任务的排序依据和展示依据（`getEventLabel` 显示“已完成”），但时间线是全局视图，不在“今天”页面内；`completedAt` 本身只在 `tasks.repo.ts` 完成时写入一次，没有独立的“点击完成的时刻”历史字段用于重新打开后再次完成时区分 | 今天页面没有时间线模块；完成时间点在同一任务重新打开再完成后会被覆盖，无法在时间线保留“每次点击完成”的记录（本轮只保证当前有效完成时间的展示，不做历史多次记录） |
| 4 | 任务总览“导出当前范围”改为全量导出，“只看无项目”同样美化 | `TaskWorkspace.tsx` 第 31 行：`overview` 视图导出用的是 `tasks`（当前筛选后的范围），不是全量；“只看无项目”按钮与导出按钮都是裸 `<button>` | 导出范围语义错误；两个按钮都未对齐“添加任务”视觉规范 |
| 5 | 任务总览的日历模块 | 任务总览（`overview`）页面本身不含日历模块，日历通过视图模式标签单独访问 | 与需求 2 相同的折叠问题，影响范围扩大到任务总览下的日历标签 |
| 6 | 任务总览取消看板功能 | `MainLayout.tsx` 第 98-101 行 `tabs` 数组对 `list/calendar/kanban/timeline` 四种模式都生效，`showModes` 对 `overview` 为 `true`，因此任务总览页面头部仍显示“看板”标签 | 任务总览可切换到看板，与需求冲突 |
| 7 | 未来几天同需求 4-6（全量导出、只看无项目美化、取消看板） | `upcoming` 视图复用同一 `TaskWorkspace.tsx` 和 `tabs`；目前导出同样只导出当前范围，无“只看无项目”按钮（代码仅在 `view === 'overview'` 时渲染），看板标签同样可见 | 未来几天缺少“只看无项目”入口；导出范围与看板暴露问题与任务总览相同 |
| 8 | 仅删除操作提供撤销弹窗 | `ActionNotice.tsx` 对 `lastTrashedIds`（删除）和 `undoInfo`（`recordUndo()`，目前只在 `task-board.ts` 的看板拖拽/状态变更中调用）都展示同一条带“撤销”按钮的提示 | 看板拖拽改状态等非删除操作也会弹出撤销提示 |
| 9 | “视图与回顾”大模块右侧内容自适应宽度 | `MatrixView.tsx` 用 `flex-1 w-full` 网格，适配较好；`TaskFlowView.tsx`／`.flow-tree` 固定 `min-width:190px` 节点、无整体居中限制；`StatisticsView.tsx` 的 `.feature-page` 只有左右 `padding:24px 30px`，内容区 `.statistics-grid` 用 `auto-fit` 但卡片 `minmax(min(100%,300px),1fr)`，宽屏下列数增多尚可；真正会出现大片空白的是 `.flow-tree` 在项目很少、任务链很短时左对齐、不撑满剩余空间，以及 `.feature-page` 未对超宽内容设置居中或最大宽度，导致单列内容靠左、右侧空白 | 流程总览、事件统计、昨日小结在超宽窗口下出现成块空白，不是内容撑满后居中，而是内容本身窄 + 容器未约束 |
| 10 | 四象限只记录当天和未来 | `matrix-utils.ts` 的 `isUrgent()` 只按 `dueDate` 与当前时间的天数差判断“紧急”，不过滤任务的日期范围；`MatrixView.tsx` 的 `activeTasks` 只过滤 `status === 'todo'`，不限制日期，过去到期未处理的任务和远期任务都会进入四象限 | 四象限会纳入已过期任务（本应移出四象限）和非“当天/未来”范围的任务 |
| 11 | 流程总览子任务与前置任务链分开，子任务在卡片右侧展示 | `TaskFlowView.tsx` 的 `tree` 只用 `predecessorId` 建树，完全不读取 `task.subtasks`；子任务字段存在（`types/models.ts:57`）但流程总览节点不显示任何子任务信息 | 子任务在流程总览中完全不展示，并非“分开展示”而是“缺失” |
| 12 | 提醒弹窗默认在主显示器 | `popup.ts` 第 35 行 `screen.getDisplayMatching(parentWindow.getBounds())`：提醒窗口跟随主窗口当前所在的显示器，主窗口被拖到副屏时提醒也会在副屏弹出 | 未固定在主显示器（`screen.getPrimaryDisplay()`），与需求相反 |

以上为静态源码核对结果，行号以核对时的文件内容为准，实施时以最新代码为准。

## 2. 导出按钮统一与导出范围修正

### 2.1 视觉统一

- 新增共享组件 `features/tasks/components/ExportRangeButton.tsx`，复用 `@/components/ui/button` 的 `Button`（与顶部“添加任务”同一组件、同一尺寸和强调色，仅图标换成 `Download`），替换 `TaskWorkspace.tsx` 中裸 `<button>` 的“导出当前范围”和“只看无项目”。
- 两个按钮与“添加任务”并排时保持一致的高度、圆角、内边距；“只看无项目”激活态使用 `variant="secondary"` 或 `aria-pressed` 对应的强调背景，区分“导出”（`variant="outline"`或主色描边）与筛选开关。

### 2.2 导出成功后的弹窗展示

- 导出成功后不再用 `window.confirm` 二次确认加原生提示，改为复用 `@/components/ui/dialog` 的 `Dialog`，展示：
  - 成功图标 + “导出成功”标题；
  - 导出文件的完整路径（可一键复制，参考 `TaskFlowView.tsx` 中“复制任务 ID”按钮的复制交互）；
  - “打开所在文件夹”按钮，调用主进程 `shell.showItemInFolder()`（通过新增 IPC 通道，仅接受本次导出返回的受控路径，不接受任意路径参数）。
- 预览确认环节保留现状（选择范围后先预览数量，用户确认再写盘），只替换“确认导出”之后的结果展示方式；取消预览不产生文件、不弹成功对话框。

### 2.3 导出范围语义

- `今天`视图：导出范围维持“当前今天范围”（今天要做 + 待重新安排 + 今日已完成），不改变。
- `任务总览`（`overview`）与`未来几天`（`upcoming`）视图：导出改为**全量导出**，即调用 `features.exportPreview`/`exportSave` 时传入“全部未归档任务”而非当前 `tasks`（当前受“只看无项目”筛选影响的那份列表）。“只看无项目”筛选只影响页面展示，不影响导出范围；需在导出预览弹窗的说明文字中注明“导出全部任务，不受当前筛选影响”，避免用户误解为只导出筛选后的任务。

## 3. 今天视图嵌入日历模块（3 条折叠）

### 3.1 组件复用

- 在“今天”视图顶部（“今天要做”分组之前）新增紧凑日历模块 `features/tasks/components/TodayCalendarStrip.tsx`，内部复用 `calendar-index.ts` 的 `buildCalendarIndex()` / `calendarDayTasks()` 取当天任务列表，不重复实现任务匹配逻辑。
- 模块本身只展示“今天”这一天的任务条目（不是月历格子），复用 `CalendarGrids.tsx` 中 `calendar-task-chip` 的视觉样式，保持与现有日历的视觉一致性。

### 3.2 折叠规则

- 默认最多显示 3 条任务 chip；超过 3 条时第 4 条起折叠，底部显示“还有 N 项，展开”（复用 `calendar-more` 的样式类名和交互模式）。
- 点击“展开”在原位置展开全部，按钮变为“收起”；该展开状态仅为当前会话的组件内 `useState`，不持久化，每次重新进入今天视图默认回到折叠态。
- 点击 chip 打开任务详情（`useUIStore.getState().selectTask()`），与现有日历月视图行为一致。
- 任务总览（`overview`）页面在切换到“日历”模式（`viewMode === 'calendar'`）时渲染的仍是完整 `CalendarView.tsx`；本需求的“3 条折叠”只影响：(a) 今天视图新增的嵌入式模块，(b) 现有 `CalendarGrids.tsx` 月视图格子本身的任务数超过格子可视条数时的折叠行为——第 3.3 节处理后者。

### 3.3 月视图格子折叠（任务总览 / 日历标签共用）

- `CalendarGrids.tsx` 的 `MonthGrid` 当前按格子高度裁剪溢出任务，无“更多”入口。改为：格子内最多渲染 3 个 `calendar-task-chip`，第 4 项起用已有的 `calendar-more` 按钮替代（当前该元素存在但未核实点击后的行为，需确认其调用 `onOpenDay`，统一走 `CalendarDayDialog.tsx` 展示当天全部任务），不新增单独的格内展开状态，保持与日视图/周视图点击展开到日详情对话框的既有交互一致。

## 4. 今天时间线：记录并展示“点击完成”的时间

### 4.1 数据层

- 现状 `completedAt` 仅作为任务当前完成状态的单一时间戳，重新打开会清空、再次完成会覆盖，无法区分“这是第几次点击完成”。本轮不引入完整历史事件表（超出本次 UI 修复范围），只保证：
  - 任务当前处于 `done` 状态时，`completedAt` 就是“最近一次点击完成按钮”的时刻，这一点现有 `tasks.repo.ts` 已满足；
  - 时间线展示的“完成时间”直接读取并显示这个时间点（到分钟），不再只显示日期分组。

### 4.2 今天视图新增时间线模块

- 在“今天”视图下方（今日已完成分组之后，或作为可切换的子标签）新增 `features/tasks/components/TodayTimeline.tsx`，复用 `TimelineView.tsx` 的 `getTimelineEntry()` 排序逻辑，但范围限定为“今天”（`plannedDate`、`dueDate`、`startDate` 或 `completedAt` 的本地日期等于今天的任务）。
- 展示顺序：已完成任务按 `completedAt` 的具体时间（HH:mm）升序排列穿插在时间线中，与计划/截止/开始事件按时间先后统一排序（复用 `getTimelineEntry`/`getEventWeight` 的现有权重逻辑，已完成事件排序权重为 0，已经满足“优先展示完成事件”的要求，无需改动权重，只需要把具体时间展示出来而非只显示日期标签）。
- 列表项展示从“今天/明天/昨天”这种相对日期标签，改为具体时刻 `HH:mm`（今天视图场景下日期总是“今天”，所以用时间代替日期标签更有信息量），完成事件徽标旁追加显示完成时刻。

## 5. 看板功能移除（任务总览、未来几天）

- `MainLayout.tsx` 的 `tabs` 数组按 `view` 条件化：当 `view === 'overview' || view === 'upcoming'` 时，`tabs` 排除 `kanban` 项，只保留列表、日历、时间线三个标签。
- `今天`（`today`）与具体项目（`list`）视图下的看板入口不受影响，继续保留（全局“今日看板”独立导航项、项目内看板也不在本次范围内变化）。
- 若用户此前通过 URL/快捷键等方式使 `overview`/`upcoming` 的 `viewMode` 停留在 `kanban`，移除标签后需在该条件下把 `effectiveMode` 回退为 `list`，避免页面渲染不存在入口的看板模式导致“标签消失但内容仍是看板”的不一致。

## 6. 仅删除操作保留撤销弹窗

- `ActionNotice.tsx` 当前对 `undoInfo`（来自 `recordUndo()`）一视同仁展示撤销提示；现状下 `recordUndo()` 只被 `task-board.ts`（看板拖拽/状态列变更）调用一处。按需求收紧为：**只有删除（移入回收站）触发的 `lastTrashedIds` 显示撤销提示**；`undoInfo` 分支不再展示提示条，看板拖拽等操作保存后只走已有的“保存成功”微反馈（如有),不追加“撤销”按钮。
- 具体改法：移除 `ActionNotice.tsx` 中 `info &&` 对应的渲染分支（第 19-21 行 `info!.count ... info!.label` 部分），或将其整体收窄为仅在 `ids.length` 真值时渲染组件主体；`task-board.ts` 仍可继续写 `undo` token 供内部一致性使用，但不再向 UI 暴露撤销入口（如暴露无意义则后续可整体移除 `recordUndo` 调用，是否移除以不影响看板保存失败重试为前提,本轮先保证 UI 层不再弹出)。
- 回归确认：删除单个任务、批量删除、回收站整理仍保留“撤销移入”提示；看板拖拽改变执行阶段/状态后不再出现撤销条。

## 7. “视图与回顾”大模块的自适应宽度

### 7.1 通用容器规则

- 为 `.feature-page`（`TaskFlowView`、`StatisticsView`、`MatrixView` 等共用的页面容器）增加内容区宽度策略：内容用 `width: min(100%, var(--feature-max-width, 1400px))` 并 `margin-inline: auto` 居中，替代当前仅靠左对齐、任由右侧留白的布局；小于该最大宽度时内容始终铺满容器（`100%`），不会出现本身就窄却不撑满的情况。
- 具体到三个页面：
  - `MatrixView.tsx`：`.matrix-grid` 本身已 `flex-1`+`grid-cols-2`，天然撑满，维持现状，只需确保外层 `.matrix-view` 不被新的最大宽度限制裁得过窄（四象限适合全宽展示，`--feature-max-width` 对该页面可设为不限制或更大阈值）。
  - `StatisticsView.tsx`：`.statistics-grid` 的 `auto-fit` 配合新的容器最大宽度，超宽窗口下自动增加每行卡片数而不是停留在固定列数后把剩余空间留白；图表 `.chart-section svg` 的 `width:100%` 已能跟随容器拉伸。
  - `TaskFlowView.tsx`：`.flow-tree` 增加 `width:100%`，根节点 `<ul>` 改用 `display:flex; flex-wrap:wrap; gap` 或在单条链较短时让 `.flow-node` 的 `min-width` 按容器宽度等比放大（例如 `width:min(100%,480px)` 并允许多条根链并排而非强制单列堆叠），避免任务链很短时右侧出现大片空白。
- 所有调整通过纯 CSS 完成，不改变这三个页面的数据获取和业务逻辑；窄屏（现有 `@media (max-width:900px)` 断点）下的折行规则保持不变。

### 7.2 验证方式

- 在 1920px、2560px 宽窗口下分别打开流程总览（任务链 1-2 个节点场景）、事件统计、四象限，确认右侧不再出现未被内容或背景填充的空白条带；窗口在最小支持宽度与最大宽度之间任意拖拽时，内容能连续跟随变化，不出现突然跳列或局部固定宽度造成的错位。

## 8. 四象限只保留当天和未来任务

- `MatrixView.tsx` 的 `activeTasks` 由 `tasks.filter(task => task.status === 'todo')` 改为同时过滤日期范围：任务的有效日期（`plannedDate` 优先，否则 `dueDate`）按本地日期晚于或等于今天才进入四象限；过去日期（早于今天）的未完成任务不在四象限展示，但不自动修改其日期或状态，仅做视图过滤——这些任务仍可在“今天”的“待重新安排”分组和任务总览中看到。
- 无日期任务（`plannedDate`、`dueDate` 均为空）视为“未设定具体日期”，按需求“只记录当天和未来”理解为不强制要求必须有日期，因此继续保留在四象限中，由用户通过优先级/截止时间自行归类；这一点在 `matrix-utils.ts` 不需要改动，只需在 `MatrixView.tsx` 增加日期过滤条件，`isUrgent()` 的紧急判断逻辑本身不变。
- 四象限内的“移入任务”候选列表（`getCandidateTasks`）复用同一日期过滤，避免选择器中出现已过期任务。

## 9. 流程总览：子任务与前置任务链分开展示

- `TaskFlowView.tsx` 的每个流程节点（`render()` 函数生成的 `<li>`）右侧新增子任务卡片区域：当 `task.subtasks?.length` 大于 0 时，在节点旁（“2”节点右侧，即需求描述的位置）渲染一个独立卡片，列出该任务的子任务标题和完成状态（复选框样式的只读勾选图标 + 删除线表示已完成），不参与前置/后续的连线和树形布局。
- 子任务卡片与前置任务链（`<ul>` 嵌套的树形结构）使用并列布局（flex row：左侧是任务链节点，右侧是子任务卡片），而不是像现状一样完全不显示；子任务数据沿用现有 `task.subtasks`（通过任务详情查询/`features.flow` 返回结果中已带的子任务关系，若当前 `tasks:flow` 的 IPC 未附带 `subtasks`，需要在 `task-planning.ts` 或对应查询补充 `hydrateTasks` 的子任务关联,确保流程总览拿到的任务对象含 `subtasks`)。
- 点击子任务卡片本身不展开/编辑，仅作只读展示；需要修改子任务时引导用户点击任务节点进入详情（与现有子任务编辑入口保持一致，不在流程图上重复实现编辑交互）。

## 10. 提醒弹窗固定在主显示器

- `src/main/reminders/popup.ts` 第 35 行，将 `screen.getDisplayMatching(parentWindow.getBounds())` 改为 `screen.getPrimaryDisplay()`，提醒窗口的尺寸与定位计算（`reminderBounds()`）始终基于主显示器的 `bounds`/`workArea`，不再跟随主窗口当前所在的显示器。
- 主显示器断开或系统报告的主显示器发生变化时，`screen.getPrimaryDisplay()` 本身已反映操作系统当前的主显示器设置，不需要额外的回退逻辑；这与 `feature-design-v6.md` 第 5.2 节“主窗口可见时用其所在显示器”的旧规则相反，属于本轮用户明确提出的变更，按本文件为准。
- 多显示器下的其余交互（右下角、8px 边距、10 秒自动关闭、确认/关闭记录）不变。

## 11. 文件改动清单

| 文件 | 改动类型 |
| --- | --- |
| `src/renderer/features/tasks/components/TaskWorkspace.tsx` | 导出按钮/只看无项目按钮改用 `Button`；导出范围按视图区分当前范围/全量；接入导出成功弹窗 |
| 新 `src/renderer/features/tasks/components/ExportDialog.tsx` | 导出成功后的路径展示与“打开所在文件夹” |
| 新 `src/renderer/features/tasks/components/TodayCalendarStrip.tsx` | 今天视图嵌入式日历条，3 条折叠 |
| 新 `src/renderer/features/tasks/components/TodayTimeline.tsx` | 今天视图时间线模块，展示完成时刻 |
| `src/renderer/features/calendar/CalendarGrids.tsx` | 月视图格子统一走 3 条 + “更多”折叠，确认 `calendar-more` 接入 `CalendarDayDialog` |
| `src/renderer/layouts/MainLayout.tsx` | `overview`/`upcoming` 的 `tabs` 移除看板项；回退已停留的看板模式 |
| `src/renderer/features/tasks/components/ActionNotice.tsx` | 撤销提示仅保留删除分支 |
| `src/renderer/features/matrix/MatrixView.tsx`、`matrix-utils.ts` | 四象限任务按日期过滤只保留当天/未来 |
| `src/renderer/features/task-flow/TaskFlowView.tsx` | 子任务卡片并列展示；接入子任务数据 |
| `src/renderer/styles/globals.css` | `.feature-page` 最大宽度与居中规则；`.flow-tree` 自适应宽度 |
| `src/main/reminders/popup.ts` | 提醒窗口定位改为 `screen.getPrimaryDisplay()` |
| 主进程新增 IPC（导出相关） | 打开文件所在文件夹的受限通道 |
| `src/main/db/repositories/task-planning.ts` 或 `features.ts` 的 `tasks:flow` 查询 | 确认/补充返回的任务对象包含 `subtasks` |

## 12. 验收清单

| 编号 | 场景 | 预期 |
| --- | --- | --- |
| V01 | 今天/任务总览/未来几天分别点击“导出当前范围”与“添加任务” | 两按钮视觉风格一致（同组件、同尺寸、同强调色） |
| V02 | 导出成功 | 弹出对话框展示完整文件路径，可复制、可一键打开所在文件夹 |
| V03 | 任务总览、未来几天分别导出 | 导出任务数等于全部未归档任务数，不受“只看无项目”筛选影响 |
| V04 | 今天视图任务多于 3 条的日期 | 嵌入式日历条默认只显示 3 条，“展开”后显示全部，可再次收起 |
| V05 | 今天任务中存在已完成任务 | 时间线模块显示该任务的具体完成时刻，并按时间顺序与其他事件排列 |
| V06 | 任务总览、未来几天页面头部 | 不出现“看板”标签；今天、项目视图仍可见看板入口 |
| V07 | 看板拖拽任务到其他列 | 不弹出撤销提示；删除任务后仍弹出“撤销移入” |
| V08 | 1920px/2560px 宽窗口打开流程总览（短任务链）、事件统计、四象限 | 右侧无大片未填充空白，内容随窗口宽度连续变化 |
| V09 | 四象限中存在过期未完成任务 | 不在四象限四个象限中出现，仍可在今天“待重新安排”和任务总览中找到 |
| V10 | 流程总览节点对应任务有子任务 | 子任务在节点右侧独立卡片展示，与前置/后续连线树分开，不影响连线布局 |
| V11 | 主窗口拖到副屏后触发提醒 | 提醒弹窗仍出现在主显示器（非当前主窗口所在的副屏）右下角 |

## 13. 回归范围

实施后至少执行：

```bash
npm run lint
npm test
npm run test:ui
npm run build
```

另需实机验证：导出对话框路径可点击打开、今天视图日历与时间线模块的真实渲染、流程总览子任务卡片的布局、宽屏下三个“视图与回顾”页面的自适应效果，以及双屏环境下提醒弹窗的实际弹出位置（测试脚本无法覆盖多显示器几何和真实窗口拖拽场景）。
