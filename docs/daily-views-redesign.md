# 日常四视图（今天 / 任务总览 / 今日看板 / 昨日小结）结构与排版优化设计

> 本文为**设计方案 + 实现规约**，基于现有代码**只读调研**产出，未修改任何项目代码。示例图位于 `docs/daily-views/`。
>
> **交付实现方请直接看「第二部分：开发实现约束」（第 11–15 节）**；第一部分为现状诊断与设计推导。图 02–06 为视觉验收基准。
>
> 核心结论：四个视图共用一套**「页头 → 概览带 → 主工作区 → 归档区」四层结构**，本次优化的本质不是加装饰，而是**把四页各自为政的层级、字号、间距收敛到同一套令牌上**，并把被长滚动埋在下面的主任务区重新提到首屏。

## 已确认决策（实现方必须遵守，不得再自行取舍）

| # | 决策 | 落地位置 |
| --- | --- | --- |
| D1 | **侧栏不调整分组**：「今日看板」「昨日小结」保持在「视图与回顾」组，「日常」组仍只有「今天」「任务总览」。侧栏本次只改一处——「昨日小结」图标由 `Sun` 改为 `History`（与「今天」去重） | `Sidebar.tsx` L51-L54；第 9 节、第 11 节 |
| D2 | **昨日小结只统计「确定属于昨天」的任务**：计入条件为 `plannedDate ≤ 昨日` **或** `dueDate ≤ 昨日`（含逾期）；**既无计划日期也无截止日期的任务一律不计入**未完成、完成率分母、专注时间与「昨日未完成的任务」列表 | `src/main/services/statistics.ts` L62-L64（删除第三分支）、L109-L110、L116；第 8.2 节、第 11 节 |
| D2 补充 | 有截止日期但无计划日期的任务**仍然计入**（截止日期足以确定它属于昨天）；只有两者皆无才排除 | 同上 |
| D3 | 界面文案继续使用「昨日小结」，不改名为「昨日总结」 | `Sidebar.tsx` L54、`MainLayout.tsx` L86、`DailyReview.tsx` L38 保持不变 |

D2 的连带影响（实现时必须一并处理，见第 14 节）：`daily.unfinished` 变小 → `daily.rate` 升高；`reviewTasks`（专注时间中的任务区间部分）不再包含未安排日期任务；`tests/core.test.ts` L763-L779 的 `daily.unfinished` / `daily.rate` / `daily.estimatedSeconds` 断言需按新口径复核。

## 0. 示例图索引

| 图 | 文件 | 用途 |
| --- | --- | --- |
| 01 现状对照 | `docs/daily-views/01-current.svg` | 问题定位，**不要按此实现** |
| 02 今天 | `docs/daily-views/02-today.svg` | 今天页实现基准 |
| 03 任务总览 | `docs/daily-views/03-overview.svg` | 任务总览页实现基准 |
| 04 今日看板 | `docs/daily-views/04-board.svg` | 今日看板页实现基准 |
| 05 昨日小结 | `docs/daily-views/05-review.svg` | 昨日小结页实现基准 |
| 06 共享规范 | `docs/daily-views/06-shared-spec.svg` | 页头 / 概览带 / 分组 / 任务行 / 归档区 / 口径说明规格 |

图中 hex 色值仅为示意，**实现时一律走 CSS 变量**（见第 4.7 节）。

---

# 第一部分：设计推导

## 1. 调研结论（现状）

### 1.1 四个视图的路由与数据口径

| 视图 | 路由 id | 侧栏位置 | 数据范围 | 组件 |
| --- | --- | --- | --- | --- |
| 今天 | `today` | 「日常」组第 1 项 | `isTodayTask`（今日计划 / 今日到期）+ `needsReschedule`（逾期未安排）+ 今日完成 | `TaskWorkspace.tsx` L43-L51；`task-selectors.ts` L12-L22 |
| 任务总览 | `overview` / `inbox` | 「日常」组第 2 项 | 全部任务（`selectScope` 直接返回 `tasks`） | `TaskWorkspace.tsx` L47-L52；`task-selectors.ts` L22-L23 |
| 今日看板 | `kanban` | 「视图与回顾」组第 1 项 | `isTodayBoardTask`（今日计划 / 到期 / 今日完成 / 今日取消） | `KanbanView.tsx` L71；`task-selectors.ts` L29-L33 |
| 昨日小结 | `daily-review` | 「视图与回顾」组第 4 项 | `statistics({ mode:'day', date: 昨日 })` | `DailyReview.tsx` L18-L26 |

- 四个视图**两两数据重叠**：今天 ⊃ 今日看板的任务集合；任务总览 = 今天 + 全部其他；昨日小结 = 昨天的「今天」。用户对四者的边界没有视觉线索。
- 视图切换 tabs 只在 `today / inbox / overview / list` 出现，且**今天视图刻意隐藏了看板与日历**（`MainLayout.tsx` L93-L103），而侧栏又单独存在一个「今日看板」入口——同一批数据的两种看板路径并存。

