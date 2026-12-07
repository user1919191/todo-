# 项目集与事件统计：展示优化设计方案

> 本文为**设计方案 + 实现规约**。第一部分为设计推导与选型说明；第二部分（**第 13–24 节**）为**可直接执行的实现约束**，是本次实现的唯一依据。
>
> **交付实现方请直接看「第二部分：开发实现约束」**；图 02、03、04 已审核通过，为视觉验收基准。本次实现范围为 **P0 + P1 全部内容**，不实现 P2。
>
> 核心结论：两个页面共用一套展示模型——**「四层信息结构 + 单一焦点」**。项目集回答「哪个项目集健康」，事件统计回答「这段时间发生了什么」，两者通过「携带筛选与焦点」的跳转衔接。

## 0. 示例图索引

| 图 | 文件 | 用途 |
| --- | --- | --- |
| 01 现状对照 | `docs/project-set-statistics/01-current.svg` | 问题定位，**不要按此实现** |
| 02 项目集总览 | `docs/project-set-statistics/02-portfolio-board.svg` | 项目集页实现基准 |
| 03 统计总览层 | `docs/project-set-statistics/03-statistics-overview.svg` | 筛选条 / 焦点 / KPI / 趋势实现基准 |
| 04 统计分解与明细层 | `docs/project-set-statistics/04-statistics-drilldown.svg` | 分布 / 热力 / 明细表实现基准 |
| 05 交互流程 | `docs/project-set-statistics/05-flow.svg` | 两页共用的下钻流程 |

图中 hex 色值仅为示意，**实现时一律走 CSS 变量**（见第 8 节）。

## 1. 调研结论（现状）

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 项目集页 | 标题 + 常驻新建表单 + 逐组「改名输入框 / 取色器 / 删除按钮」+ 逐项目「名称按钮 + 归属下拉」+ 未分组区 | `src/renderer/features/project-management/ProjectManagement.tsx` L9-L16 |
| 项目集数据 | `useListStore` 的 `projectGroups` / `lists`；操作走 `createProjectGroup` / `updateProjectGroup` / `deleteProjectGroup` / `updateList` | 同上 L6；`src/renderer/features/navigation/listStore.ts` L94-L120 |
| 已有但未用的能力 | `ProjectGroup.sortOrder` + `projectGroupRepo.reorder(ids)`，preload 已暴露 `projectGroups.reorder` | `src/main/db/repositories/project-groups.repo.ts` L47-L50、L67-L71；`src/preload/index.ts` L86-L93 |
| 事件统计页 | 周期切换 + 日期步进 + 项目/标签/优先级筛选；4 个数字卡；两幅手写 SVG 折线；3 个分布列表；24 小时热力；明细按钮列表 | `src/renderer/features/statistics/StatisticsView.tsx` L22-L30 |
| 统计数据源 | `window.electronAPI.features.statistics(query)`，主进程按 `task_events` + 当前 `tasks` + 快照聚合 | `src/main/services/statistics.ts` L8-L18、L28-L56、L100-L117 |
| 统计返回结构 | `trends`（全局按桶）、`lists` / `tags` / `priorities`（完成量分桶）、`heatmap`（day + hour）、`tasks.{created,completed,dueOpen,overdue}`（`MetricTask[]`）、`daily`、`board` | `types/features.ts` L2-L15 |
| 关键字段 | `MetricTask` 含 `listId` / `listName` / `groupName` / `plannedDate` / `estimatedMinutes` / `completedAt` / `dueDate` / `taskSeconds` / `focusSeconds` / `totalSeconds` / `currentStatus` | `types/features.ts` L3 |
| 路由关系 | 两个独立视图，侧边栏「视图与回顾」分组下并列 | `src/renderer/features/navigation/Sidebar.tsx` L54；`src/renderer/layouts/MainLayout.tsx` L86、L96-L98 |
| 现有样式 | `.feature-page` / `.feature-heading` / `.feature-toolbar` / `.metric-grid` / `.metric-cell` / `.distribution` / `.chart-section` / `.hour-grid` / `.statistics-grid` | `src/renderer/styles/globals.css` L341-L363、L443-L445、L505-L506 |
| 优先级语义色 | `priority.high/medium/low/none` = `#FF3B30` / `#FF9500` / `#34C759` / `#8E8E93` | `tailwind.config.js` L43-L49 |

## 2. 现状问题诊断

![现状对照](project-set-statistics/01-current.svg)

### 2.1 管理项目集

1. **名不副实**：页面叫「管理项目集」，实际只有改名 / 改色 / 删除 / 移动归属，**没有任何项目集指标**（项目数、待办、完成率、逾期、趋势）。
2. **视觉无层级**：组与组仅靠 `.distribution` 的上边框分隔，没有卡片容器；组名是可编辑 `input`，与「新建项目组」输入框同形，读不出这是标题。
3. **交互成本高**：每个项目一行 `<select>` 移动归属，一次只能移一个，无拖拽、无批量、无搜索。
4. **取色打断流程**：原生 `<input type="color">` 会弹出系统取色面板。
5. **破坏性操作无缓冲**：`window.confirm` 文案与侧边栏删除文案不一致（`Sidebar.tsx` L40）。
6. **排序能力闲置**：`sortOrder` / `reorder` 已具备但 UI 无入口，组顺序只能按创建顺序。
7. **状态缺失**：无空态、无加载骨架；`busy` 时仅禁用控件。
8. **入口重复**：侧边栏已能新建 / 删除项目组与项目（`Sidebar.tsx` L55-L64），本页又有一套，用户不知道该在哪管理。

### 2.2 事件统计

1. **信息架构扁平**：KPI、趋势、分布、热力、明细顺序堆叠在同一滚动流，没有「总览 → 下钻」的层级；下钻状态（`metric` + `selectedIds`）是隐式的，页面上看不出「现在正在看什么」。
2. **KPI 与下钻脱节**：「完成率」卡片点击后下钻的仍是 `completed`；`dueOpen` 有明细分支却没有对应 KPI（`StatisticsView.tsx` L25、L30）。
3. **趋势图不可读**：`viewBox="0 0 100 100"` + `preserveAspectRatio="none"`，无 y 轴刻度、无网格、无 hover 提示；`chart-labels` 用 flex 均分，与折线 x 坐标不对齐（L17-L21、L26-L27）。
4. **未来桶被画成 0**：服务层对未来桶写入 `null`（`statistics.ts` L53），但 `line()` 用 `p[key] ?? 0`，趋势末端出现断崖式下跌。
5. **缺口被伪装成连续**：逾期折线 `flatMap` 跳过 `null` 后直接连线（L21），「未记录」与「有记录」无法区分。
6. **分布不是图表**：`.distribution > button` 只有名称 + 数量，没有占比条，条目多时无法比较，也没有 Top N 说明。
7. **热力图丢维度 + 假交互**：`heatmap` 数据含 `day` 字段，UI 只按 `hour` 聚合；点击任意小时都只 `setMetric('completed')`，不按小时过滤（L29）。
8. **明细信息严重不足**：每条只有标题 + 完成时间 + 当前状态；`MetricTask` 的项目组、计划日期、预计时长、实际投入全部未用；无表头、无排序、无分页（L30）。
9. **筛选与焦点不同步**：切换周期 / 筛选会重新 `load()`，但 `metric` / `selectedIds` 不重置，明细标题可能与数据不符；`busy` 期间旧图表仍可点击。
10. **partial 表达弱**：`partial` 只在副标题里一句文字，KPI 显示「未记录」，但趋势缺口没有任何视觉表达。
11. **加载态跳版**：`正在计算…` 一行文字会把旧内容顶下去再弹回。

## 3. 设计目标

- 一眼回答两个问题：**哪个项目集需要关注**、**这段时间发生了什么**。
- 两页共用一套结构与交互心智：**四层信息结构 + 单一焦点**。
- 指标口径统一（完成率、逾期、partial 语义与 `statistics.ts` 完全一致），不发明新口径。
- 沿用现有视觉体系（CSS 变量、10–12px 圆角、11–13px 字号、`lucide-react` 图标），**零新增依赖、阶段一零后端改动**。

## 4. 统一展示模型

![交互流程](project-set-statistics/05-flow.svg)

### 4.1 四层信息结构

```
L0 筛选 / 周期条（吸顶）
L1 概览层：KPI 卡 / 项目集卡片 / 主趋势图
L2 分解层：分布条形 / 逾期柱图 / 热力矩阵 / 组内项目行
L3 明细层：任务表（统计页）或明细面板（项目集页）
```

规则：**上一层只回答「有多少 / 趋势如何」，下一层才回答「是哪些」**；不允许在概览层直接堆任务标题。

### 4.2 单一焦点原则（本次优化的核心机制）

- 焦点 = `指标 × 维度 × 桶`（例如「完成 × 项目组：研发 × 12-04」）。
- **任意时刻只有一个焦点**，常驻一条焦点面包屑（L0 下方），可一键清除。
- 点击任何可下钻对象（KPI 卡、趋势数据点、分布条形、热力单元格、项目集指标）**整体替换**焦点与明细，不叠加隐式筛选。
- 切换周期 / 筛选时**保留焦点但重算明细**；焦点对象在新数据中不存在时自动降级为「仅指标」。
- `partial = true` 时，含逾期口径的焦点（逾期、完成率）降级为「仅完成类」并在面包屑上标注。

这条规则同时解决现状的「隐式 metric 状态」「KPI 与下钻脱节」「筛选后标题不符」三个问题。

### 4.3 跨页衔接

