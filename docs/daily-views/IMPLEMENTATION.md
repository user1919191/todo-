# 日常四视图实现说明

按 `../daily-views-redesign.md` 的 P0、P1 范围实施；D1、D2、D3 均已落实。没有新增依赖、IPC 通道或返回字段，保留工作区原有的其他改动。

## 已实现

- 页头由 `MainLayout` 统一渲染；今天删除「我的一天」，小结删除页内重复标题。看板搜索上移页头，小结刷新与「回到今天」通过 portal 放入同一页头操作区。
- 今天使用 72px 紧凑概览带、自绘可访问进度条、待办/逾期/专注计数，「接下来」作为主分组；逾期提示可批量顺延计划日期，保留截止日期。
- 任务总览使用 96px 指标卡、项目/截止/优先级分组及三种可组合筛选。项目组头展示颜色、待办数、逾期数与进度，无项目排最后。项目分组保留拖拽；截止和优先级分组保持日期/优先级语义，不开放组内手动排序。
- 任务行 meta 按项目、计划、截止、时长、优先级、子任务、标签排列，最多四项，剩余信息汇总为带说明的 `+N`；逾期任务增加左侧竖条与胶囊。
- 已完成/已取消采用归档样式，默认折叠，标题显示数量和最近完成时间摘要。
- 看板顺序为未完成、进行中、已完成、已取消；压缩统计，按剩余空间安排列高度；未完成列常驻底部添加按钮。卡片高度自适应，虚拟列表用 `measureElement` 测量，保留焦点与拖拽元素的 `rangeExtractor`。
- 小结主工作区展示完成时间线和未完成任务，可单项/全部加入今天。按钮依据当前任务状态禁用，不修改历史统计快照；安排后现有 store 同步刷新今天页和今日看板。
- 时间分布、今日回顾与口径说明默认折叠，可键盘展开；图头长说明移入对应口径折叠块。
- 侧栏只将「昨日小结」图标由 Sun 改为 History，分组、顺序及命名不变。
- 服务层只删除 `unfinished` 的 `(!s.plannedDate && !s.dueDate)` 分支，保留计划/截止两个分支。完成率和任务时间自动跟随集合收窄；`board.*`、全局 `overdue` 和 `rate` 的公式未改。

## 文件

| 文件 | 职责 |
| --- | --- |
| `src/renderer/layouts/MainLayout.tsx` | 统一页头、副标题、看板搜索、小结动作插槽 |
| `src/renderer/features/tasks/components/TaskWorkspace.tsx` | 今天/总览结构、概览、分组、筛选与顺延动作 |
| 同目录 `dailyViewModel.ts` | 总览分组与归档摘要纯派生 |
| 同目录 `TaskSection.tsx`、`TaskRow.tsx` | 分组层级、归档语义、meta 与逾期状态 |
| 同目录 `VirtualCardList.tsx` | 卡片动态测量 |
| `src/renderer/features/kanban/KanbanView.tsx` | 列顺序、紧凑统计、搜索接入、列底添加与折叠回顾 |
| `src/renderer/features/daily-review/DailyReview.tsx` | 完成时间线、安排今天、页头操作、折叠归档与口径 |
| 同目录 `DayMetrics.tsx`、`DayActivityChart.tsx` | 两种概览形态、口径注记及图头精简 |
| `src/renderer/features/navigation/Sidebar.tsx` | History 图标 |
| `src/main/services/statistics.ts` | D2 唯一的服务逻辑改动 |
| `src/renderer/styles/globals.css` | 四页排版令牌、概览、工作区、归档、动态卡片和主题样式 |
| `tests/core.test.ts`、`tests/day-workspace-ui.ts` | 日期口径与真实 Electron 回归 |

## 取舍与可选项

- P2 未实施：近七日对比/完成指标、活动图时段裁剪及 1100px 宽度、按优先级排序。总览第四张卡改为「进行中的项目」，从本地待办集合派生，不添加额外统计请求；其余三张分别为待办、今日到期、已逾期。
- 宽屏概览带严格采用 72px / 96px；窄窗口允许换行或两列卡片，以保持文字和操作可读。
- 看板保留页面滚动，同时列内容独立滚动；列用 flex 自适应高度和 330px 最小工作区，去除原固定 480px。
- 原有今天/总览/项目 tabs 的可用模式保持不变；这次不新增视图入口。
- 今天专注计数复用现有日统计接口；不引入周统计或新的 IPC 契约。

## 验证

- `npm.cmd run lint`：通过。
- `npm.cmd test`：43/43 通过。原有昨日历史快照断言无需改值；新增测试同时覆盖无日期排除、仅截止日期保留、完成率、任务时间、看板统计及全局公式。
- `npm.cmd run build`：通过。
- `node scripts/run-ui-tests.cjs day`：8 个真实 Electron 场景通过，使用隔离测试数据库，包含四页结构与主题、历史时间区间、标签、单项/批量安排、今天/看板同步、120 项列表指针拖拽与键盘排序、动态卡片首尾导航与不重叠、看板拖拽/状态下拉，以及依赖风险取消/确认。
- `git diff --check`：本次相关文件通过。
- 完整旧套件 `node scripts/run-ui-tests.cjs` 未跑完：在无关的提醒声音断言中仍期待「轻柔提示音」，而当前界面为「叮叮叮」。未为通过此测试而修改声音功能或该旧断言；受影响的列表/看板行为已纳入上述专项回归。

## 本地截图

截图生成于 `.audit/`，不提交测试数据或构建产物。

| 页面 | 亮色 | 暗色 |
| --- | --- | --- |
| 今天 | `.audit/daily-redesign-today-light.png` | `.audit/daily-redesign-today-dark.png` |
| 任务总览 | `.audit/daily-redesign-overview-light.png` | `.audit/daily-redesign-overview-dark.png` |
| 今日看板 | `.audit/daily-redesign-board-light.png` | `.audit/daily-redesign-board-dark.png` |
| 昨日小结 | `.audit/daily-redesign-review-light.png` | `.audit/daily-redesign-review-dark.png` |

另有 `.audit/daily-review-hours-compact.png`、`.audit/daily-redesign-virtual-list.png` 和 `.audit/daily-redesign-dynamic-board.png`。未使用真实屏幕阅读器进行人工验收。