### 1.2 现状结构与样式清单

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 页面外壳 | 侧栏 228px + 48px 窗口栏（面包屑「我的空间 / 标题」）+ `workspace-header`（标题 30px/730 + 副标题 12px + 「添加任务」按钮 + tabs） | `MainLayout.tsx` L106-L135；`globals.css` L49、L401-L405 |
| 今天页头 | 额外一行 eyebrow「我的一天」（`Sun` 图标 + 文字），与 H1「今天」语义重复 | `MainLayout.tsx` L121 |
| 今天主体 | `daily-progress`（11px 纯文字 + **原生 `<progress>`**）→ 分组「本日任务总览」→ 行内添加 → 「今日已完成」（折叠）→「已取消」（折叠） | `TaskWorkspace.tsx` L44-L51；`globals.css` L90-L92 |
| 任务总览主体 | 只有「待办任务」一个分组 + 已完成 / 已取消；工具栏含「N 项任务 / 只看无项目 / 导出全部任务」 | `TaskWorkspace.tsx` L33-L39、L47-L52 |
| 分组标题 | `.section-label` 12px/700，带折叠箭头与计数 | `TaskSection.tsx` L105-L109；`globals.css` L94、L407 |
| 任务行 | 62px 高、1px 边框、圆角 8px；标题 14px/560；meta 11px，最多 7 类信息（项目 / 截止 / 计划 / 时长 / 优先级 / 子任务 / 标签） | `TaskRow.tsx` L39-L48；`globals.css` L96-L113、L408-L411 |
| 今日看板 | `board-metrics`（4 张 27px 大数字卡）→ 工具条（说明 + 搜索）→ 4 列（**顺序 doing → done → todo → canceled**）→ `today-board-review`（24 小时图 + 两列任务列表 + 口径说明） | `KanbanView.tsx` L21、L95-L105；`globals.css` L527-L541、L645 |
| 看板列容器 | `today-board-view` 下 `.board-columns` **固定 `height:480px`**，整页滚动 | `globals.css` L645 |
| 看板卡片 | 固定 168px 高，虚拟列表固定 180px 步长 | `globals.css` L187-L188；`VirtualCardList.tsx` L5、L20、L45-L46 |
| 指标卡 | `DayMetrics` 4 卡：完成 / 未完成 / 完成率 / 专注时间；专注卡内嵌口径 `<select>` | `DayMetrics.tsx` L12-L23；`globals.css` L527-L537 |
| 24 小时活动图 | `min-width:1550px` 强制横向滚动；左侧 160px 固定标签列；顶部 25 个刻度 | `DayActivityChart.tsx` L25-L33；`globals.css` L555-L570 |
| 昨日小结 | `feature-page` + **页内第二个标题 `h2`「昨日小结」**（与页头 H1 重复）→ 4 指标卡 → 24 小时图 → 完成 / 未完成两列 → 4 行口径说明 | `DailyReview.tsx` L37-L47；`globals.css` L344-L348、L541-L582 |
| 侧栏图标 | 「今天」与「昨日小结」**同为 `Sun` 图标** | `Sidebar.tsx` L52、L54 |
| 命名 | 代码与界面统一为「昨日小结」；「任务总览」视图内的分组却叫「本日任务总览」 | `MainLayout.tsx` L86；`TaskWorkspace.tsx` L45 |

## 2. 问题诊断

![现状对照](daily-views/01-current.svg)

### 2.1 四页共性问题

1. **层级标准不统一**：四页各有一套标题体系——今天/总览用页头 H1（30px），昨日小结额外再开一个 18px `h2`，今日看板没有副标题；分组标题在列表页是 12px，在回顾页是 15px，同一语义两种字号。
2. **主任务区被降级**：今日看板把 4 张大指标卡、说明文字、搜索框全部堆在看板之上；昨日小结把 24 小时图（1550px 宽）放在任务列表之上。**用户最想看的「今天要做什么 / 昨天做了什么」都不在首屏第一眼**。
3. **概览信息重复且低效**：看板的「今日完成 / 今日未完成」指标卡与列头计数表达同一事实；今天的 `daily-progress` 与分组计数重复。
4. **进度表达不可控**：使用原生 `<progress>`，Windows / macOS 渲染样式不同，与 11px 文字混排时基线错位，且没有百分比数字。
5. **归档区与主区等权**：「已完成」「已取消」与主分组使用同一个 `.section-label`，折叠后仍占据相同视觉权重，页面下半部被低价值内容稀释。
6. **长口径说明常驻**：昨日小结底部 4 行、看板底部 3 行 12px 说明文字始终可见，属于「只有第一次有用」的信息。
7. **meta 行信息过载**：任务行 meta 最多 7 类 11px 图标 + 文字，横向换行后行高失控，优先级、截止这类关键信号被淹没。
8. **导航语义断裂**：日常动线「今天 → 看板 → 小结」被拆到「日常」「视图与回顾」两个分组，且「今天」与「昨日小结」图标相同，快速扫视时无法区分。**已确认（D1）：分组保持现状不动，仅修正图标去重**。

### 2.2 今天

1. **三层同义标题**：eyebrow「我的一天」+ H1「今天」+ 副标题日期，读三遍同一件事。
2. **进度条无数字**：只有「N 件事，留给今天 / M 件已完成」两段 11px 文字，没有完成率，也没有「逾期」维度——而逾期任务（`needsReschedule`）确实在这个视图里。
3. **分组名与导航冲突**：「本日任务总览」与侧栏「任务总览」同名不同义，用户会误以为两者是同一入口。
4. **逾期无聚合提示**：逾期只靠每行 meta 里的红色「已过期」文字，5 条逾期散落在列表中无法一眼统计。
5. **主区与归档区无分隔**：「今日已完成」直接跟在行内添加按钮后面，视觉上像是主分组的一部分。

### 2.3 任务总览

1. **名不副实**：叫「总览」，实际是一条无分组的扁平待办列表，没有任何概览层（无计数、无逾期、无项目维度）。
2. **项目维度缺失**：任务行 meta 里只有项目**名称文字**，侧栏已有的项目色（`project.color`）没有用上，多项目混排时无法快速归类。
3. **筛选能力弱**：只有「只看无项目」一个开关，没有逾期 / 优先级 / 分组维度，长列表只能靠滚动。
4. **计数位置尴尬**：「N 项任务」在工具栏左侧的小字里，与右侧按钮同权重。
5. **与「今天」视觉完全相同**：两个视图仅过滤条件不同，用户切换后没有「我换了一个视角」的感知。

### 2.4 今日看板