- 项目集卡片 / 明细面板提供「在事件统计中查看 ›」，跳转时携带 `listId`（或项目组）与焦点指标。
- 焦点与筛选建议放在 `uiStore` 的新增字段（如 `statisticsFocus`），不写数据库、不新增 IPC。

## 5. 项目集页设计

![项目集总览](project-set-statistics/02-portfolio-board.svg)

### 5.1 页面结构

```
页头：标题「项目集」+ 副标题（N 组 · M 项目 · 待办 · 逾期）+ 主按钮「新建项目组」
汇总条：待办任务 / 本周完成 / 逾期未完成 / 本周完成率 + 周期切换（本周 · 本月 · 全部）
主体：项目组卡片网格（宽屏 2 列，< 1100px 单列）
     右侧明细面板（有关焦时出现，宽 312px；无焦点时不占位）
```

### 5.2 组卡片规格

| 区域 | 规格 |
| --- | --- |
| 容器 | 宽 100%（网格列），最小高 252px，圆角 12px，1px `--border`，白底 + 现有轻阴影 |
| 头部 | 8px 色点 + 组名（14px/600，点击原地变输入框，失焦提交）+ 右侧「N 个项目 · 待办 M」+ `⋯` 菜单（重命名 / 改色 / 上移 / 下移 / 删除） |
| 健康条 | 「本周完成率」+ 6px 进度条 + 百分比；≥ 80% 用 success，40–80% 用 primary，< 40% 用 warning |
| 指标三联 | 待办 / 本周完成 / 逾期未完成；数值 18px/650，标签 10px muted；逾期 > 0 用 warning 色，= 0 用 muted |
| 迷你趋势 | 近 7 天完成量 sparkline（宽 104px，高 32px，1.5px success 折线），无坐标轴 |
| 项目行 | 色点 + 项目名（13px）+「待办 N」+ 56px 迷你进度条；hover / focus 显示「移动到 ▾」 |
| 卡片尾 | 左「＋ 添加项目」，右「在事件统计中查看 ›」 |
| 空组 | 虚线占位区「拖入项目，或点击『添加项目』」 |
| 未分组 | 独立虚线卡，不可删除、无完成率条，文案「把项目拖入任意项目组即可归类」 |
| 焦点态 | 被选中的指标三联项加 2px 主色外环；卡片整体不描边，避免与「当前项目」混淆 |

### 5.3 指标口径（必须与统计服务一致）

| 指标 | 口径 | 数据来源 |
| --- | --- | --- |
| 待办 | `status === 'todo'` 且未归档未删除，按 `listId → groupId` 归组 | 前端 `useTaskStore(s => s.tasks)` + `lists` |
| 逾期未完成 | 待办且 `dueDate < 今天` | 同上 |
| 本周完成 | `statistics({ mode:'week' })` 的 `tasks.completed`，按 `groupName` / `listId` 分组 | 一次 IPC，前端分组 |
| 近 7 天完成曲线 | 同上 `tasks.completed[].completedAt` 按本地日分桶 | 同上 |
| 本周完成率 | `完成 ÷（完成 + 逾期）`，与 `statistics.rate` 同口径 | 派生 |
| partial | `result.partial === true` 时逾期与完成率显示「未记录」，健康条改为虚线 + 说明 | `result.partial` |

> 约束说明：`MetricTask` **没有 `createdAt`**，因此组级只提供「完成」曲线，不提供「新增」曲线；`trends` 是全局序列、不含 `listId` 维度，组级趋势必须由 `tasks.completed` 前端分桶得到。

### 5.4 交互

- **新建项目组**：页头主按钮 → 在网格首位插入一张「新建中」卡片（输入框 + 8 色色板 + 确认 / 取消），不再常驻表单。
- **改名**：点击组名原地编辑，`Enter` 提交、`Escape` 取消，沿用现有 `onBlur` 提交逻辑与输入法合成保护。
- **改色**：8 色预设色板（`#3182CE` `#2F855A` `#C2850B` `#C53030` `#6B46C1` `#0F766E` `#8E8E93` `#D97706`）替换原生取色器，点击即提交。
- **移动项目**：卡片间拖拽（拖拽把手在项目行左侧，参考现有 `.task-drag` 实现）+ 无障碍降级「移动到 ▾」菜单；移动后调用现有 `updateList(id, { groupId })`。
- **组排序**：卡片菜单「上移 / 下移」，或拖拽组头；调用已有 `projectGroups.reorder(ids)`。
- **删除项目组**：统一确认弹层（不用 `window.confirm`），文案与侧边栏一致：「删除项目组『X』？其中项目将移到默认项目组。」；默认项目组不提供删除入口。
- **明细面板**：点击任一指标（待办 / 本周完成 / 逾期）→ 面板列出对应任务（标题 + 项目 + 日期 + 状态）；点击任务行 `selectTask(id)`；面板底部「在事件统计中查看 ›」「清除焦点」。
- **与侧边栏去重**：侧边栏保留「快速新建」；重命名 / 改色 / 排序 / 删除集中到本页，侧边栏组菜单可改为「在项目集中管理」跳转（可选，避免破坏现有行为）。

### 5.5 状态

| 场景 | 表现 |
| --- | --- |
| 无任何项目组 | 居中空态：图标 + 「还没有项目组」+ 「创建第一个项目组」主按钮 |
| 组内无项目 | 虚线占位区（见 5.2） |
| 未分组为空 | 不渲染未分组卡 |
| 加载中 | 2 张骨架卡（色点 + 标题条 + 进度条 + 3 行灰条），不显示「正在计算…」文字 |
| 统计不可用 | 卡片指标区显示「—」+ 「统计暂时无法加载，重试」链接；待办 / 逾期仍可用（来自任务快照） |
| 操作失败 | 沿用 `.inline-error`，位于页头下方 |

## 6. 事件统计页设计

### 6.1 总览层

![统计总览层](project-set-statistics/03-statistics-overview.svg)

| 区域 | 规格 |
| --- | --- |
| 页头 | 标题 + 区间 · 时区；`partial` 时右侧警示 chip「历史记录部分可用」（不再塞进副标题） |
| 吸顶筛选条 | 周期分段（日 / 周 / 月）· 区间步进（‹ 区间 › · 当前）· 项目组 / 项目 / 标签 / 优先级四个下拉；右侧说明「筛选变化即刷新，焦点保留」 |
| 焦点面包屑 | 吸顶在筛选条下方；「焦点」标签 + 若干 chip（指标 / 维度 / 桶）+「× 清除焦点」+ 右侧「明细 N 条」 |
| KPI 卡 ×4 | 新增 / 完成 / 逾期未完成 / 完成率；主数值 26px/650 + 副文案（日均或口径说明）+ 右侧迷你趋势；点击设为焦点，选中卡 2px 主色外环 +「当前焦点」徽标 |
| 主趋势图 | 新增（primary）与完成（success）双折线；y 轴 0 / 中位 / 最大三档刻度 + 浅网格；x 轴标签与数据点 1:1 对齐；**未来桶不绘制**，用浅底区域 +「未到」标注；hover 竖线 + 提示卡（日期、新增、完成、逾期）；点击数据点 → 焦点加入该日期 |
| 逾期柱图 | 每日柱状（离散计数用柱不用线）；三类桶显式区分：已记录（warning 实心）/ 未记录（虚线空框 + 文字）/ 未到（浅灰实底 + 文字）；**禁止跨缺口连线** |
| 图表配色 | 全部走 CSS 变量，禁止硬编码 hex（现状 `#3182ce` / `#198754` / `#d97706`） |

KPI 语义修正：

| KPI | 点击后的焦点 | 说明 |
| --- | --- | --- |
| 新增 | `created` | — |
| 完成 | `completed` | — |
| 逾期未完成 | `overdue` | `partial` 时整卡降饱和 + 「未记录」，不可点击 |
| 完成率 | `completed` + `overdue` 双明细（分段展示） | 修复现状「完成率点进去还是完成」的脱节 |

### 6.2 分解层与明细层

![统计分解与明细层](project-set-statistics/04-statistics-drilldown.svg)

| 区域 | 规格 |
| --- | --- |
| 分布卡 ×4 | 按项目组 / 按项目 / 按标签 / 按优先级；每行 = 名称 + 占比条 + 数量 + 百分比；按数量降序；Top 5 + 「展开其余 N 项」；选中行浅主色底；点击 → 焦点加入该维度值 |
| 项目组维度 | 新增。数据由 `tasks.completed[].groupName` 前端聚合（`statistics` 无 `groupId` 筛选，见 7 节约束） |
| 优先级维度 | 行首 4px 圆点沿用 `priority.*` 语义色，与任务列表一致 |
| 热力矩阵 | 7 行（周一…周日）× 24 列（0–23 时）；恢复使用 `heatmap[].day`；5 级色阶 + 「少 → 多」图例；点击单元格 → 焦点加入「周 X · HH 时」并真正过滤明细（修复假交互） |
| 明细表 | 列：任务 / 项目组 · 项目 / 计划日期 / 预计 / 实际投入 / 完成时间 / 状态；表头可排序；默认按时间倒序；每页 50 条 +「加载更多」；点击行 `selectTask(id)` |
| 已归档 / 已删除 | 行内显示状态徽标且不可打开，替代现状的 `notice` 文本提示 |
| 空态 | 区分「该周期没有对应任务」与「该时段历史记录尚不完整」两种文案 |

### 6.3 加载 / 错误