1. **列顺序违反流程**：`statuses = ['doing','done','todo','canceled']`（`KanbanView.tsx` L21），已完成夹在中间，读取顺序与执行顺序（未完成 → 进行中 → 已完成）相反。
2. **看板高度被写死**：`.today-board-view .board-columns{height:480px}`，大屏上大量空白、小屏上又要整页滚动。
3. **指标卡挤占首屏**：4 张 27px 数字卡 + 工具条 + 说明文字占掉约 200px 纵向空间。
4. **卡片固定高度**：168px 卡片在只有标题 + 项目名时大量留白；标题两行 + 标签 + 日期时又溢出。
5. **搜索框位置游离**：在工具条右端 160px，与页头「添加任务」按钮分离，视线需要跨区跳跃。
6. **回顾区与看板同页堆叠**：24 小时图（1550px）+ 两列任务列表 + 口径说明全部常驻，页面变成一条长滚动。

### 2.5 昨日小结

1. **双标题**：页头 H1「昨日小结」+ 页内 `h2`「昨日小结」，同一屏出现两次同名标题。
2. **指标口径失真且无解释**：「未完成」包含「未安排日期的任务」（`statistics.ts` L63 第三分支 `(!s.plannedDate && !s.dueDate)`），完成率分母被这些「不确定是否属于昨天」的任务撑大，数字偏低且界面上没有任何提示。**已按 D2 决定收窄口径**。
3. **缺少闭环动作**：「昨日未完成的任务」列表只是纯展示，没有「加入今天」——而这正是小结页最该提供的下一步。
4. **24 小时图喧宾夺主**：宽 1550px 的时间轴占据整屏宽度与首屏高度，却只回答「几点做了事」这个次要问题。
5. **完成列表无时间感**：每行右侧只有「完成时间」文字，没有时间线串联，读不出节奏。
6. **关闭按钮语义不明**：右上角 `X` 实际行为是「回到今天」，图标与行为不匹配。
7. **缺少参照系**：只有昨日绝对值，没有与近 7 日均值的对比，无法判断昨天是「好」还是「一般」。

## 3. 设计目标与原则

- **四页共用一套结构**：页头 → 概览带 → 主工作区 → 归档区，四层各司其职，不允许跨层混排。
- **主任务区永远在首屏第一眼**：概览带高度严格受限（紧凑条 ≤ 72px，指标卡组 ≤ 120px），任何说明性内容一律折叠。
- **数字有口径**：每个指标都能在界面上找到一句话口径说明（折叠），且不在正文里长篇堆叠。
- **不新增依赖、不改 IPC 契约**：全部使用现有 CSS 变量、`lucide-react` 图标与既有 store / IPC；指标计算沿用 `statistics.ts` 与 `task-selectors.ts` 的现有定义，**唯一例外是已确认的 D2 口径收窄**（`statistics.ts` L62-L64，删一个过滤分支，不改公式、不改返回结构）。
- **可增量落地**：P0 只改结构与样式，不动数据流；P1 增加筛选 / 分组 / 动作；P2 为增强项。

## 4. 共享规范（四页统一）

![共享规范](daily-views/06-shared-spec.svg)

### 4.1 四层信息结构

| 层 | 职责 | 视觉权重 | 允许内容 |
| --- | --- | --- | --- |
| L1 页头 | 我在哪、这一页管什么 | 最重（H1 30px） | 标题、1 行副标题、主动作按钮、tabs |
| L2 概览带 | 一眼状态 | 次重（卡片底 + 边框） | 进度条、≤4 个指标、口径下拉 |
| L3 主工作区 | 我现在要做什么 | 内容优先（无底色） | 分组 + 任务行 / 看板列 / 时间线列表 |
| L4 归档区 | 已经过去的 | 最弱（12px + 折叠） | 已完成、已取消、口径说明、次级图表 |

规则：**L2 高度上限 120px**；**L4 默认折叠**；L3 与 L4 之间用 1px 虚线分隔。

### 4.2 页头规范

| 区域 | 规格 |
| --- | --- |
| H1 | 30px / 730 / `-0.04em`（沿用 `.workspace-title`），单行 |
| 副标题 | 13px `--muted-foreground`，**单行**，超出省略；日期、计数、口径一句话都写在这里 |
| 主动作 | 「添加任务」`min-height:40px`、圆角 9px、主色实底（沿用 `.workspace-add`） |
| 次级动作 | 36×36 图标按钮，1px `--border`，圆角 8px（沿用 `.review-header-actions`）；**有文字语义的动作用文字按钮**（如「回到今天」），不用 `X` |
| tabs | 13px，激活态主色 + 2px 下划线（沿用 `.view-tabs`）；仅今天 / 任务总览保留 |
| 页头底边 | 有 tabs 时用 tabs 下边框；无 tabs 时用 1px `--border` + `padding-bottom:16px` |
| 页头 → 内容 | 24px（现状为 12px + 5px = 17px，偏紧） |
| 禁止项 | 页面内不得再出现第二个页面标题；不得使用 eyebrow 重复 H1 语义 |

### 4.3 概览带规范

两种形态，按页面信息量二选一，**同一页只用一种**：

**A. 紧凑条**（今天 / 今日看板）——单卡，高 72px，圆角 12px，1px `--border`，底 `--card`：

| 区域 | 规格 |
| --- | --- |
| 左：进度 | 标签 12px muted；进度条宽 240–280px、高 6px、圆角 3px，底 `--border`，填充 `--primary`，100% 时用 `--success`；右侧百分比 18px/650 `tabular-nums` |
| 中：计数 | 「已完成 3 / 8」12px，数字用 `--foreground` |
| 右：inline 指标 | 2–3 个，标签 11px muted 在上、数值 18px/650 `tabular-nums` 在下；逾期用 `--destructive` |
| 分隔 | 指标之间 1px 竖线 `--border`，高 40px |

**B. 指标卡组**（任务总览 / 昨日小结）——4 列网格，`gap:14px`，卡高 96px，圆角 11px：

| 区域 | 规格 |
| --- | --- |
| 标签行 | 12px muted + 右侧 17px 图标（主色） |
| 数值 | 28px / 650 / `-0.03em` / `tabular-nums`，单位 11px muted 紧随其后（baseline 对齐） |
| 底部行 | 11px，对比 / 口径补充（如「较近 7 日均值 +1.2」），无内容时不占位 |

统一要求：**不使用原生 `<progress>`**；数值一律 `font-variant-numeric: tabular-nums`；概览带宽度与内容区一致（`max-width:1120px`），不随窗口拉满。

### 4.4 分组与任务行规范

| 区域 | 规格 |
| --- | --- |
| 分组标题 | 15px / 650（现状 12px/700），前置 8px 语义色点，计数用胶囊徽标（11px，底 `--foreground/.045`，圆角 9px），右侧可放排序 / 折叠动作 |
| 分组间距 | 20px；标题与首行 10px |
| 任务行 | 高 62px，行间距 6px，1px `--border/.65`，圆角 8px，底 `--card`（沿用现状） |
| 标题 | 14px / 560，单行省略 |
| meta | 11px，`gap:12px`，**顺序固定**：项目 → 计划 → 截止 → 时长 → 优先级 → 子任务 → 标签；**最多显示 4 项**，超出合并为「+N」 |
| 优先级 | 色点 + 文字（高 `#c36f61` / 中 `#b17b35` / 低 muted），不用整段文字强调 |
| 逾期 | 行左侧 3px `--destructive` 竖条 + meta 内「已过期」胶囊；**不整行染红** |
| 行内动作 | hover / focus-within 才出现（沿用现状） |

### 4.5 归档区规范

| 项 | 规格 |
| --- | --- |
| 标题 | 12px / 600 `--muted-foreground`（**不是** 15px），无色点 |
| 折叠态 | 右侧显示摘要「3 项 · 最近 18:20」11px muted |
| 展开态 | 任务行降级：标题 13px muted + 删除线；行高仍 62px 以复用虚拟列表 |
| 分隔 | 与主区之间 1px 虚线 `--border`，上下各 16px |
| 默认 | 已完成 / 已取消 / 次级图表 / 口径说明**全部默认折叠** |

### 4.6 口径说明规范

- 正文最多保留一行摘要（≤ 40 字，12px muted）。
- 完整口径放入 `<details class="coverage-details">`（`<summary>` 文案「口径说明」），默认折叠；展开后 12px / 1.7 / `max-width:65ch` muted。
- 24 小时图的口径说明从图内标题区移到同一个折叠块，避免图头堆 3 行小字。

### 4.7 字号 / 间距 / 圆角 / 语义色令牌

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--fs-display` | 30px / 730 | H1 |
| `--fs-metric` | 28px / 650 | 指标卡数值 |
| `--fs-metric-sm` | 18px / 650 | 紧凑条数值、百分比 |
| `--fs-group` | 15px / 650 | 分组标题、回顾区块标题 |
| `--fs-title` | 14px / 560 | 任务标题 |
| `--fs-body` | 13px | 正文、按钮、分组次级 |
| `--fs-meta` | 12px | 副标题、说明 |
| `--fs-micro` | 11px | 任务 meta、徽标、图表刻度 |
| 间距 | 4 / 6 / 10 / 14 / 16 / 20 / 24 / 32 | 8pt 网格；页面横向内边距 40px，内容 `max-width:1120px` |
| 圆角 | 卡片 12px / 指标卡 11px / 任务行 8px / 徽标 999px | 沿用现状区间 |
| 主色 | `--primary` | 进度、激活态、进行中 |
| 成功 | `--success` | 已完成、100% 进度 |
| 警示 | `--warning` | 逾期提示条、未完成列色点（现状 `#b7791f` 建议收敛为 `--warning`） |
| 危险 | `--destructive` | 逾期计数、逾期竖条 |
| 专注 | `#168575` | 番茄钟区间（现状硬编码，建议提为 `--focus`） |

## 5. 今天

![今天](daily-views/02-today.svg)

### 5.1 结构

```
L1 页头      今天 · 12月7日 周一 · 5 件待办            [＋ 添加任务 N]
             列表 | 今天时间线
L2 概览带 A  今日进度 ▓▓▓░░░░ 37.5%  已完成 3 / 8  │ 待办 5 │ 已逾期 2 │ 专注 95 分钟
             逾期提示条（仅在有逾期时出现）  2 件任务已逾期，尚未安排到今天   [全部顺延到今天 ›]
L3 主工作区  ● 接下来  ⑤                      [按优先级排序 ▾]
             任务行 × N（逾期行带左侧红条）
             ＋ 添加任务
L4 归档区    ▸ 已完成 ③ · 最近 18:20      ▸ 已取消 ⓪
```

### 5.2 规格与改动点

| 项 | 现状 | 目标 |
| --- | --- | --- |
| eyebrow「我的一天」 | 存在（`MainLayout.tsx` L121） | **删除**，日期并入副标题 |
| 副标题 | 仅日期 | `12月7日 周一 · N 件待办`（N 来自 `groups.today.length`） |
| 进度 | 原生 `<progress>` + 11px 文字（`TaskWorkspace.tsx` L44） | 自绘 6px 条 + 18px 百分比 + 「已完成 3 / 8」，并入概览带 A |
| 逾期 | 仅行内红字 | 概览带内计数 + 独立提示条；提示条高 40px、圆角 8px、底 `--warning/.1`、边框 `--warning/.3`、文字 12px `--warning-foreground` |
| 分组名 | 「本日任务总览」 | **「接下来」**（消除与侧栏「任务总览」的同名冲突） |
| 归档区 | 与主分组同样式 | 12px 弱化标题 + 折叠摘要 + 虚线分隔 |
| 空态 | 居中于列表区 | 保持，文案不变；图标 30px → 32px，上下留白 48px |