- 加载：骨架（4 个 KPI 块 + 2 个图块 + 3 个条形块），筛选条与焦点面包屑保持可见，避免跳版。
- 错误：保留筛选条与面包屑，内容区显示「统计暂时无法加载」+「重试」按钮（沿用现有文案）。
- `busy` 期间禁用图表与分布的点击，避免用旧数据下钻。

## 7. 数据与实现映射（可行性）

### 7.1 阶段一：零后端改动

| UI 元素 | 数据来源 | 派生方式 |
| --- | --- | --- |
| 项目集：待办 / 逾期 | `useTaskStore(s => s.tasks)` + `lists` | 按 `listId → groupId` 分组，前端过滤 |
| 项目集：本周完成 / 完成率 / 7 日曲线 | `features.statistics({ mode:'week', date, timeZone })` | `tasks.completed` 按 `groupName` 分组，`completedAt` 按日分桶；`tasks.overdue` 计数 |
| 项目集：汇总条 | 同上 + 任务快照 | 全局聚合 |
| 项目集：明细面板 | 任务快照（待办 / 逾期）；`tasks.completed`（完成） | 前端过滤 |
| 统计：KPI | `result.created / completed / overdue / rate` | 直接使用 |
| 统计：日均 | `trends` 非空桶均值 | 前端派生 |
| 统计：主趋势 / 逾期柱 | `result.trends` | `null` 显式分三类：未记录 / 未到 / 有值 |
| 统计：项目组分布 | `result.tasks.completed[].groupName` | 前端聚合 |
| 统计：项目 / 标签 / 优先级分布 | `result.lists / tags / priorities` | 直接使用，补占比 |
| 统计：热力矩阵 | `result.heatmap`（`day` + `hour` + `count`） | 前端补齐 7 × 24 空格 |
| 统计：明细表 | `result.tasks[metric]` | 直接使用 `MetricTask` 字段 |
| 焦点 / 跨页筛选 | `uiStore` 新增字段 | 纯前端状态 |

### 7.2 已知约束（设计已规避）

1. `StatisticsQuery` 只支持 `listId` / `tagId` / `priority`，**没有 `groupId`**。因此统计页「项目组」筛选只能作用于明细与分布（前端过滤 `groupName`），趋势与 KPI 仍为全局；界面上需在趋势图标题旁标注「趋势：全部项目」，避免误读。
2. `MetricTask` 无 `createdAt`，无法按项目组给出「新增」曲线。
3. `trends` 无 `listId` 维度，组级趋势必须由 `tasks.completed` 分桶。
4. `rate` 口径为 `completed / (completed + overdue)`，`partial` 时为 `null`——UI 不得自行用其他公式补齐。

### 7.3 阶段二（可选，需后端改动）

| 增强 | 需要的改动 |
| --- | --- |
| 统计页按项目组筛选趋势与 KPI | `types/features.ts` 的 `StatisticsQuery` 增加 `groupId?`；`statistics.ts` 的 `selected()` 与 `distribution()` 增加分组判定 |
| 环比（较上一周期） | 视图层再发一次上一周期 `statistics` 调用即可，**无需后端改动**，但增加一次 IPC，建议放 P2 |
| 组级「新增」曲线 | `MetricTask` 增加 `createdAt` 字段 |

## 8. 视觉 token 与样式约束

沿用现有变量，仅新增 3 个语义色（与 `docs/flow-display-redesign.md` 保持一致，避免两套）：

```css
:root {
  --success: 150 48% 35%;            /* ≈ #2F855A */
  --warning: 40 89% 40%;             /* ≈ #C2850B */
  --warning-foreground: 40 89% 26%;  /* ≈ #9A6B00，徽标文字，保证对比度 */
}
.dark {
  --success: 150 45% 60%;
  --warning: 40 85% 62%;
  --warning-foreground: 40 85% 82%;
}
```

| 用途 | 颜色 |
| --- | --- |
| 新增 | `--primary` |
| 完成 | `--success` |
| 逾期 | `--warning` |
| 未记录 / 未到 | `--muted` / `--border` + 虚线或浅底 |
| 优先级 | 沿用 `priority.*` 语义色 |

其他约束：

- 图表 SVG 的 `stroke` / `fill` 一律使用 `currentColor` 或 CSS 变量，禁止硬编码 hex；暗色主题需截图核对。
- 数值统一 `font-variant-numeric: tabular-nums`，避免刷新时抖动。
- 卡片：1px `--border` + 12px 圆角 + 现有轻阴影；间距用 8 的倍数；页面最大宽度沿用 `--feature-max-width`。
- 建议新增类名前缀 `pset-*`（项目集）与 `stat-*`（统计），**不修改** `.feature-page` / `.feature-heading` / `.feature-toolbar` 的现有定义。
- 动效仅保留：焦点切换 120ms、面板展开 160ms、骨架闪烁；`prefers-reduced-motion` 下关闭。

## 9. 边界与异常清单

| 场景 | 期望表现 |
| --- | --- |
| 无项目组 / 组内无项目 / 未分组为空 | 见 5.5 |
| 项目名或组名超长 | 单行省略号，hover 显示完整名称；不撑破卡片 |
| 项目数量很多（单组 > 20） | 组卡片内列表区域最大高 240px + 内部滚动，卡片高度不无限增长 |
| 项目组很多（> 12） | 网格纵向堆叠，页面整体滚动；不要求虚拟滚动但不得卡顿 |
| `partial = true` | 逾期与完成率显示「未记录」；逾期柱图缺口为虚线空框；相关焦点降级 |
| 未来桶 | 主趋势不绘制，逾期柱图为浅底「未到」 |
| 某周期完全没有数据 | 图表区显示「该周期没有数据」；分布显示「暂无覆盖范围内的数据」（沿用现有文案） |
| 任务已归档 / 已删除 | 明细行显示状态徽标，不可打开 |
| 明细 > 50 条 | 分页 /「加载更多」，不一次性渲染全部 |
| 统计 IPC 失败 | 保留筛选条与焦点，内容区错误态 + 重试 |
| 项目集统计失败 | 卡片仅显示待办 / 逾期（任务快照），完成类指标显示「—」+ 重试 |
| 拖拽移动到默认项目组 / 未分组 | 允许；拖到未分组卡等价于 `groupId: null` |
| 删除项目组 | 项目迁至默认项目组（现有后端行为），确认弹层必须说明 |
| 深色主题 | 3 个新增 token 生效，图表与徽标对比度达标 |

## 10. 可访问性与性能

- 所有可下钻元素是 `<button>`，带 `aria-pressed`（KPI / 分布行 / 热力单元格）与明确 `aria-label`（如「完成 · 研发 · 6 件」）。
- 焦点面包屑使用 `aria-live="polite"`，焦点变化时播报「焦点：完成，项目组研发，明细 4 条」。
- 图表提供 `sr-only` 文本摘要（如「本周新增 12 件、完成 9 件，12-04 最高」），`role="img"` + `aria-label` 保留。
- 键盘：Tab 顺序为 筛选条 → 焦点面包屑 → KPI → 图表数据点 → 分布 → 热力 → 明细表；`Escape` 清除焦点。
- **禁止 `<button>` 嵌套**（HTML 非法）：卡片 / 表格行采用「容器 + 同级交互元素」结构。
- 派生计算全部 `useMemo`；禁止为每行单独订阅 store，整页订阅一次。
- 项目集页只发 **1 次** `statistics` 调用；统计页保持现有 1 次调用，不新增轮询或订阅通道。
- 焦点状态为局部 state（`Set` / 单对象），不写数据库、不持久化。

## 11. 实施建议

### P0（结构与正确性）

1. 统计页：焦点面包屑 + 修正 KPI 语义 + 趋势图坐标轴与 `null` 三态 + 分布改条形 + 明细表。
2. 项目集页：卡片化 + 指标三联 + 健康条 + 未分组虚线卡 + 页头新建入口。

### P1（效率与衔接）

3. 项目集页拖拽移动、8 色色板、组排序、统一确认弹层。
4. 热力图恢复 `day × hour` 并让点击真正过滤明细。
5. 跨页跳转（携带筛选与焦点）与 `uiStore` 焦点状态。

### P2（可选增强）

6. 环比、项目组筛选趋势（需后端）、组级新增曲线（需 `createdAt`）。

### 改动范围建议（供实现方约束，未实施）

- 允许：`src/renderer/features/project-management/**`、`src/renderer/features/statistics/**`（可重写 / 新增组件）、`src/renderer/styles/globals.css` 中新增 `pset-*` / `stat-*` 规则、`src/renderer/features/settings/uiStore.ts` 新增焦点字段。
- 谨慎：`Sidebar.tsx`（仅在去重方案确定后调整菜单项）。
- 禁止（阶段一）：`types/**`、`src/main/**`、`src/preload/index.ts`、任何 IPC 通道；禁止新增 npm 依赖（图表继续用原生 SVG）；禁止修改 `.feature-page` / `.feature-heading` / `.feature-toolbar` 现有定义。

## 12. 验收清单