## 6. 任务总览

![任务总览](daily-views/03-overview.svg)

### 6.1 结构

```
L1 页头      任务总览 · 所有未归档任务 · 42 项          [＋ 添加任务 N]
             列表 | 日历 | 看板 | 时间线
L2 概览带 B  [待办 42] [今日到期 6] [已逾期 3] [近 7 日完成 18]
L3 主工作区  工具条：分组 [按项目|按截止|按优先级]  筛选 (只看无项目)(仅逾期)(仅高优先级)   [批量整理][导出]
             ┌ ● 官网改版  12 项 · 2 逾期  ▓▓▓▓░░ 60% ┐
             │ 任务行 × N                              │
             └─────────────────────────────────────────┘
             ┌ ● 无项目  8 项 ┐ …
L4 归档区    ▸ 已完成 ⑦ · 最近 18:20      ▸ 已取消 ②
```

### 6.2 规格与改动点

| 项 | 现状 | 目标 |
| --- | --- | --- |
| 概览层 | 无 | 概览带 B：待办 / 今日到期 / 已逾期 / 近 7 日完成（P2） |
| 计数位置 | 工具栏小字 | 页头副标题 + 概览带 |
| 分组 | 无（扁平列表） | 默认**按项目**分组，组头：项目色点（复用 `list.color`）+ 名称 15px/650 + 待办数 + 逾期胶囊 + 迷你进度条（已完成 / 总数） |
| 分组维度 | 无 | 分段控件：按项目 / 按截止（已逾期 · 今天 · 本周 · 之后 · 未安排）/ 按优先级（高 · 中 · 低 · 无） |
| 筛选 | 单个「只看无项目」按钮 | 筛选 chip 组：只看无项目 / 仅逾期 / 仅高优先级，状态用 `aria-pressed` |
| 「无项目」组 | 靠按钮切换 | 固定为最后一个分组，卡头标注「无项目 · 出现在任务总览」 |
| 与「今天」的区分 | 视觉完全相同 | 概览带 + 分组卡头形成明显差异 |

## 7. 今日看板

![今日看板](daily-views/04-board.svg)

### 7.1 结构

```
L1 页头      今日看板 · 12月7日 · 今日计划与到期任务     [🔍 筛选当前看板…] [＋ 添加任务]
L2 概览带 A  今日进度 ▓▓▓░░░░ 37.5%  已完成 3 / 8  │ 专注 95 分钟 [任务+番茄钟 ▾]
L3 主工作区  未完成 ⑤ | 进行中 ② | 已完成 ③ | 已取消 ⓪     ← 列顺序修正，占满剩余高度
L4 归档区    ▸ 今日回顾（24 小时活动图 + 今日已完成 / 未完成列表 + 口径说明）
```

### 7.2 规格与改动点

| 项 | 现状 | 目标 |
| --- | --- | --- |
| 列顺序 | doing → done → todo → canceled | **未完成 → 进行中 → 已完成 → 已取消**（`KanbanView.tsx` L21） |
| 列容器高度 | 固定 480px | `flex:1; min-height:0`，占满 L3；列内滚动 |
| 指标 | 4 张 27px 大卡 | 概览带 A 紧凑条；「今日完成 / 未完成」由列头计数承担，不再重复 |
| 专注口径下拉 | 嵌在指标卡内 | 移到概览带右侧（`focus-breakdown-control` 保留，仅换位置） |
| 搜索框 | 工具条右端 160px | 页头右侧，220px，与「添加任务」同组 |
| 工具条说明文字 | 常驻「按状态整理，一步步推进。」 | 删除（副标题已表达） |
| 卡片高度 | 固定 168px / 步长 180px | `min-height:96px` 自适应；标题最多 2 行，meta 一行，footer 32px |
| 列头 | 色点 + 名称 + 计数 | 色点 + 名称 13px/600 + 计数胶囊 +（未完成列）「＋」按钮 |
| 列底 | 无 | 未完成列底部虚线「＋ 添加任务」按钮（56px 高），避免空列时按钮消失 |
| 回顾区 | 常驻整页滚动 | `<details>` 默认折叠；展开后 24 小时图 `min-width:1100px`（原 1550px），仅渲染有活动的时段 |

## 8. 昨日小结

![昨日小结](daily-views/05-review.svg)

### 8.1 结构

```
L1 页头      昨日小结 · 12月6日 周日                 [↻ 刷新] [回到今天]
L2 概览带 B  [昨日完成 6] [未完成 3] [完成率 66.7%] [专注 3 小时 20 分]
             卡底：未安排日期的任务不计入 · 完成 ÷（完成 + 未完成）· 较近 7 日均值 ±N（P2）
L3 主工作区  ● 昨天完成了什么  ⑥
             18:20 ─● 整理发布清单      官网改版 · 45 分钟
             16:05 ─● …
             ● 没做完的  ③                        [全部加入今天]
             任务行（带「已逾期」徽标）                [加入今天]
L4 归档区    ▸ 时间分布（24 小时活动图）   ▸ 口径说明
```

### 8.2 规格与改动点