- [ ] 两页均具备「筛选 / 周期条 → 概览 → 分解 → 明细」四层结构，概览层不出现任务标题堆叠
- [ ] 任意时刻只有一个焦点，面包屑常驻且可清除；切换筛选后焦点与明细一致
- [ ] 「完成率」下钻不再等同于「完成」；`dueOpen` 无孤立分支
- [ ] 趋势图有 y 轴刻度，x 轴标签与数据点对齐，未来桶不绘制，缺口不连线
- [ ] 逾期柱图能区分「已记录 / 未记录 / 未到」
- [ ] 分布有占比条与百分比，Top N 与折叠可用
- [ ] 热力图为 7 × 24 矩阵，点击单元格真正过滤明细
- [ ] 明细表含项目组、计划日期、预计、实际投入、完成时间、状态，可排序可分页
- [ ] 项目集卡片含项目数、待办、完成、逾期、完成率与 7 日完成曲线，口径与统计服务一致
- [ ] 组可排序、可拖拽移动项目、可原地改名、可用色板改色；删除有统一确认弹层
- [ ] `partial`、空态、加载骨架、错误重试四类状态均有明确表现，无跳版
- [ ] 图表颜色全部走 CSS 变量，亮 / 暗主题截图核对通过
- [ ] 无 `<button>` 嵌套；键盘可完整走完「浏览 → 选焦点 → 看明细 → 打开详情」；`npm run lint` 通过
- [ ] 未新增依赖、未新增 IPC（阶段一），项目集页只发 1 次 `statistics` 调用

---

# 第二部分：开发实现约束（交付实现方）

> 本部分为**可直接执行的实现规约**，面向实现模型 / 开发者。第 5、6 节的图 02、图 03、图 04 是**视觉验收基准**；本部分把图中隐含的约定显式化为硬性约束。**实现范围以本部分为准**：凡与第一部分（设计推导）冲突，以本部分为准；凡与图 02–04 冲突，必须在交付说明中逐条列出理由。
>
> 本次实现**包含 P0 与 P1 全部内容**（四层结构、单一焦点、项目集卡片化、拖拽移动、色板、组排序、统一确认弹层、热力图二维化与真实过滤、跨页跳转）。**不实现 P2**（环比、项目组筛选趋势、组级新增曲线）。

## 13. 参考图与验收基准

| 图 | 绝对路径 | 用途 |
| --- | --- | --- |
| **02 项目集总览** | `e:\Personal Data\todo-\docs\project-set-statistics\02-portfolio-board.svg` | 页头、汇总条、组卡片、未分组虚线卡、右侧明细面板、8 项标注 |
| **03 统计总览层** | `e:\Personal Data\todo-\docs\project-set-statistics\03-statistics-overview.svg` | 吸顶筛选条、焦点面包屑、KPI 卡、主趋势图、逾期柱图、6 项标注 |
| **04 统计分解与明细层** | `e:\Personal Data\todo-\docs\project-set-statistics\04-statistics-drilldown.svg` | 三个分布卡、7×24 热力矩阵、优先级卡、明细表、5 项标注 |
| 01 现状（仅对照） | `e:\Personal Data\todo-\docs\project-set-statistics\01-current.svg` | 现状问题对照，**不要按此实现** |

实现前置动作：先打开图 02、03、04 逐项对照，再动手写代码。图中 hex 色值仅为示意，**实现时一律走 CSS 变量**（第 19 节）。图中示例数据（组名、项目名、数值、日期）仅为版式示意，不要求复现。

## 14. 改动范围

### 14.1 允许改动（白名单）

- `src/renderer/features/project-management/ProjectManagement.tsx`（可重写）
- `src/renderer/features/project-management/` 下**新增**文件，建议命名：
  - `portfolioDerive.ts`（纯派生，无副作用）
  - `ProjectGroupCard.tsx`、`GroupDetailPanel.tsx`、`GroupCreateCard.tsx`、`GroupConfirmDialog.tsx`、`ColorSwatches.tsx`
- `src/renderer/features/statistics/StatisticsView.tsx`（可重写）
- `src/renderer/features/statistics/` 下**新增**文件，建议命名：
  - `statisticsDerive.ts`（纯派生）
  - `StatFilterBar.tsx`、`StatFocusBar.tsx`、`StatKpiRow.tsx`、`TrendChart.tsx`、`OverdueBarChart.tsx`、`DistributionCard.tsx`、`HourHeatmap.tsx`、`StatTaskTable.tsx`、`StatSkeleton.tsx`
- `src/renderer/styles/globals.css`：**仅允许新增** `pset-*` / `stat-*` 规则与第 19.1 节列出的 3 个 token；**不得修改或删除任何现有选择器**
- `src/renderer/features/settings/uiStore.ts`：**仅允许新增** `statisticsFocus` 字段与 `setStatisticsFocus` setter（用于跨页跳转），不得改动现有字段语义

### 14.2 禁止事项

- 禁止修改 `types/**`、`src/main/**`、`src/preload/index.ts`、任何 IPC 通道与 `validated-ipc.ts`
- 禁止新增 npm 依赖；禁止引入 chart.js / recharts / d3 / echarts 等图表库（图表一律原生 SVG + HTML）
- 禁止修改其他视图（今天、任务总览、看板、日历、流程总览、昨日小结、四象限、回收站、任务详情）及其样式
- 禁止修改 `Sidebar.tsx`、`MainLayout.tsx`
- 禁止修改共享类 `.feature-page` / `.feature-heading` / `.feature-toolbar` / `.metric-grid` / `.metric-cell` / `.distribution` / `.chart-section` / `.chart-legend` / `.chart-labels` / `.hour-grid` / `.statistics-grid` / `.detail-small-input` / `.inline-error` 的现有定义（**新增类不得覆盖这些选择器**）
- 禁止硬编码颜色 hex（例外：8 色色板常量、`priority.*` 语义色引用）
- 禁止 `<button>` 内嵌 `<button>` / `<select>` / `<input>`（HTML 非法）
- 禁止新增任何 IPC 调用；`statistics` 调用次数上限：项目集页 **1 次 / 周期**，统计页 **1 次 / query**
- 禁止把任务标题列表放进概览层（KPI 卡、趋势图、分布卡内不得出现任务标题）
- 禁止把 `null` 画成 `0`；禁止跨缺口连线
- 禁止使用 `window.confirm` / `window.alert`（改用第 17.4 节确认弹层）
- 禁止使用原生 `<input type="color">`
- 禁止实现 P2 项（环比、项目组筛选趋势、组级新增曲线）
- 禁止把焦点状态写入数据库或 `localStorage`

### 14.3 必须保持的现有行为

- 数据获取仍为 `window.electronAPI.features.statistics(query)`；`query` 字段语义（`mode` / `date` / `timeZone` / `listId` / `tagId` / `priority`）不变
- 项目集 CRUD 仍走 `useListStore`：`createProjectGroup` / `updateProjectGroup` / `deleteProjectGroup` / `updateList`；**不得**绕过 store 直接调 `electronAPI`
- 组排序调用 `window.electronAPI.projectGroups.reorder(ids)`（preload 已暴露）
- 点击任务仍调用 `useUIStore.getState().selectTask(id)` 打开详情
- 现有文案必须沿用：「统计暂时无法加载，请重试。」「暂无覆盖范围内的数据」「该周期没有对应任务」「该时段的历史记录尚不完整」「项目列表加载失败，请重试。」
- `role="status"` / `role="alert"` / `aria-label` 约定保持；输入法合成保护（`e.nativeEvent.isComposing`）保持
- 统计页数据刷新仍由 `query` 变化触发（`useEffect` 依赖 `JSON.stringify(query)`），禁止改为轮询或新增订阅
- 统计页「项目 / 标签 / 优先级」三个筛选的**取值与语义不变**（含 `inbox` = 无项目、`__none__` = 无标签、`0` = 无优先级）

## 15. 数据派生（纯函数，无副作用）

### 15.1 `portfolioDerive.ts`

```ts
import type { List, ProjectGroup, Task } from '../../../../types/models';
import type { StatisticsResult } from '../../../../types/features';

export type PortfolioMetric = 'todo' | 'completed' | 'overdue';

export interface ProjectRow {
  id: string;
  name: string;
  color: string | null;
  todoCount: number;
  overdueCount: number;
  completedWeek: number;
  totalCount: number;          // 该项目全部未归档未删除任务数（用于迷你进度条分母）
}

export interface GroupCard {
  id: string;                  // 项目组 id；未分组固定为 '__ungrouped__'
  name: string;
  color: string | null;
  isDefault: boolean;          // id === 'default-group'
  isUngrouped: boolean;
  sortOrder: number;
  projects: ProjectRow[];
  todoCount: number;
  overdueCount: number;
  completedWeek: number;
  completionRate: number | null;   // partial 或分母为 0 时为 null
  sparkline: number[];             // 固定长度 7，对应 weekDays
}

export interface PortfolioSummary {
  groupCount: number; projectCount: number;
  todoCount: number; overdueCount: number; completedWeek: number;
  completionRate: number | null;
}

export interface PortfolioInput {
  groups: ProjectGroup[];
  lists: List[];
  tasks: Task[];
  stats: StatisticsResult | null;   // 加载中 / 失败时为 null
  today: string;                    // 本地日 yyyy-MM-dd
  weekDays: string[];               // 周期内 7 个本地日（mode='week'）；mode='month' 时为周期内全部日期
}

export function buildPortfolio(input: PortfolioInput): { cards: GroupCard[]; summary: PortfolioSummary };
```

判定规则（逐条实现）：