| 项 | 现状 | 目标 |
| --- | --- | --- |
| 页内 `h2` | 与页头 H1 重复 | **删除**（`DailyReview.tsx` L38），标题只留页头 |
| 关闭按钮 | `X` 图标 | 文字按钮「回到今天」（行为不变，仍 `onClose` → `setView('today')`） |
| 未完成口径 | 含「未安排日期的任务」，完成率分母被撑大 | **已确认（D2）**：只统计「确定属于昨天」的任务——`plannedDate ≤ 昨日` 或 `dueDate ≤ 昨日`（含逾期）；两者皆无的任务不计入。完成率 = 完成 ÷（完成 + 未完成），分母随之收窄。实现见 `statistics.ts` L62-L64 |
| 口径提示 | 无 | 「未完成」卡底固定一行 11px 说明：「未安排日期的任务不计入」；「完成率」卡底：「完成 ÷（完成 + 未完成）」 |
| 未完成列表 | 纯展示 | 每行右侧「加入今天」按钮（复用 `updateTask(id,{plannedDate: today})`），顶部「全部加入今天」 |
| 完成列表 | 右侧文字时间 | 左侧时间线：42px `tabular-nums` 时间 + 竖线 + 8px 圆点；右侧项目 · 时长 |
| 24 小时图 | 首屏常驻 | 移入 L4「时间分布」，默认折叠 |
| 口径说明 | 页面底部 4 行 | 移入 L4「口径说明」，默认折叠；正文只留一行摘要 |
| 参照系 | 无 | 卡底「较近 7 日均值 ±N」（P2，需额外一次 `statistics({mode:'week'})` 请求） |

## 9. 导航与命名

| 项 | 现状 | 建议 | 级别 |
| --- | --- | --- | --- |
| 分组 | 今天 / 任务总览在「日常」；今日看板 / 昨日小结在「视图与回顾」 | **已确认（D1）：不调整**，保持现有两组结构与条目顺序 | 不做 |
| 图标 | 「今天」与「昨日小结」同为 `Sun` | 昨日小结改用 `History`；今日看板保持 `Kanban` | P0 |
| 计数 | 仅今天 / 任务总览有 `nav-count` | 今日看板不加计数（避免与今天重复），昨日小结不加 | — |
| 命名 | 界面「昨日小结」，需求口语「昨日总结」 | **已确认（D3）：保持「昨日小结」**，不改名 | 不做 |
| 「本日任务总览」 | 与侧栏「任务总览」同名 | 改为「接下来」 | P0 |

## 10. 范围与优先级

| 级别 | 内容 |
| --- | --- |
| **P0**（本次必做） | 四层结构落地；页头统一（删 eyebrow、删页内 h2、副标题规范化）；概览带 A/B 与自绘进度条；分组标题 15px + 色点 + 胶囊计数；归档区弱化与折叠摘要；口径说明折叠；看板列顺序修正与高度自适应；看板指标压缩为紧凑条；卡片高度自适应；meta 最多 4 项 + 逾期竖条；**昨日小结口径收窄（D2，`statistics.ts`）**；侧栏图标去重（D1）；分组改名「接下来」 |
| **P1**（结构增强） | 任务总览概览带 + 按项目 / 截止 / 优先级分组 + 筛选 chip；今天逾期提示条；看板搜索框上移 + 列底添加按钮；昨日小结「加入今天」动作 + 完成时间线 |
| **P2**（可选） | 近 7 日均值对比；24 小时图时段裁剪与 `min-width` 降至 1100px；按优先级排序；任务总览「近 7 日完成」指标 |
| **不做** | 侧栏分组调整（D1）；「昨日小结」改名（D3）；`board.unfinished` 口径（今日看板只统计当天计划 / 到期，不受 D2 影响） |

---

# 第二部分：开发实现约束

> 本部分为可直接执行的实现依据。**所有色值走 CSS 变量，不新增依赖，不改 IPC 契约**（P2 的近 7 日对比除外，需新增一次 `statistics` 请求）。

## 11. 改动清单（文件级）

| 文件 | 改动 | 级别 |
| --- | --- | --- |
| `src/renderer/layouts/MainLayout.tsx` | L121 删除 eyebrow；L88-L92 副标题按 4.2 重写（今天：`日期 · N 件待办`；看板：`日期 · 今日计划与到期任务`；小结：`日期`）；L125 按钮区按 4.2 排布；L96-L98 无 tabs 页面补页头底边 | P0 |
| `src/renderer/features/tasks/components/TaskWorkspace.tsx` | L44 `daily-progress` 替换为概览带 A 组件；L45 分组标题改「接下来」；L50-L51 已完成 / 已取消改用归档区样式（新增 `tone="archive"`）；新增逾期提示条（`needsReschedule` 计数） | P0 / P1 |
| `src/renderer/features/tasks/components/TaskSection.tsx` | L105-L109 支持 `tone="archive"`（12px 弱化标题 + 折叠摘要）；L106 分组标题升级为 15px + 色点 + 胶囊计数 | P0 |
| `src/renderer/features/tasks/components/TaskRow.tsx` | L39-L48 meta 固定顺序、最多 4 项 + 「+N」；逾期改为左侧 3px 竖条 + 胶囊 | P0 |
| `src/renderer/features/kanban/KanbanView.tsx` | L21 `statuses` 改为 `['todo','doing','done','canceled']`；L96 `board-metrics` 换为概览带 A；L97 删除工具条说明、搜索框上移页头；L102 列容器高度自适应；L105 回顾区包进 `<details>` | P0 / P1 |
| `src/renderer/features/tasks/components/VirtualCardList.tsx` | L5 / L20 / L45-L46 固定 `itemHeight` 改为 `measureElement` 动态测量（见 14 节风险） | P0 |
| `src/main/services/statistics.ts` | **D2 口径收窄（唯一的服务层改动）**：L62-L64 `unfinished` 过滤条件删除第三分支 `(!s.plannedDate && !s.dueDate)`，保留 `plannedDate ≤ finalDay` 与 `dueDate ≤ finalDay` 两个分支；L109-L110 `reviewTasks` 与 L116 `daily.{unfinished,rate,estimatedSeconds,totalSeconds}` 无需改公式，自动跟随新集合。**不得改动** `board.*`（L101-L106）与 `overdue` / `rate`（L100、L113） | P0 |
| `src/renderer/features/daily-review/DailyReview.tsx` | L38 删除页内 `h2`；关闭按钮改「回到今天」文字按钮；L44 24 小时图移入 `<details>`；**L46 口径说明文案改写**：删除「以及未安排日期的任务」，改为「未完成 = 计划日期或截止日期不晚于昨日（含逾期）且仍未完成的任务；未安排日期的任务不计入」；L45 未完成列表加「加入今天」 | P0 / P1 |
| `src/renderer/features/daily-review/DayMetrics.tsx` | L18-L23 支持 `variant="compact"`（紧凑条）与 `variant="cards"`；口径 `<select>` 位置参数化 | P0 |
| `src/renderer/features/daily-review/DayActivityChart.tsx` | L22-L23 标题区说明移出；L25 刻度按活动时段裁剪（P2）；容器 `min-width` 1550 → 1100（P2） | P2 |
| `src/renderer/features/navigation/Sidebar.tsx` | **仅一处**：L54 昨日小结图标 `Sun` → `History`（D1：不调整分组、不改条目顺序、不加计数、不改名） | P0 |
| `src/renderer/styles/globals.css` | 新增第 12 节的类与变量；L90-L92 删除 `.daily-progress`；L645 删除 `height:480px`；L555 `min-width` 调整（P2） | P0 |
| `tests/core.test.ts` | 复核 L763-L779：`daily.unfinished.length` / `daily.unfinished[0].id` / `daily.rate` / `daily.estimatedSeconds` / `daily.totalSeconds` 断言；若 fixture 中存在既无 `plannedDate` 也无 `dueDate` 的未完成任务，按 D2 新口径更新期望值，并补一条「未安排日期任务不计入 `daily.unfinished`」的回归断言 | P0 |