| 字段 | 规则 |
| --- | --- |
| 项目过滤 | 排除 `lists` 中 `id === 'inbox'`；未分组 = `groupId` 为空 / null |
| `todoCount` | `status === 'todo'` 且 `!isArchived` 且 `!deletedAt` 且 `listId` 属于该组 |
| `overdueCount` | 上述待办中 `dueDate` 存在且 `dueDate < today`（字符串比较，本地日） |
| `totalCount` | 该项目未归档未删除任务数（不限状态） |
| `completedWeek` | `stats.tasks.completed` 按 `listId` 归组计数；`stats === null` 时为 0 |
| `sparkline` | `stats.tasks.completed[].completedAt` 按本地日 `yyyy-MM-dd` 分桶，映射到 `weekDays`，缺省 0；`stats === null` 时全 0 |
| `completionRate` | `stats === null` 或 `stats.partial` 或 `completedWeek + overdueCount === 0` → `null`；否则 `completedWeek / (completedWeek + overdueCount)` |
| 组排序 | `sortOrder` 升序；未分组恒在最后 |
| 组内项目排序 | `List.sortOrder` 升序；**禁止按名称排序** |
| `summary` | 各卡求和；`completionRate` 用汇总值按同一公式计算 |

### 15.2 `statisticsDerive.ts`

```ts
import type { MetricBucket, MetricTask, StatisticsResult, TrendPoint } from '../../../../types/features';

export type StatMetric = 'created' | 'completed' | 'overdue' | 'rate';

export interface StatFocus {
  metric: StatMetric;
  groupName: string | null;   // '__ungrouped__' 表示未分组
  listId: string | null;
  tagId: string | null;
  priority: number | null;
  day: string | null;         // yyyy-MM-dd，趋势桶 / 柱图点击
  weekday: number | null;     // 0=周一 … 6=周日
  hour: number | null;        // 0–23
}

export const EMPTY_FOCUS: StatFocus = { metric: 'completed', groupName: null, listId: null, tagId: null, priority: null, day: null, weekday: null, hour: null };

export type BucketState = 'value' | 'unrecorded' | 'future';

export interface TrendPointView extends TrendPoint { state: BucketState; overdueState: BucketState; }

export interface HeatCell { weekday: number; hour: number; count: number; taskIds: string[]; }

export function buildTrendView(result: StatisticsResult): TrendPointView[];
export function buildGroupDistribution(result: StatisticsResult): MetricBucket[];
export function buildHeatmap(result: StatisticsResult): HeatCell[];              // 7 × 24 = 168 格，补零
export function selectTasks(result: StatisticsResult, focus: StatFocus): { completed: MetricTask[]; overdue: MetricTask[]; created: MetricTask[] };
export function trendMax(points: TrendPointView[], keys: ('created' | 'completed')[]): number;
export function overdueMax(points: TrendPointView[]): number;
export function dailyAverage(total: number, points: TrendPointView[]): number;   // 除以非 future 桶数，最少 1
```

判定规则：

| 项 | 规则 |
| --- | --- |
| `state` | `created === null && completed === null && overdue === null` → `'future'`；否则 `'value'` |
| `overdueState` | `state === 'future'` → `'future'`；`overdue === null` → `'unrecorded'`；否则 `'value'` |
| `trendMax` | `Math.max(1, ...所有 created / completed 数值)` |
| `overdueMax` | `Math.max(1, ...所有 overdue 数值)` |
| y 轴刻度 | 0 / `Math.ceil(max / 2)` / `max` 三档 |
| `buildGroupDistribution` | 由 `result.tasks.completed[].groupName` 聚合（缺失记为 `未分组`），`taskIds` 收集 id，按 `count` 降序、`key` 升序 |
| `buildHeatmap` | `weekday` 由 `heatmap[].day` 换算（周一=0）；输出固定 168 格，`count=0` 的格也返回 |
| `selectTasks` | `metric='rate'` → `completed` + `overdue` 两段；其余取 `result.tasks[metric]`；再依次按 `groupName` / `listId` / `tagId` / `priority` / `day`（`completedAt` 本地日）/ `weekday` + `hour`（`completedAt` 本地时与周几）过滤；`tagId` 命中用 `result.tags` 的 `taskIds` 交集 |
| 明细默认排序 | `completed` 按 `completedAt` 降序；`created` / `overdue` 按 `dueDate` 升序、`plannedDate` 升序兜底；`rate` 两段各自排序 |

> `MetricTask` **没有 `createdAt` 与 `tags`**，因此「按日下钻」仅对 `completed` / `overdue` 生效；`created` 焦点下 `day` 过滤不生效（面包屑仍显示该日期，明细区显示「该指标不支持按日期下钻」提示）。

## 16. 布局常量（必须与图 02–04 一致）

### 16.1 项目集页

| 项 | 值 |
| --- | --- |
| 汇总条 | 最小高 56px，圆角 12px，`hsl(var(--muted) / .35)` 底；4 项指标 + 右侧周期切换（本周 / 本月） |
| 主体 | `display: grid; grid-template-columns: minmax(0,1fr) 312px; gap: 16px`；**无焦点时不渲染明细面板，主体为单列** |
| 卡片网格 | `grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px`；`@media (max-width: 1100px)` → 单列 |
| 卡片 | `padding: 16px`；`border-radius: 12px`；`border: 1px solid hsl(var(--border))`；最小高 252px |
| 项目列表区 | `max-height: 240px; overflow: auto` |
| 色点 | 组 8px 圆点；项目 4px 圆点 |
| 健康条 | 高 6px，圆角 3px，底色 `hsl(var(--border))` |
| 迷你趋势 | 宽 104px、高 32px、1.5px 折线、无坐标轴、无填充 |
| 项目行迷你条 | 宽 56px、高 5px |
| 明细面板 | 宽 312px，与网格等高拉伸；任务行最小高 56px |
| 未分组卡 | `border: 1px dashed hsl(var(--muted-foreground) / .5)`，无底色，不显示健康条 |

### 16.2 统计页

| 项 | 值 |
| --- | --- |
| 筛选条 | `position: sticky; top: 0; z-index: 3`；高 46px；圆角 10px |
| 焦点面包屑 | `position: sticky; top: 54px; z-index: 2`；高 36px；圆角 9px；`hsl(var(--accent))` 底 + `hsl(var(--primary) / .35)` 边框 |
| KPI 行 | `grid-template-columns: repeat(4, minmax(0,1fr)); gap: 16px`；卡片最小高 100px；`< 900px` → 2 列 |
| 图表行 | `grid-template-columns: minmax(0, 2.3fr) minmax(0, 1fr); gap: 16px`；最小高 268px；`< 900px` → 单列 |
| 分布行 | `grid-template-columns: repeat(3, minmax(0,1fr)); gap: 16px`；`< 900px` → 单列 |
| 热力 + 优先级行 | `grid-template-columns: minmax(0, 1.9fr) minmax(0, 1fr); gap: 16px`；`< 900px` → 单列 |
| 热力单元格 | 宽 22px、高 18px、间距 3px；行标签宽 40px（右对齐）；列标签只标 0 / 3 / 6 / 9 / 12 / 15 / 18 / 21 |
| 分布条形 | 条高 12px、圆角 6px、轨道宽为卡片内容宽的固定比例（按图 04 约 52%）；数量右对齐，百分比最右 |
| 明细表 | 列宽：任务 34% / 项目组·项目 18% / 计划日期 9% / 预计 8% / 实际投入 9% / 完成时间 10% / 状态 8%；表头固定；每页 50 条 |

## 17. 组件与 DOM 结构约束

### 17.1 项目集卡片（禁止嵌套交互元素）

```html
<article class="pset-card" data-state="default|ungrouped">
  <header class="pset-card-head">
    <span class="pset-dot" style="background: …"></span>
    <button type="button" class="pset-group-name">研发</button>          <!-- 点击进入原地编辑 -->
    <input class="pset-group-input" hidden />                             <!-- 编辑态 -->
    <span class="pset-card-meta">3 个项目 · 待办 18</span>
    <button type="button" class="pset-card-menu" aria-label="管理项目组：研发">⋯</button>
  </header>
  <div class="pset-health">
    <span>本周完成率</span>
    <div class="pset-health-bar"><i style="width: 78%"></i></div>
    <strong>78%</strong>
  </div>
  <div class="pset-metrics">
    <button type="button" class="pset-metric" aria-pressed="false">…待办…</button>
    <button type="button" class="pset-metric" aria-pressed="false">…本周完成…</button>
    <button type="button" class="pset-metric" aria-pressed="false">…逾期未完成…</button>
    <svg class="pset-spark" role="img" aria-label="近 7 天完成 14 件">…</svg>
  </div>
  <ul class="pset-projects">
    <li class="pset-project">
      <span class="pset-drag" aria-hidden="true"></span>
      <button type="button" class="pset-project-main">接口重构</button>     <!-- 打开项目 -->
      <span class="pset-project-meta">待办 8</span>
      <div class="pset-project-bar"><i></i></div>
      <button type="button" class="pset-project-move" aria-label="移动项目：接口重构">移动到 ▾</button>
    </li>
  </ul>
  <footer class="pset-card-foot">
    <button type="button" class="pset-add">＋ 添加项目</button>
    <button type="button" class="pset-jump">在事件统计中查看 ›</button>
  </footer>
</article>
```

- 「移动到」弹出的是**菜单**（列出全部项目组 + 未分组），不是常驻 `<select>`；菜单项点击后调用 `updateList(id, { groupId })`（未分组传 `null`）。
- 卡片菜单项：重命名 / 改色（展开 8 色色板）/ 上移 / 下移 / 删除（默认组与未分组不显示删除）。
- 上移 / 下移：计算新的 `groups` id 顺序后调用 `projectGroups.reorder(ids)`，随后 `fetchProjectGroups()` 刷新。
- 「＋ 添加项目」：卡片内联输入行，提交调用 `createList({ name, groupId })`。
- 「在事件统计中查看」：`setStatisticsFocus({ metric: <当前焦点指标或 completed>, groupName: <组名或 null> })` + `setCurrentView('statistics')`。