## 12. 新增 / 调整 CSS

**新增变量**（追加到 `globals.css` 末尾的 `:root` / `.dark`，不改动现有变量）：

```css
--fs-display: 30px; --fs-metric: 28px; --fs-metric-sm: 18px;
--fs-group: 15px; --fs-title: 14px; --fs-body: 13px; --fs-meta: 12px; --fs-micro: 11px;
--focus: 168 67% 29%;          /* 番茄钟区间色，替代硬编码 #168575 */
--space-page: 40px; --space-section: 24px; --space-group: 20px; --space-row: 6px;
--content-max: 1120px;
```

**新增类**（命名沿用现有 kebab-case 习惯）：

| 类 | 用途 | 关键属性 |
| --- | --- | --- |
| `.page-header` | 四页统一页头 | `padding: 32px 40px 0`；无 tabs 时 `border-bottom:1px solid hsl(var(--border)); padding-bottom:16px` |
| `.page-header-subtitle` | 副标题 | `font-size:13px; color:hsl(var(--muted-foreground)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis` |
| `.overview-band` | 概览带容器 | `max-width:var(--content-max); margin:24px auto 0` |
| `.overview-band.is-compact` | 形态 A | `height:72px; display:flex; align-items:center; gap:24px; padding:0 20px; border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card))` |
| `.overview-band.is-cards` | 形态 B | `display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:14px` |
| `.progress-track` / `.progress-fill` | 自绘进度条 | `height:6px; border-radius:3px; background:hsl(var(--border))` / `background:hsl(var(--primary))`，`is-complete` 时 `hsl(var(--success))` |
| `.metric-inline` | 紧凑条内指标 | 标签 11px muted + 数值 18px/650 `tabular-nums` |
| `.section-label.is-archive` | 归档区分组标题 | `font-size:12px; font-weight:600; color:hsl(var(--muted-foreground))` |
| `.archive-divider` | 主区 / 归档区分隔 | `border-top:1px dashed hsl(var(--border)); margin:16px 0` |
| `.overdue-banner` | 今天逾期提示条 | `height:40px; border-radius:8px; background:hsl(var(--warning)/.1); border:1px solid hsl(var(--warning)/.3); color:hsl(var(--warning-foreground)); font-size:12px` |
| `.task-row.is-overdue` | 逾期行 | `box-shadow: inset 3px 0 0 hsl(var(--destructive))` |
| `.group-card` | 任务总览分组容器 | `border:1px solid hsl(var(--border)); border-radius:12px; background:hsl(var(--card)); margin-bottom:20px` |
| `.group-card-header` | 分组卡头 | `display:flex; align-items:center; gap:10px; padding:14px 16px` |
| `.filter-chip` | 筛选 chip | 沿用 `.workspace-tools button` 尺寸，`[aria-pressed=true]` 走 `.workspace-tools button[aria-pressed=true]` 现有样式 |
| `.coverage-details` | 口径折叠块 | `summary` 12px muted；内容 12px/1.7 `max-width:65ch` |
| `.board-card-list .card-list-item` | 卡片自适应 | 去掉 `height:180px`，改 `padding-bottom:12px` |

**删除 / 替换**：`daily-progress`（L90-L92）、`today-board-view .board-columns{height:480px}`（L645）、`.activity-chart{min-width:1550px}`（L555，P2 降为 1100px）。

## 13. 组件接口调整