### 17.2 项目集明细面板

- 仅在存在焦点（`{ groupId, metric }`）时渲染；标题「{组名} · {指标名}」，副标题「焦点：{指标} · 项目组：{组名} · N 条」。
- 列表：标题（12px/600）+ 元信息（项目 · 截止日期 · 逾期天数）；右侧状态徽标；点击整行 `selectTask(id)`（整行是 `<button>`，无嵌套）。
- 底部：「在事件统计中查看 ›」「清除焦点」+ 说明块「单一焦点：点击其他指标或项目，本面板内容整体替换」。
- 指标 → 任务来源：`todo` / `overdue` 用任务快照；`completed` 用 `stats.tasks.completed`（按组过滤）。

### 17.3 统计页

```html
<div class="stat-page">
  <header class="feature-heading">…</header>
  <div class="stat-filterbar">…周期分段 / 步进 / 四个下拉…</div>
  <div class="stat-focusbar" aria-live="polite">…焦点 chip + 清除 + 明细 N 条…</div>
  <section class="stat-kpis">…4 × <button class="stat-kpi" aria-pressed>…</section>
  <section class="stat-charts">…TrendChart + OverdueBarChart…</section>
  <section class="stat-distributions">…3 × DistributionCard…</section>
  <section class="stat-heatrow">…HourHeatmap + 优先级 DistributionCard…</section>
  <section class="stat-detail">…StatTaskTable…</section>
</div>
```

- **趋势图（`TrendChart`）**：SVG 使用真实像素坐标系（**禁止** `viewBox="0 0 100 100"` + `preserveAspectRatio="none"`）；`viewBox` 宽度取容器实测宽度（`ResizeObserver`），高度固定 180px；x 坐标 = `plotLeft + i * (plotWidth / (n - 1))`，**x 轴标签与数据点使用同一坐标**（禁止 flex 均分）；y 坐标 = `plotBottom - value / max * plotHeight`；仅绘制 `state === 'value'` 的点，**`future` 与 `unrecorded` 处必须断线**（拆成多段 `polyline`）；future 区域用 `hsl(var(--muted) / .35)` 矩形 + 虚线左边界 + 「未到」文字；hover / focus 显示竖线与提示卡（日期、新增、完成、逾期）；每个数据点是可聚焦的 `<circle tabindex="0" role="button">` 或覆盖一层透明 `<rect>` 命中区。
- **逾期柱图（`OverdueBarChart`）**：柱宽 = `plotWidth / n * 0.62`；三类桶：`value` → `hsl(var(--warning))` 实心；`unrecorded` → 虚线空框 + 上方「未记录」；`future` → `hsl(var(--muted) / .35)` 实底 + 上方「未到」；柱顶显示数值。
- **分布卡（`DistributionCard`）**：每行是 `<button class="stat-dist-row" aria-pressed>`，内含名称 + 轨道 + 填充 + 数量 + 百分比；条宽 = `count / maxCount * 100%`（`maxCount` 为本卡最大值，最少 1）；Top 5 + 「展开其余 N 项」；`count === 0` 的行只显示轨道与 0。
- **热力（`HourHeatmap`）**：168 个 `<button class="stat-heat-cell" aria-pressed>`，`aria-label="周三 14 时 · 完成 3 件"`；5 级色阶：count=0 → `hsl(var(--muted) / .5)`；否则 `hsl(var(--success))` 透明度按 `0.15 / 0.3 / 0.5 / 0.7 / 0.9` 五档（按 `count / maxCount` 分位）；右上角图例「少 → 多」5 个色块；点击 → 焦点写入 `weekday` + `hour`（再次点击同一格取消）。
- **明细表（`StatTaskTable`）**：`<table>` + `<thead>`（可排序表头为 `<button>`）+ `<tbody>`；行内**不嵌套**按钮，整行是 `<tr>`，首列任务名是 `<button>`；状态列为徽标（已完成 success / 待办 warning / 已归档·已删除 muted）；已归档或已删除行不可点击并显示提示文案；分页为「加载更多」（每次 +50），显示「显示 M / N 条」。
- **KPI 卡**：`aria-pressed` 标记焦点；`partial` 时 `overdue` 与 `rate` 卡 `aria-disabled="true"`、降饱和、显示「未记录」，点击无效。

### 17.4 确认弹层

- 用 `<dialog>` 或 `role="dialog" aria-modal="true"` 的自建弹层，**禁止** `window.confirm`。
- 文案与侧边栏保持一致：「删除项目组『X』？其中项目将移到默认项目组。」
- 按钮：取消（默认焦点）/ 删除（`destructive`）；`Escape` 关闭；删除成功后调用 `deleteProjectGroup(id)`。

### 17.5 图标

统一 `lucide-react`，尺寸 12–16px：`Plus`、`MoreHorizontal`、`Trash2`、`ArrowUpDown`、`ChevronUp`、`ChevronDown`、`ChevronLeft`、`ChevronRight`、`X`、`ExternalLink`、`AlertTriangle`、`Folder`、`Inbox`。

## 18. 状态矩阵（必须逐格实现）

### 18.1 项目集

| 状态 | 表现 |
| --- | --- |
| 健康条 ≥ 80% | 填充 `--success` |
| 健康条 40%–80% | 填充 `--primary` |
| 健康条 < 40% | 填充 `--warning` |
| `completionRate === null` | 不填充，条改为虚线边框，文案「未记录」 |
| `overdueCount > 0` | 数值用 `--warning` |
| `overdueCount === 0` | 数值用 `--muted-foreground` |
| 指标三联选中 | 2px `hsl(var(--primary) / .45)` 外环 |
| 统计不可用 | 完成类指标显示「—」，健康条显示「未记录」，迷你趋势不绘制 |
| 未分组卡 | 虚线边框、无健康条、文案「尚未归入任何项目组，暂无完成率」 |

### 18.2 统计

| 状态 | 表现 |
| --- | --- |
| KPI 默认 | 1px `--border`，白底 |
| KPI 选中 | 2px `--primary` 外环 + 右上「当前焦点」徽标 |
| KPI 禁用（partial 的 overdue / rate） | 降饱和、`aria-disabled`、数值「未记录」、不可点击 |
| 趋势点 `value` | 3px 圆点 + 折线 |
| 趋势点 `unrecorded` | 不断线补点；x 轴标签下加虚线标记 |
| 趋势点 `future` | 不绘制；future 区域浅底 + 「未到」 |
| 柱图 `value` / `unrecorded` / `future` | 见 17.3 |
| 分布行选中 | `hsl(var(--accent))` 底 + `aria-pressed="true"` |
| 热力单元格选中 | 2px `--primary` 外环 |
| 焦点为空 | 面包屑显示「焦点：未选择 · 点击 KPI、图表或分布开始下钻」，明细区显示「选择上方任意指标查看明细」 |

## 19. 样式约束

### 19.1 Token（仅新增这 3 个，亮 / 暗成对）

```css
:root {
  --success: 150 48% 35%;
  --warning: 40 89% 40%;
  --warning-foreground: 40 89% 26%;
}
.dark {
  --success: 150 45% 60%;
  --warning: 40 85% 62%;
  --warning-foreground: 40 85% 82%;
}
```

### 19.2 样式骨架（`globals.css` 末尾追加，可直接落地）