| 组件 | 变更 |
| --- | --- |
| `DayMetrics` | 新增 `variant?: 'cards' \| 'compact'`（默认 `cards`）；`breakdown` 口径下拉在 `compact` 下渲染到概览带右侧；新增 `notes?: Partial<Record<'completed' \| 'unfinished' \| 'rate' \| 'focus', string>>` 用于卡底 11px 口径行（昨日小结传「未安排日期的任务不计入」与「完成 ÷（完成 + 未完成）」） |
| `TaskSection` | `tone` 增加 `'archive'`；新增 `summary?: string`（折叠态右侧摘要，如「3 项 · 最近 18:20」） |
| `TaskRow` | meta 渲染改为固定顺序 + 截断；新增 `isOverdue` 视觉态（由 `due < today && status==='todo'` 推导，不新增 props） |
| `VirtualCardList` | `itemHeight` 保留为 `estimateSize` 初始值；新增 `measureElement` 绑定，移除行内固定 `height` |
| `DailyReview` | 关闭按钮文案化；新增「加入今天」动作（复用 `useTaskStore.getState().updateTask`） |
| `KanbanView` | 列顺序常量外提为 `BOARD_ORDER`；搜索框 slot 上移到页头（通过 `MainLayout` 传入或页面内自建页头，二选一，**不要两处都有页头**） |

## 14. 风险与降级

| 风险 | 说明 | 降级方案 |
| --- | --- | --- |
| 卡片高度自适应 + 虚拟列表 | `VirtualCardList` 现为固定 180px 步长；改动态测量后拖拽预览、键盘上下移动（`scrollToIndex`）与 `rangeExtractor` 的行为都需回归 | 若动态测量出现抖动，保留固定步长，仅把卡片改为 `min-height:96px` 并接受列内少量留白 |
| 看板列高度自适应 | 去掉 480px 后，`today-board-view` 由 `display:block` 整页滚动改为 flex 布局，需同时处理 `overflow` 与列内滚动 | 先保留整页滚动，仅把 480px 改为 `min-height:480px; height:auto` |
| 原生 `<progress>` 替换 | 需保证 `role="progressbar"` + `aria-valuenow/min/max` 等价可访问性 | 用 `<div role="progressbar" aria-label="今日任务完成进度" aria-valuenow aria-valuemin="0" aria-valuemax>` |
| 口径变更（D2，已确认必须执行） | ① `daily.unfinished` 变小 → `daily.rate` 升高，历史小结数字与旧版本不可直接对比；② `reviewTasks` 随之收窄，专注时间中的「任务区间」部分不再包含未安排日期任务；③ 需同步改 `DailyReview.tsx` L46 文案与 `tests/core.test.ts` L763-L779 断言 | **不允许降级为「只加口径提示」**。若担心历史对比断裂，可在「口径说明」折叠块中加一句「本版本起未安排日期的任务不计入」（不改数据、不加开关） |
| `<details>` 折叠区 | 需确认深色主题与键盘可达（`summary` 可聚焦、`focus-visible` 环） | 用按钮 + `aria-expanded` 自建折叠，样式与 `.section-label` 一致 |
| 页头双写风险 | 看板 / 小结若自建页头，会与 `MainLayout` 的 `workspace-header` 重复 | 统一由 `MainLayout` 渲染页头，页面组件只渲染 L2–L4 |
| 性能 | 概览带与逾期计数每次渲染重算 | 计数走 `useMemo`，与现有 `groups` 计算合并 |

## 15. 验收清单

**结构**

- [ ] 四页均为「页头 → 概览带 → 主工作区 → 归档区」，页内无第二个页面标题，无 eyebrow。
- [ ] 今天视图删除「我的一天」；分组名不再出现「本日任务总览」。
- [ ] 看板列顺序为 未完成 → 进行中 → 已完成 → 已取消。
- [ ] 昨日小结关闭按钮为文字「回到今天」，行为仍回到今天视图。
- [ ] 侧栏分组与条目顺序未变（今日看板 / 昨日小结仍在「视图与回顾」）；仅「昨日小结」图标改为 `History`，文案仍为「昨日小结」。

**口径（D2）**

- [ ] `statistics.ts` L62-L64 已删除 `(!s.plannedDate && !s.dueDate)` 分支；`plannedDate ≤ 昨日` 与 `dueDate ≤ 昨日` 两个分支保留。
- [ ] 既无计划日期也无截止日期的未完成任务**不出现在**「未完成」数值、完成率分母、专注时间与「昨日未完成的任务」列表中。
- [ ] 有截止日期但无计划日期的任务**仍然计入**（未完成 + 完成率分母）。
- [ ] 完成率 = 完成 ÷（完成 + 未完成），与 `daily.rate` 一致；`board.*`、`overdue`、全局 `rate` 未被改动。
- [ ] 「未完成」卡底显示「未安排日期的任务不计入」；「口径说明」折叠块文案已同步（不再出现「以及未安排日期的任务」）。
- [ ] `tests/core.test.ts` L763-L779 断言已按新口径复核并通过，且新增「未安排日期任务不计入 `daily.unfinished`」回归断言。

**排版**

- [ ] 分组标题统一 15px/650；归档区标题 12px/600；页内无 11px 以下的字号（图表刻度除外）。
- [ ] 概览带高度：紧凑条 72px，指标卡组 ≤ 120px；主工作区首行在 1080p 窗口首屏内可见。
- [ ] 所有数字使用 `tabular-nums`；单位与数值 baseline 对齐。
- [ ] 任务行 meta 最多 4 项，超出显示「+N」；逾期行有左侧 3px 红条。

**交互与可访问性**

- [ ] 进度条具备 `role="progressbar"` 与 `aria-valuenow`；深色主题下对比度 ≥ 4.5:1。
- [ ] 口径说明与次级图表默认折叠，可键盘展开。
- [ ] 筛选 chip 使用 `aria-pressed`；分组维度切换使用 `role="group"` + `aria-pressed`。
- [ ] `prefers-reduced-motion` 下无过渡抖动（沿用现有 media query）。

**回归**

- [ ] 今天 / 总览的拖拽排序与虚拟列表（> 80 项）行为不变。
- [ ] 看板拖拽、状态下拉、依赖风险确认流程不变。
- [ ] 昨日小结「加入今天」后，今天视图与今日看板计数同步更新。