```css
/* ===== 项目集 ===== */
.pset-summary { display:flex; flex-wrap:wrap; align-items:center; gap:24px; min-height:56px; padding:10px 16px; margin:16px 0; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--muted) / .35); }
.pset-summary-item span { display:block; font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-summary-item strong { font-size:17px; font-weight:650; font-variant-numeric:tabular-nums; }
.pset-summary-item.is-warning strong { color:hsl(var(--warning)); }
.pset-summary-period { margin-left:auto; }
.pset-body { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; }
.pset-body.has-focus { grid-template-columns:minmax(0,1fr) 312px; }
.pset-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
.pset-card { display:flex; flex-direction:column; gap:12px; min-height:252px; padding:16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); box-shadow:0 3px 12px hsl(225 40% 18% / .03); }
.pset-card.is-ungrouped { border-style:dashed; border-color:hsl(var(--muted-foreground) / .5); background:transparent; box-shadow:none; }
.pset-card-head { display:flex; align-items:center; gap:8px; min-height:24px; }
.pset-dot { width:8px; height:8px; flex:none; border-radius:50%; }
.pset-group-name { font-size:14px; font-weight:600; text-align:left; }
.pset-group-input { flex:1; min-width:0; height:28px; padding:4px 8px; border:1px solid hsl(var(--primary)); border-radius:6px; background:hsl(var(--background)); font-size:13px; }
.pset-card-meta { margin-left:auto; font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-card-menu { width:24px; height:24px; display:grid; place-items:center; border-radius:6px; color:hsl(var(--muted-foreground)); }
.pset-health { display:flex; align-items:center; gap:8px; font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-health-bar { flex:1; height:6px; border-radius:3px; background:hsl(var(--border)); overflow:hidden; }
.pset-health-bar > i { display:block; height:100%; background:hsl(var(--primary)); }
.pset-health[data-level='high'] .pset-health-bar > i { background:hsl(var(--success)); }
.pset-health[data-level='low'] .pset-health-bar > i { background:hsl(var(--warning)); }
.pset-health.is-unknown .pset-health-bar { background:transparent; border:1px dashed hsl(var(--border)); }
.pset-health strong { font-size:11px; font-weight:600; color:hsl(var(--foreground)); font-variant-numeric:tabular-nums; }
.pset-metrics { display:flex; align-items:flex-end; gap:16px; }
.pset-metric { display:flex; flex-direction:column; gap:2px; min-width:64px; padding:4px 6px; border-radius:8px; text-align:left; }
.pset-metric strong { font-size:18px; font-weight:650; font-variant-numeric:tabular-nums; }
.pset-metric span { font-size:10px; color:hsl(var(--muted-foreground)); }
.pset-metric.is-warning strong { color:hsl(var(--warning)); }
.pset-metric.is-zero strong { color:hsl(var(--muted-foreground)); }
.pset-metric[aria-pressed='true'] { box-shadow:0 0 0 2px hsl(var(--primary) / .45); }
.pset-spark { width:104px; height:32px; margin-left:auto; }
.pset-projects { display:flex; flex-direction:column; gap:6px; max-height:240px; margin:0; padding:0; overflow:auto; list-style:none; border-top:1px solid hsl(var(--border)); padding-top:12px; }
.pset-project { display:flex; align-items:center; gap:8px; min-height:28px; }
.pset-drag { width:12px; flex:none; cursor:grab; color:hsl(var(--muted-foreground)); opacity:0; }
.pset-project:hover .pset-drag, .pset-project:focus-within .pset-drag { opacity:.6; }
.pset-project-main { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13px; text-align:left; }
.pset-project-meta { font-size:11px; color:hsl(var(--muted-foreground)); font-variant-numeric:tabular-nums; }
.pset-project-bar { width:56px; height:5px; flex:none; border-radius:2.5px; background:hsl(var(--border)); overflow:hidden; }
.pset-project-bar > i { display:block; height:100%; background:hsl(var(--primary)); }
.pset-project-move { opacity:0; font-size:10px; color:hsl(var(--primary)); }
.pset-project:hover .pset-project-move, .pset-project:focus-within .pset-project-move { opacity:1; }
.pset-card-foot { display:flex; align-items:center; justify-content:space-between; margin-top:auto; font-size:11px; }
.pset-card-foot button { color:hsl(var(--primary)); }
.pset-empty-drop { display:grid; place-items:center; min-height:56px; border:1px dashed hsl(var(--muted-foreground) / .4); border-radius:8px; font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-panel { display:flex; flex-direction:column; gap:10px; padding:16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); }
.pset-panel-row { display:flex; flex-direction:column; gap:4px; padding:10px 0; border-top:1px solid hsl(var(--border)); text-align:left; }
.pset-panel-row strong { font-size:12px; font-weight:600; }
.pset-panel-row span { font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-panel-note { padding:12px; border-radius:8px; background:hsl(var(--muted) / .5); font-size:11px; color:hsl(var(--muted-foreground)); }
.pset-swatches { display:flex; flex-wrap:wrap; gap:6px; }
.pset-swatch { width:20px; height:20px; border-radius:50%; border:2px solid transparent; }
.pset-swatch[aria-pressed='true'] { border-color:hsl(var(--foreground)); }
.pset-dialog { max-width:420px; padding:20px; border-radius:12px; border:1px solid hsl(var(--border)); background:hsl(var(--card)); }
.pset-dialog-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:16px; }

/* ===== 事件统计 ===== */
.stat-filterbar { position:sticky; top:0; z-index:3; display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-height:46px; padding:8px 12px; margin:12px 0 8px; border:1px solid hsl(var(--border)); border-radius:10px; background:hsl(var(--background)); }
.stat-segmented { display:inline-flex; border:1px solid hsl(var(--border)); border-radius:6px; overflow:hidden; }
.stat-segmented button { padding:5px 12px; font-size:11px; }
.stat-segmented button[aria-pressed='true'] { background:hsl(var(--primary)); color:hsl(var(--primary-foreground)); }
.stat-filterbar select { min-height:30px; padding:4px 8px; border:1px solid hsl(var(--border)); border-radius:6px; background:hsl(var(--background)); font-size:11px; }
.stat-filterbar .stat-hint { margin-left:auto; font-size:11px; color:hsl(var(--muted-foreground)); }
.stat-focusbar { position:sticky; top:54px; z-index:2; display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-height:36px; padding:6px 12px; margin-bottom:12px; border:1px solid hsl(var(--primary) / .35); border-radius:9px; background:hsl(var(--accent)); font-size:11px; }
.stat-focusbar-label { font-weight:600; color:hsl(var(--primary)); }
.stat-chip { display:inline-flex; align-items:center; gap:4px; padding:2px 10px; border:1px solid hsl(var(--primary) / .35); border-radius:11px; background:hsl(var(--card)); }
.stat-focusbar-clear { color:hsl(var(--primary)); }
.stat-focusbar-count { margin-left:auto; color:hsl(var(--muted-foreground)); }
.stat-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; margin-bottom:16px; }
.stat-kpi { position:relative; display:flex; flex-direction:column; gap:4px; min-height:100px; padding:14px 16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); text-align:left; }
.stat-kpi[aria-pressed='true'] { border-color:hsl(var(--primary)); box-shadow:0 0 0 2px hsl(var(--primary) / .45); }
.stat-kpi[aria-disabled='true'] { opacity:.6; cursor:default; }
.stat-kpi-label { font-size:12px; color:hsl(var(--muted-foreground)); }
.stat-kpi-value { font-size:26px; font-weight:650; font-variant-numeric:tabular-nums; }
.stat-kpi-value.is-warning { color:hsl(var(--warning)); }
.stat-kpi-sub { font-size:11px; color:hsl(var(--muted-foreground)); }
.stat-kpi-badge { position:absolute; top:10px; right:12px; padding:2px 8px; border-radius:10px; background:hsl(var(--accent)); color:hsl(var(--primary)); font-size:10px; }
.stat-kpi-spark { position:absolute; top:22px; right:16px; width:94px; height:34px; }
.stat-charts { display:grid; grid-template-columns:minmax(0,2.3fr) minmax(0,1fr); gap:16px; margin-bottom:16px; }
.stat-card { display:flex; flex-direction:column; gap:10px; min-height:268px; padding:16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); }
.stat-card-head { display:flex; align-items:center; gap:12px; font-size:13px; font-weight:600; }
.stat-legend { display:flex; align-items:center; gap:12px; margin-left:auto; font-size:11px; font-weight:400; color:hsl(var(--muted-foreground)); }
.stat-legend i { display:inline-block; width:10px; height:10px; margin-right:4px; border-radius:2px; vertical-align:-1px; }
.stat-plot { position:relative; width:100%; height:180px; }
.stat-plot svg { display:block; width:100%; height:100%; overflow:visible; }
.stat-axis-label { font-size:10px; fill:hsl(var(--muted-foreground)); }
.stat-grid-line { stroke:hsl(var(--border) / .6); }
.stat-line-created { fill:none; stroke:hsl(var(--primary)); stroke-width:2; }
.stat-line-completed { fill:none; stroke:hsl(var(--success)); stroke-width:2; }
.stat-dot-created { fill:hsl(var(--primary)); }
.stat-dot-completed { fill:hsl(var(--success)); }
.stat-future-zone { fill:hsl(var(--muted) / .35); }
.stat-future-edge { stroke:hsl(var(--muted-foreground) / .5); stroke-dasharray:4 4; }
.stat-bar { fill:hsl(var(--warning)); }
.stat-bar.is-unrecorded { fill:none; stroke:hsl(var(--muted-foreground) / .5); stroke-dasharray:3 3; }
.stat-bar.is-future { fill:hsl(var(--muted) / .35); stroke:hsl(var(--border)); }
.stat-tooltip { position:absolute; padding:8px 10px; border:1px solid hsl(var(--border)); border-radius:8px; background:hsl(var(--card)); box-shadow:0 4px 14px hsl(225 40% 18% / .08); font-size:11px; pointer-events:none; }
.stat-distributions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; margin-bottom:16px; }
.stat-dist { display:flex; flex-direction:column; gap:8px; padding:16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); }
.stat-dist-row { display:grid; grid-template-columns:96px minmax(0,1fr) 32px 40px; align-items:center; gap:8px; padding:5px 8px; border-radius:6px; font-size:11px; text-align:left; }
.stat-dist-row[aria-pressed='true'] { background:hsl(var(--accent)); }
.stat-dist-track { height:12px; border-radius:6px; background:hsl(var(--muted)); overflow:hidden; }
.stat-dist-track > i { display:block; height:100%; border-radius:6px; background:hsl(var(--primary)); }
.stat-dist-count { font-weight:600; text-align:right; font-variant-numeric:tabular-nums; }
.stat-dist-pct { color:hsl(var(--muted-foreground)); text-align:right; font-variant-numeric:tabular-nums; }
.stat-dist-more { align-self:flex-start; font-size:11px; color:hsl(var(--primary)); }
.stat-heatrow { display:grid; grid-template-columns:minmax(0,1.9fr) minmax(0,1fr); gap:16px; margin-bottom:16px; }
.stat-heat { display:grid; grid-template-columns:40px repeat(24,22px); gap:3px; align-items:center; }
.stat-heat-day { font-size:10px; color:hsl(var(--muted-foreground)); text-align:right; }
.stat-heat-cell { width:22px; height:18px; border-radius:3px; background:hsl(var(--muted) / .5); }
.stat-heat-cell[data-level='1'] { background:hsl(var(--success) / .15); }
.stat-heat-cell[data-level='2'] { background:hsl(var(--success) / .3); }
.stat-heat-cell[data-level='3'] { background:hsl(var(--success) / .5); }
.stat-heat-cell[data-level='4'] { background:hsl(var(--success) / .7); }
.stat-heat-cell[data-level='5'] { background:hsl(var(--success) / .9); }
.stat-heat-cell[aria-pressed='true'] { box-shadow:0 0 0 2px hsl(var(--primary)); }
.stat-heat-hours { display:grid; grid-template-columns:40px repeat(24,22px); gap:3px; font-size:10px; color:hsl(var(--muted-foreground)); text-align:center; }
.stat-heat-legend { display:flex; align-items:center; gap:4px; margin-left:auto; font-size:10px; font-weight:400; color:hsl(var(--muted-foreground)); }
.stat-heat-legend i { width:14px; height:14px; border-radius:3px; }
.stat-table-card { padding:16px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); }
.stat-table { width:100%; border-collapse:collapse; font-size:11px; }
.stat-table th { position:sticky; top:0; padding:6px 8px; background:hsl(var(--muted) / .5); color:hsl(var(--muted-foreground)); font-weight:600; text-align:left; }
.stat-table td { padding:8px; border-top:1px solid hsl(var(--border) / .6); }
.stat-table-title { font-size:12px; text-align:left; }
.stat-badge { display:inline-block; padding:2px 8px; border-radius:10px; font-size:10px; }
.stat-badge.is-done { background:hsl(var(--success) / .12); color:hsl(var(--success)); }
.stat-badge.is-todo { background:hsl(var(--warning) / .12); color:hsl(var(--warning-foreground)); }
.stat-badge.is-muted { background:hsl(var(--muted)); color:hsl(var(--muted-foreground)); }
.stat-table-foot { display:flex; align-items:center; justify-content:space-between; margin-top:10px; font-size:11px; color:hsl(var(--muted-foreground)); }
.stat-skeleton { display:grid; gap:16px; }
.stat-skeleton-block { border-radius:12px; background:hsl(var(--muted) / .6); animation:stat-pulse 1.4s ease-in-out infinite; }
@keyframes stat-pulse { 0%,100% { opacity:.55; } 50% { opacity:.9; } }

@media (max-width:1100px) { .pset-grid { grid-template-columns:minmax(0,1fr); } .pset-body.has-focus { grid-template-columns:minmax(0,1fr); } }
@media (max-width:900px) { .stat-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } .stat-charts, .stat-distributions, .stat-heatrow { grid-template-columns:minmax(0,1fr); } }
@media (prefers-reduced-motion: reduce) { .stat-skeleton-block { animation:none; } }
```

图表着色一律通过上面的类（`stat-line-created` 等）走 CSS 变量，**禁止在 SVG 上写 `stroke="#3182ce"`**。

## 20. 交互、动效与可访问性

- 点击 KPI / 趋势数据点 / 柱 / 分布行 / 热力单元格 → **整体替换** `StatFocus`（不是叠加），明细表同步重算；再次点击同一对象 → 取消该维度。
- 焦点面包屑每个 chip 可单独移除（点击 chip 的 ×）；「× 清除焦点」重置为 `EMPTY_FOCUS`。
- 切换周期 / 筛选 → 重新 `load()`，**保留 focus 但重算明细**；若焦点引用的日期 / 维度在新数据中不存在，明细区显示「该周期没有对应任务」。
- `Escape` 清除焦点；`Enter` / `Space` 触发按钮默认行为。
- 焦点可见性沿用全局 `button:focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 3px; }`。
- 动效仅三类：焦点切换 120ms、面板出现 160ms、骨架闪烁；**禁止位移动画**；`prefers-reduced-motion` 下关闭。
- 可访问性：
  - 面包屑容器 `aria-live="polite"`，内容含「焦点：{指标}，{维度}，明细 N 条」
  - 趋势 / 柱图保留 `role="img"` + `aria-label` 摘要，并额外提供 `sr-only` 文本（区间、新增、完成、逾期总量与峰值日）
  - 分布行 / 热力单元格 / KPI 的 `aria-label` 必须含名称与数值
  - 拖拽必须有非拖拽等价路径（「移动到」菜单）
  - 正文对比度 ≥ 4.5:1；警示色文字使用 `--warning-foreground`

## 21. 边界与异常清单（必须全部覆盖）

| 场景 | 期望表现 |
| --- | --- |
| 无项目组 | 居中空态 + 「创建第一个项目组」主按钮 |
| 组内无项目 | 虚线放置区「拖入项目，或点击『添加项目』」 |
| 未分组为空 | 不渲染未分组卡 |
| 项目 / 组名超长 | 单行省略号 + `title` 提示；不撑破卡片 |
| 单组项目 > 20 | 列表区内部滚动（`max-height: 240px`），卡片高度不增长 |
| 项目组 > 12 | 网格纵向堆叠 + 页面滚动，不得卡顿 |
| 项目集统计加载中 | 骨架卡；待办 / 逾期仍显示实时值 |
| 项目集统计失败 | 完成类指标「—」+「统计暂时无法加载，请重试。」+ 重试按钮 |
| 拖拽到默认组 / 未分组 | 允许；未分组等价 `groupId: null` |
| 拖拽自身到自身组 | 无操作，不发请求 |
| 删除默认项目组 | 无删除入口；后端也会抛错，UI 需兜底显示 `.inline-error` |
| `partial = true` | KPI 的逾期 / 完成率禁用 + 「未记录」；柱图缺口虚线；焦点含逾期口径时降级为 `completed` |
| 未来桶 | 趋势不绘制；柱图浅底「未到」 |
| `trends` 只有 1 个桶 | 折线退化为单点（只画圆点），不除以 0 |
| 周期无数据 | 图表区「该周期没有对应任务」；分布「暂无覆盖范围内的数据」 |
| 明细 > 50 条 | 「加载更多」每次 +50，显示「显示 M / N 条」 |
| 明细为空 | 「该周期没有对应任务」或「该时段的历史记录尚不完整」（`partial` 时） |
| 任务已归档 / 已删除 | 行内徽标 + 不可点击 + 提示「该任务已归档或删除，暂时无法打开详情。」 |
| `created` 焦点 + `day` 过滤 | 明细区提示「该指标不支持按日期下钻」 |
| 统计 IPC 失败 | 保留筛选条与面包屑，内容区错误态 + 重试 |
| 跨页跳转进入统计页 | 读取 `uiStore.statisticsFocus` 初始化本地 focus；若含 `listId` 则同步写入筛选并触发查询 |
| 深色主题 | 3 个 token 生效，图表 / 徽标 / 热力对比度达标 |

## 22. 性能约束

- `buildPortfolio` / `buildTrendView` / `buildGroupDistribution` / `buildHeatmap` / `selectTasks` 必须 `useMemo`，依赖为输入数据与 `focus`
- 禁止为每行 / 每格单独订阅 `useTaskStore` / `useListStore` / `useUIStore`，整页订阅一次
- 热力图固定 168 格；趋势 / 柱图 SVG 节点数与桶数同阶，禁止逐点创建深层组件树
- 拖拽使用 HTML5 DnD 或指针事件，禁止引入拖拽库
- 不得新增任何网络或 IPC 调用；不得新增 `setInterval` / 轮询

## 23. 实现验收清单（逐条可验证）

- [ ] 视觉与图 02 一致：页头主按钮、汇总条、2 列卡片网格、健康条、指标三联、迷你趋势、项目行、卡片尾、未分组虚线卡、右侧明细面板
- [ ] 视觉与图 03 一致：吸顶筛选条、焦点面包屑、4 张 KPI（选中态 / 禁用态）、主趋势图（y 轴刻度 + 网格 + 对齐的 x 轴 + future 区 + tooltip）、逾期柱图三态桶
- [ ] 视觉与图 04 一致：3 个分布卡（占比条 + 数量 + 百分比 + Top N）、7×24 热力矩阵 + 图例、优先级卡（语义色圆点）、明细表 7 列 + 状态徽标
- [ ] 状态矩阵 18.1 / 18.2 每一格均已实现且可截图核对
- [ ] 单一焦点成立：点击任一对象后明细与面包屑同步，且不残留旧维度
- [ ] 「完成率」下钻为「完成 + 逾期」两段，不再等同「完成」
- [ ] 未来桶不绘制、`null` 不画成 0、缺口不连线
- [ ] 热力图点击真正过滤明细（按周几 + 小时）
- [ ] 项目集：组排序（`reorder`）、拖拽移动 + 「移动到」菜单、8 色色板、原地改名、统一确认弹层、内联添加项目均可用
- [ ] 项目集页只有 1 次 `statistics` 调用；统计页只有 1 次
- [ ] 空态 / 骨架 / 错误 / `partial` 四类状态均有明确表现，无跳版
- [ ] 无 `<button>` 嵌套；无 React key 警告；`npm run lint`（`tsc --noEmit`）通过
- [ ] 亮 / 暗主题均通过截图检查；SVG 无硬编码颜色
- [ ] 未改动白名单以外的文件；未新增依赖；未新增 IPC；未实现 P2 项

## 24. 交付物

1. 改动文件清单（新增 / 修改 / 删除），逐个说明职责
2. 与图 02、03、04 的差异说明（若有，逐条给出理由）
3. 自测结果：`npm run lint` 输出；亮 / 暗主题截图，至少覆盖：项目集（有焦点 / 无焦点 / 空组 / 未分组）、统计（默认 / 选中 KPI / `partial` / 未来桶 / 明细为空 / 明细 > 50 条）
4. 未覆盖的边界场景说明（如有）
