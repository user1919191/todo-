# 流程管理：前置任务与子任务展示优化设计

> 本文为**设计方案**，仅基于现有代码只读调研产出，未修改任何项目代码。示例图位于 `docs/flow-display/`。
>
> **交付实现方请直接看「第二部分：开发实现约束」（第 9–19 节）**；第一部分为设计推导与选型说明。图 02、图 03 已审核通过，为视觉验收基准。

## 1. 调研结论（现状）

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 依赖数据 | `Task.predecessorId: string \| null`（**单前置**） | `types/models.ts` L59 |
| 子任务数据 | `Task.subtasks?: Subtask[]`，`Subtask{ title, isDone, sortOrder }` | `types/models.ts` L61、L86-94 |
| 状态字段 | `status: todo/done/canceled` + `workflowStage: todo/doing/review` | `types/models.ts` L2-4、L39、L57 |
| 其他可用字段 | `plannedDate`、`estimatedMinutes`、`priority`、`completion`、`dueDate` | `types/models.ts` L40-56 |
| 视图构建 | 由 `predecessorId` 构造 `children` 映射 + `roots`，递归渲染嵌套 `<ul>` | `src/renderer/features/task-flow/TaskFlowView.tsx` L25-51 |
| 节点渲染 | 标题 + 状态文字 + 计划日期 + 预计分钟 + 短 ID；右侧独立「复制 ID」按钮 | 同上 L37-44 |
| 子任务渲染 | 节点右侧并排的独立卡片，列出全部标题，完成项用删除线 | 同上 L45-48 |
| 样式 | `.flow-tree li > ul` 左边框 + `::before{content:'→'}` 表示流向；`.flow-node` 左侧 3px **硬编码蓝色** `#3182ce`；`.flow-subtask-card` 固定 `200px` 宽 | `src/renderer/styles/globals.css` L364-375、L446、L500-516 |
| 数据来源 | `electronAPI.features.flow({ rootId \| listId \| groupId })` | `TaskFlowView.tsx` L21-22 |

## 2. 现状问题诊断

![现状示意](flow-display/01-current.svg)

1. **两种关系视觉同构**：依赖靠「缩进 + 左边框 + `→` 字符」，子任务靠「右侧并排卡片」。缩进树天然读作「父子层级」，与子任务语义冲突；并排卡片又读作「同级兄弟」。
2. **流向表达弱**：纵向缩进 + 字符箭头，横向「谁挡着谁」的方向感不足。
3. **状态无语义色**：状态只有文字，左侧色条恒为 `#3182ce`，与真实状态无关。
4. **缺最关键信息**：没有「阻塞 / 可开始」表达——流程视图最该回答的问题是「现在卡在哪一步」。
5. **子任务不可控**：无进度汇总、不可折叠，条目多时行高暴涨，把依赖连线拉长错位。
6. **长链退化**：层级越深越窄（`min-width:190px` 与 `width:min(100%,360px)` 混用），深链难读。
7. **断链无解释**：前置任务不在筛选范围内时，链在此处直接开始，用户不知道为什么。
8. **环依赖会静默消失**：`roots` 过滤条件为「无前置或前置不在集合内」，若 A↔B 互为前置，两者都不是 root，整条链不渲染且无任何提示。
9. **常驻噪音**：短 ID 文本 + 独立复制按钮与流程信息无关，却占用视觉权重。

## 3. 设计目标

- 一眼分清 **依赖（前置 → 后续）** 与 **分解（任务 → 子任务）** 两种关系。
- 状态、进度、阻塞态一眼可读，不依赖阅读文字。
- 长链、多链、分支不塌陷；异常（断链、成环）有显式提示。
- 沿用现有视觉体系（CSS 变量、10–11px 圆角、11–13px 字号、lucide 图标），**零新增依赖**。

## 4. 方案对比与选型

| 方案 | 描述 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- | --- |
| A 改良纵向树 | 保留缩进树，子任务改为卡片内清单 | 改动最小 | 层级语义混淆仍在，深链仍窄 | 作为**窄屏/长链降级模式** |
| **B 横向依赖链** | 左→右链路，节点等宽卡片，子任务内化为进度条 + 可展开清单 | 流向直观、关系分明、空间利用稳定 | 链很长时需横向滚动 | **推荐主模式** |
| C 阶段看板列 | 按 todo/doing/review 分列 | 贴合执行态 | 丢失依赖方向与先后顺序 | 不采用 |

选型理由：数据是**单前置**，结构本质是「森林（链 + 分叉）」而非 DAG，横向链路可以 1:1 还原且不需要图布局算法；SVG 手绘折线即可，零依赖。

## 5. 推荐方案：横向依赖链 + 内嵌子任务

![推荐方案示例](flow-display/02-proposed-chain.svg)

### 5.1 整体结构

```
页头（标题 + 一句话说明）
工具条（项目组 / 项目筛选 · 展开全部子任务 · 图例）
└─ 链分组容器 ×N（浅底圆角卡片）
   ├─ 分组头：根任务名 · 步数 · 阻塞数 · 分支数
   └─ 节点链路：占位前置 ─▶ 节点 ─▶ 节点（分叉时上下堆叠）
```

- **链分组**：每条链一个浅底容器（`hsl(var(--muted)/.25)`，圆角 14px，padding 16–24px），链间 20px 间距，避免多链视觉缠绕。
- **节点固定宽 248px**，不随层级压缩；链内容超出时容器内横向滚动（沿用现有 `.flow-tree{overflow:auto}`）。
- 节点间距 56px，容纳连线、箭头与「等待前置」标签。

### 5.2 节点卡片

![节点规格](flow-display/03-node-spec.svg)

| 区域 | 规格 |
| --- | --- |
| 容器 | 宽 248px，最小高 128px，圆角 11px，1px `--border`，阴影沿用 `0 4px 14px hsl(225 40% 18% / .05)` |
| 状态色条 | 顶部 3px（替代现在硬编码的左侧蓝条），颜色随状态变化 |
| 状态徽标 | 4px 圆点 + 11px 文案 |
| 标题 | 13px / 600，最多两行截断 |
| 元信息 | 图标 + 数值 chips（计划日期、预计时长），11px `--muted-foreground` |
| 子任务进度 | 4px 进度条 + `已完成/总数`，整行可点击展开 |
| 操作区 | 复制 ID、打开详情，**hover / focus 时才出现**；短 ID 文本不再常驻 |
| 选中态 | 2px 主色外环（与任务行选中态风格一致） |

### 5.3 子任务展示（关键改动）

- **默认折叠为进度条 + 计数**，不再常驻展开，也不再作为独立并排卡片——从属关系由「卡片内部」表达。
- 展开后为卡片内清单：12px 勾选框 + 文本；已完成项用**弱化色 + 勾选图标**，不再用删除线（密集列表中删除线降低可读性）。
- 最多显示 5 条，超出显示「还有 N 项」。
- 工具条提供「展开全部子任务」全局开关；展开状态用局部 state，不写回数据库。
- 进度条颜色：全部完成用 success，部分完成用 primary，0 进度用 `--border`。

### 5.4 依赖连线

- 1.5px SVG 折线（elbow，圆角 8px）+ 实心箭头，从父卡片右缘中点连到子卡片左缘中点；分叉时先水平、再垂直、再水平。
- **线型编码前置是否满足**：前置已完成 → 主色实线；前置未完成 → 灰色虚线（`4 3`）+ 线上方「等待前置」标签。
- 连线只表达依赖，不表达时间；时间信息留在节点元信息里。

### 5.5 阻塞态 / 可开始态

| 条件 | 表现 |
| --- | --- |
| 前置存在且未完成（`status !== 'done'`） | 虚线边框、背景降低饱和、右上角琥珀徽标「等待前置完成」 |
| 前置已完成或无前置，且自身为待办 | 主色描边徽标「可开始」 |
| 前置已取消 | 徽标「前置已取消」，连线灰色虚线 |

这是本次优化中信息价值最高的一项：无需点开详情即可判断卡点。

### 5.6 断链与成环

- **范围外前置**：链头补一个虚线占位节点「前置任务 / 不在当前筛选范围 / 放宽筛选查看」，点击可放宽筛选或跳转到该任务。
- **成环**：视图层做一次环检测，命中时分组头显示红色提示「依赖成环，已截断显示」，环上节点加描边标记，避免整条链静默消失。

### 5.7 工具条与图例

- 保留现有「项目组 / 项目」筛选。
- 新增「展开全部子任务」开关、「仅看未完成链」开关。
- 图例常驻一行：状态色点（待办 / 进行中 / 待验收 / 已完成 / 已取消）、线型（前置已满足 / 未满足）、阻塞徽标。

### 5.8 交互与动效

- 点击卡片 → 打开任务详情（沿用现有 `selectTask`）。
- 点击子任务进度行 → 展开/折叠清单。
- 键盘：Tab 顺序沿链从左到右；Enter 打开详情；清单展开后可 Tab 进入勾选框。
- 动效仅保留展开/折叠高度 160ms、连线与徽标颜色 200ms，不做位移动画。

### 5.9 视觉 token

沿用现有变量，仅新增两个语义色（需同时提供暗色值）：

| token | 亮色建议 | 用途 |
| --- | --- | --- |
| `--success` | `150 48% 35%`（≈ `#2F855A`） | 已完成状态条、满进度条 |
| `--warning` | `40 89% 40%`（≈ `#C2850B`） | 待验收状态条、阻塞徽标 |

状态色映射：待办 = `--muted-foreground/.45`；进行中 = `--primary`；待验收 = `--warning`；已完成 = `--success`；已取消 = `--muted-foreground` + 标题删除线。

### 5.10 可访问性

- 卡片内提供 `sr-only` 文案：「前置任务：xxx，未完成」。
- 子任务清单使用 `role="group"` + `aria-expanded` + `aria-label="xxx 的子任务"`（沿用现有 aria-label 约定）。
- 现有 `--muted-foreground` 在卡片白底上对比度约 4.9:1，满足 AA；琥珀徽标文字使用深色（`#9A6B00`）而非亮色。

### 5.11 降级与响应式

- 容器宽度 < 720px 或链长 > 6 步：自动切换方案 A（纵向树 + 卡片内清单），节点宽 100%。
- 提供手动「紧凑模式」开关：隐藏元信息行，节点宽 180px。

## 6. 数据与实现映射（建议，未实施）

数据层**无需改动**，`predecessorId` + `subtasks` 已足够。视图层建议派生：

| 派生数据 | 计算方式 |
| --- | --- |
| `chains` | 按 root 分组（沿用现有 `roots`/`children` 逻辑） |
| `blocked` | `predecessorId` 存在且前置 `status !== 'done'` |
| `subtaskStats` | `{ done, total }` = `subtasks.filter(s => s.isDone).length / subtasks.length` |
| `orphanPredecessor` | 前置 ID 不在当前结果集内 |
| `cycleNodes` | 遍历 `predecessorId` 链做环检测 |

组件拆分建议：`FlowChainGroup` / `FlowNodeCard` / `FlowSubtaskList` / `FlowConnector`（SVG）。样式新增 `flow-*` 类，沿用 CSS 变量，不引入图可视化库。

## 7. 验收清单

- [ ] 不看文字即可分辨依赖方向与子任务从属关系
- [ ] 每个节点的状态、进度、是否被阻塞一眼可读
- [ ] 8 步以上的链不压扁节点，可横向滚动
- [ ] 分支（一个任务被多个后续依赖）连线不交叉
- [ ] 范围外前置与成环均有显式提示
- [ ] 子任务默认折叠，展开/折叠不改变依赖线布局
- [ ] 亮/暗主题下状态色与徽标对比度达标
- [ ] 键盘可完整走完「浏览链路 → 展开子任务 → 打开详情」

## 8. 后续可选增强（本次不做）

- 链路上叠加时间轴（按 `plannedDate` 排布），识别排期冲突
- 依赖冲突提示：前置计划完成日晚于后续计划开始日
- 拖拽改接前置（需谨慎处理成环校验）

---

# 第二部分：开发实现约束（交付实现方）

> 本部分为**可直接执行的实现规约**，面向实现模型/开发者。第 5 节的图 02、图 03 已审核通过，是视觉验收基准；本部分把图中的隐含约定显式化为硬性约束。凡与图不一致的取舍，必须在交付说明中逐条列出理由。

## 9. 参考图与验收基准

| 图 | 相对路径 | 绝对路径 | 用途 |
| --- | --- | --- | --- |
| **02 推荐方案（已审核通过）** | `docs/flow-display/02-proposed-chain.svg` | `e:\Personal Data\todo-\docs\flow-display\02-proposed-chain.svg` | 整体布局、连线、阻塞态、图例、分组的实现基准 |
| **03 节点规格（已审核通过）** | `docs/flow-display/03-node-spec.svg` | `e:\Personal Data\todo-\docs\flow-display\03-node-spec.svg` | 节点卡片 10 项标注、阻塞/选中态、连线图例的实现基准 |
| 01 现状（仅对照） | `docs/flow-display/01-current.svg` | `e:\Personal Data\todo-\docs\flow-display\01-current.svg` | 现状问题对照，**不要按此实现** |

实现前置动作：先打开图 02、图 03 逐项对照，再动手写代码。示例图中的 hex 色值仅为示意，**实现时一律走 CSS 变量**（见 12 节）。

## 10. 改动范围

### 10.1 允许改动的文件（白名单）

- `src/renderer/features/task-flow/TaskFlowView.tsx`（可重写）
- `src/renderer/features/task-flow/` 下**新增**文件，建议命名：`flowGraph.ts`（纯派生逻辑）、`FlowChainGroup.tsx`、`FlowNodeCard.tsx`、`FlowSubtaskList.tsx`、`FlowConnector.tsx`、`FlowLegend.tsx`
- `src/renderer/styles/globals.css`：仅允许新增/替换 `flow-*` 规则与本节列出的 token；不得触碰其他选择器

已确认可安全重构的现有类（仅 `TaskFlowView.tsx` 引用）：`.flow-tree`、`.flow-node`、`.flow-node-row`、`.flow-node-shell`、`.flow-node-copy`、`.flow-subtask-card`、`.flow-subtask-card-title`。`.flow-grid` 当前**无任何组件引用**，可删除。

### 10.2 禁止事项

- 禁止修改 `types/models.ts`、数据库 schema、`src/main/**`、`src/preload/index.ts`、任何 IPC 通道与 `validated-ipc.ts`
- 禁止新增 npm 依赖；禁止引入 G6 / AntV X6 / react-flow / d3 / mermaid 等图可视化库（连线用原生 SVG 手绘）
- 禁止修改其他视图（列表、看板、详情、日历、统计、复盘）及其样式
- 禁止修改共享类 `.feature-page` / `.feature-heading` / `.feature-toolbar` 的现有定义
- 禁止把子任务卡片放回节点外侧并排（这是本次要消除的问题）
- 禁止用缩进表达依赖关系；禁止用删除线表示已完成的子任务
- 禁止在卡片上常驻显示任务 ID 文本
- 禁止静默丢弃节点（成环、范围外前置必须显式呈现）
- 禁止引入拖拽编排、连线编辑、时间轴等第 8 节列出的增强项
- 禁止新增任何 IPC 调用（子任务勾选复用现有 `electronAPI.subtasks.toggle`）

### 10.3 必须保持的现有行为

- 数据获取仍为 `window.electronAPI.features.flow(scope)`，`scope` 语义（`rootId` / `listId` / `groupId`）不变
- 筛选器（项目组 / 项目）行为与 `root` 模式下隐藏筛选器的逻辑不变
- 点击节点仍调用 `useUIStore.getState().selectTask(id)` 打开详情
- 复制 ID 仍走 `window.electronAPI.tasks.copyId(id)`，保留 `sr-only`「已复制」提示
- 加载 / 错误 / 空态文案与 `role="status"` / `role="alert"` 保持
- 数据刷新仍由 `useTaskStore(s => s.tasks)` 修订触发，禁止改为轮询或新增订阅通道
- `useEffect` 的 `live` 竞态保护写法保持

## 11. 数据派生（`flowGraph.ts`，纯函数、无副作用）

### 11.1 类型

```ts
export type FlowState = 'done' | 'canceled' | 'doing' | 'review' | 'todo';

export interface FlowNode {
  task: Task;
  depth: number;                       // 0 = 链根
  state: FlowState;                    // 展示状态
  blocked: boolean;                    // 前置存在且未完成
  blockedReason: 'predecessor-open' | 'predecessor-canceled' | null;
  ready: boolean;                      // 无前置或前置已完成，且自身为 todo
  predecessorTitle: string | null;     // 前置在结果集内
  orphanPredecessorId: string | null;  // 前置不在结果集内
  subtaskDone: number;
  subtaskTotal: number;
  children: FlowNode[];
}

export interface FlowChain {
  rootId: string;
  root: FlowNode;
  stepCount: number;      // 节点总数
  blockedCount: number;
  branchCount: number;    // 拥有 >1 个后续任务的节点数
  maxDepth: number;
  hasCycle: boolean;
  cycleNodeIds: string[];
}
```

### 11.2 状态映射（文案必须与现状一致）

| 判定顺序 | 条件 | `state` | 文案 |
| --- | --- | --- | --- |
| 1 | `status === 'done'` | `done` | 已完成 |
| 2 | `status === 'canceled'` | `canceled` | 已取消 |
| 3 | `workflowStage === 'doing'` | `doing` | 进行中 |
| 4 | `workflowStage === 'review'` | `review` | 待验收 |
| 5 | 其他 | `todo` | 待办 |

### 11.3 图构建与环检测

```ts
export function buildFlowGraph(items: Task[]): { chains: FlowChain[]; cycleNodeIds: Set<string> } {
  const byId = new Map(items.map(t => [t.id, t]));
  const cycleNodeIds = new Set<string>();
  const children = new Map<string, Task[]>();

  // 环检测：沿 predecessorId 向上走，命中当前路径即成环；每个节点至多访问一次，整体 O(n)
  const state = new Map<string, 'visiting' | 'done'>();
  const inCycle = (id: string): boolean => {
    if (state.get(id) === 'done') return false;
    const path: string[] = [];
    let cur: string | undefined = id;
    while (cur && byId.has(cur)) {
      if (state.get(cur) === 'visiting') { path.slice(path.indexOf(cur)).forEach(n => cycleNodeIds.add(n)); return true; }
      if (state.get(cur) === 'done') break;
      state.set(cur, 'visiting'); path.push(cur);
      cur = byId.get(cur)!.predecessorId ?? undefined;
    }
    path.forEach(n => state.set(n, 'done'));
    return false;
  };

  for (const task of items) {
    const pid = task.predecessorId;
    if (!pid || pid === task.id || !byId.has(pid)) continue; // 自指按断链处理
    if (inCycle(task.id) || cycleNodeIds.has(task.id) || cycleNodeIds.has(pid)) continue;
    (children.get(pid) ?? children.set(pid, []).get(pid)!).push(task);
  }

  const roots = items.filter(t => !t.predecessorId || !byId.has(t.predecessorId) || cycleNodeIds.has(t.id));
  // 排序：链内子节点按 sortOrder 升序（次选 createdAt）；链间按 root.sortOrder 升序。禁止按标题排序。
  // 递归构造 FlowNode（depth 递增），并累计 stepCount / blockedCount / branchCount / maxDepth
  // 成环节点：各自作为独立 chain 的 root，chain.hasCycle = true，并在分组头展示告警
  return { chains, cycleNodeIds };
}
```

### 11.4 字段判定规则

| 字段 | 规则 |
| --- | --- |
| `blocked` | `predecessorId` 存在且在结果集内且前置 `status !== 'done'` |
| `blockedReason` | 前置 `status === 'canceled'` → `'predecessor-canceled'`；否则 `'predecessor-open'` |
| `ready` | `!blocked && state === 'todo'` |
| `orphanPredecessorId` | `predecessorId` 存在但不在结果集内（含自指） |
| `predecessorTitle` | 前置在结果集内时取其 `title`，否则 `null` |
| `subtaskDone/Total` | `subtasks?.filter(s => s.isDone).length ?? 0` / `subtasks?.length ?? 0` |
| `branchCount` | `children.length > 1` 的节点计数 |

## 12. 布局算法

- 节点固定宽 `--flow-node-w: 248px`；折叠态最小高 128px；展开态高度自适应
- 水平间距 `--flow-gap-x: 56px`（必须容纳箭头与「等待前置」标签）；分支垂直间距 `--flow-gap-y: 20px`
- 坐标：`x = depth × (248 + 56)`；分支子树高度 = Σ 子树高度 + gap；父节点 `y = 子树包围盒垂直中心 − 自身高度 / 2`（如图 02 链 2 的节点 A）
- **同一行节点顶对齐**；只有分支父节点做垂直居中
- 展开/折叠子任务会改变节点高度 → 必须重算所在链的布局（`useMemo` 依赖 `expandedIds`），且连线随之重绘
- 链容器 `overflow-x: auto`，节点禁止 `flex-shrink`；容器最小宽度 = `maxDepth × 304 + 48`
- 降级触发（满足任一）：链容器可用宽度 < 720px（用 `ResizeObserver` 观测）；`maxDepth > 6`；用户开启「紧凑模式」
  - 降级形态：纵向树（可复用现有 `.flow-tree` 缩进结构）+ **卡片内**子任务清单；**不得**回退到并排子任务卡片
  - 紧凑模式：隐藏元信息行，节点宽 180px

## 13. 组件与 DOM 结构约束

### 13.1 组件职责与 props

```ts
interface FlowNodeCardProps {
  node: FlowNode;
  selected: boolean;                  // useUIStore.activeTaskId === task.id
  expanded: boolean;
  compact: boolean;
  copied: boolean;
  onSelect: (taskId: string) => void;
  onToggleExpand: (taskId: string) => void;
  onCopyId: (taskId: string) => void;
  onToggleSubtask: (subtaskId: string) => void;
}
```

`TaskFlowView` 负责：数据获取、派生（`useMemo`）、工具条、图例、`expandedIds: Set<string>` 局部状态、`copiedId`、降级判定。

### 13.2 DOM 硬性约束（HTML 合法性）

**禁止 `<button>` 内嵌 `<button>`**（HTML 非法、React 警告、屏幕阅读器异常）。节点卡片必须采用「容器 + 同级交互元素」结构：

```html
<article class="flow-node" data-state="doing" aria-label="...">
  <button type="button" class="flow-node-main">…状态行 + 标题 + 元信息…</button>   <!-- 打开详情 -->
  <div class="flow-node-actions">                                                   <!-- hover / focus-within 显示 -->
    <button type="button" aria-label="复制任务 ID：xxx">…</button>
    <button type="button" aria-label="打开任务详情：xxx">…</button>
  </div>
  <div class="flow-subtasks">
    <button type="button" class="flow-subtasks-toggle" aria-expanded="false">子任务 · 进度条 · 2/4</button>
    <ul class="flow-subtasks-list" role="group" aria-label="xxx 的子任务">…</ul>
  </div>
</article>
```

- 子任务勾选使用 `<button role="checkbox" aria-checked>` 或原生 `<input type="checkbox">`，与主按钮**同级**
- 子任务区、操作区的点击必须 `stopPropagation()`，不得触发 `onSelect`
- 卡片除交互元素外的空白区域点击可触发 `onSelect`，但键盘焦点只落在上述按钮上
- 图标统一使用 `lucide-react`（`Calendar`、`Clock`、`Copy`、`ArrowUpRight`、`ChevronDown`、`Lock`），尺寸 12–15px

### 13.3 状态矩阵（必须逐格实现）

| 展示状态 | 顶部色条 | 圆点 | 徽标 | 边框 / 背景 | 标题 | 指向它的连线 |
| --- | --- | --- | --- | --- | --- | --- |
| 已完成 | `--success` | `--success` | 已完成 | 实线 / `--card` | 常规 | 主色实线 |
| 进行中 | `--primary` | `--primary` | 进行中 | 实线 / `--card` | 常规 | 由前置决定 |
| 待验收 | `--warning` | `--warning` | 待验收 | 实线 / `--card` | 常规 | 由前置决定 |
| 待办 | `--muted-foreground/.45` | `--muted-foreground/.6` | 待办 | 实线 / `--card` | 常规 | 由前置决定 |
| 待办 + 阻塞 | `--muted-foreground/.45` | `--muted-foreground/.6` | 待办 + 「等待前置完成」 | 虚线 `4 3` / `--muted/.35` | 常规 | 灰色虚线 + 「等待前置」 |
| 待办 + 前置已取消 | 同上 | 同上 | 待办 + 「前置已取消」 | 虚线 / `--muted/.35` | 常规 | 灰色虚线 |
| 待办 + 可开始 | 同上 | 同上 | 待办 + 「可开始」 | 实线 / `--card` | 常规 | 主色实线 |
| 已取消 | `--muted-foreground/.45` | `--muted-foreground/.6` | 已取消 | 实线 / `--card` | 删除线 + `--muted-foreground` | 灰色虚线 |
| 选中（叠加态） | — | — | — | 外环 `0 0 0 2px hsl(var(--primary)/.45)` | — | — |

**连线线型由前置任务状态决定**（前置 `done` → 主色实线；否则灰色虚线 + 「等待前置」标签），不由当前节点自身状态决定。

### 13.4 子任务约束

- 默认折叠为「子任务 · 4px 进度条 · `已完成/总数`」；整行是可点击按钮，`aria-expanded` 同步
- 展开后为卡片内清单：12px 勾选框 + 文本；已完成项用**弱化色 + 勾选图标**，禁止删除线
- 最多渲染 5 条，超出显示「还有 N 项」（点击展开全部）
- 进度条颜色：全部完成 `--success`；部分完成 `--primary`；0 进度不填充（底色 `--border`）
- 勾选调用 `window.electronAPI.subtasks.toggle(id)`，**不新增 IPC**；store 刷新后进度与计数自动更新；禁止就地改写 `task` 对象
- 展开状态为局部 `useState<Set<string>>`（key = taskId），「展开全部子任务」写入同一 Set；不持久化、不写数据库

## 14. 样式约束（`globals.css` 可直接落地）

### 14.1 Token（仅新增这 3 个，亮/暗成对）

```css
:root {
  --success: 150 48% 35%;            /* ≈ #2F855A */
  --warning: 40 89% 40%;             /* ≈ #C2850B */
  --warning-foreground: 40 89% 26%;  /* ≈ #9A6B00，徽标与连线标签文字，保证对比度 */
  --flow-node-w: 248px; --flow-gap-x: 56px; --flow-gap-y: 20px;
}
.dark {
  --success: 150 45% 60%;
  --warning: 40 85% 62%;
  --warning-foreground: 40 85% 82%;
}
```

禁止硬编码 hex；除上述 3 个语义色外不得新增颜色。

### 14.2 样式骨架

```css
/* 工具条与图例 */
.flow-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
.flow-legend { display:flex; flex-wrap:wrap; align-items:center; gap:14px; margin-left:auto; font-size:11px; color:hsl(var(--muted-foreground)); }
.flow-legend-dot { width:8px; height:8px; border-radius:50%; }
.flow-legend-line { width:24px; border-top:1.5px solid hsl(var(--primary) / .55); }
.flow-legend-line.is-blocked { border-top-style:dashed; border-top-color:hsl(var(--border)); }
.flow-toggle { height:30px; padding:0 10px; border:1px solid hsl(var(--primary) / .35); border-radius:8px; background:hsl(var(--accent)); color:hsl(var(--primary)); font-size:12px; }

/* 链分组 */
.flow-chain { border:1px solid hsl(var(--border)); border-radius:14px; background:hsl(var(--muted) / .25); padding:16px 24px 24px; }
.flow-chain + .flow-chain { margin-top:20px; }
.flow-chain-head { display:flex; align-items:baseline; gap:10px; margin-bottom:16px; }
.flow-chain-title { font-size:13px; font-weight:600; }
.flow-chain-meta { font-size:11px; color:hsl(var(--muted-foreground)); }
.flow-chain-alert { font-size:11px; color:hsl(var(--destructive)); }
.flow-chain-canvas { position:relative; overflow-x:auto; padding-bottom:8px; }
.flow-chain-layer { position:relative; }
.flow-connectors { position:absolute; inset:0; pointer-events:none; }

/* 节点 */
.flow-node { position:absolute; width:var(--flow-node-w); min-height:128px; display:flex; flex-direction:column; gap:6px; padding:12px; border:1px solid hsl(var(--border)); border-radius:11px; background:hsl(var(--card)); box-shadow:0 4px 14px hsl(225 40% 18% / .05); font-size:12px; overflow:hidden; }
.flow-node::before { content:''; position:absolute; inset:0 0 auto 0; height:3px; background:hsl(var(--muted-foreground) / .45); }
.flow-node[data-state='doing']::before { background:hsl(var(--primary)); }
.flow-node[data-state='review']::before { background:hsl(var(--warning)); }
.flow-node[data-state='done']::before { background:hsl(var(--success)); }
.flow-node.is-blocked { border-style:dashed; background:hsl(var(--muted) / .35); }
.flow-node.is-selected { box-shadow:0 0 0 2px hsl(var(--primary) / .45), 0 4px 14px hsl(225 40% 18% / .05); }
.flow-node.is-canceled .flow-node-title { color:hsl(var(--muted-foreground)); text-decoration:line-through; }
.flow-node.is-placeholder { border-style:dashed; border-color:hsl(var(--muted-foreground) / .4); background:transparent; box-shadow:none; align-items:center; justify-content:center; text-align:center; color:hsl(var(--muted-foreground)); }
.flow-node.is-placeholder::before { display:none; }

.flow-node-main { display:flex; flex-direction:column; gap:6px; width:100%; text-align:left; }
.flow-node-head { display:flex; align-items:center; gap:6px; min-height:20px; }
.flow-node-dot { width:8px; height:8px; flex:none; border-radius:50%; background:hsl(var(--muted-foreground) / .6); }
.flow-node[data-state='doing'] .flow-node-dot { background:hsl(var(--primary)); }
.flow-node[data-state='review'] .flow-node-dot { background:hsl(var(--warning)); }
.flow-node[data-state='done'] .flow-node-dot { background:hsl(var(--success)); }
.flow-node-state { font-size:11px; color:hsl(var(--muted-foreground)); }
.flow-node-badge { margin-left:auto; padding:2px 8px; border-radius:10px; font-size:10px; }
.flow-node-badge.is-blocked { border:1px solid hsl(var(--warning) / .45); background:hsl(var(--warning) / .12); color:hsl(var(--warning-foreground)); }
.flow-node-badge.is-ready { border:1px solid hsl(var(--primary) / .35); background:hsl(var(--accent)); color:hsl(var(--primary)); }
.flow-node-title { font-size:13px; font-weight:600; line-height:1.45; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.flow-node-meta { display:flex; flex-wrap:wrap; align-items:center; gap:10px; font-size:11px; color:hsl(var(--muted-foreground)); }
.flow-node-meta span { display:inline-flex; align-items:center; gap:4px; }

.flow-node-actions { position:absolute; top:8px; right:8px; display:flex; gap:4px; opacity:0; transition:opacity 120ms; }
.flow-node:hover .flow-node-actions, .flow-node:focus-within .flow-node-actions { opacity:1; }
.flow-node-actions button { width:24px; height:24px; display:grid; place-items:center; border:1px solid hsl(var(--border)); border-radius:6px; background:hsl(var(--card)); color:hsl(var(--muted-foreground)); }
.flow-node-actions button:hover { color:hsl(var(--primary)); border-color:hsl(var(--primary)); }

/* 子任务 */
.flow-subtasks { display:flex; flex-direction:column; gap:6px; }
.flow-subtasks-toggle { display:flex; align-items:center; gap:8px; width:100%; font-size:11px; color:hsl(var(--muted-foreground)); }
.flow-subtasks-bar { flex:1; height:4px; border-radius:2px; background:hsl(var(--border)); overflow:hidden; }
.flow-subtasks-bar > i { display:block; height:100%; background:hsl(var(--primary)); }
.flow-subtasks.is-complete .flow-subtasks-bar > i { background:hsl(var(--success)); }
.flow-subtasks-count { font-variant-numeric:tabular-nums; }
.flow-subtasks-list { display:flex; flex-direction:column; gap:6px; margin:0; padding:0; list-style:none; }
.flow-subtasks-list li { display:flex; align-items:flex-start; gap:8px; font-size:12px; }
.flow-subtasks-list li.is-done { color:hsl(var(--muted-foreground)); }
.flow-subtask-check { width:12px; height:12px; margin-top:3px; flex:none; border:1px solid hsl(var(--muted-foreground) / .4); border-radius:3px; }
.flow-subtask-check.is-done { border-color:hsl(var(--primary)); background:hsl(var(--primary)); color:hsl(var(--primary-foreground)); }
.flow-subtasks-more { align-self:flex-start; font-size:11px; color:hsl(var(--primary)); }

/* 连线（SVG） */
.flow-connector { fill:none; stroke:hsl(var(--primary) / .55); stroke-width:1.5; }
.flow-connector.is-blocked { stroke:hsl(var(--border)); stroke-dasharray:4 3; }
.flow-connector-arrow { fill:hsl(var(--primary) / .55); }
.flow-connector-arrow.is-blocked { fill:hsl(var(--border)); }
.flow-connector-label { font-size:10px; fill:hsl(var(--warning-foreground)); }

@media (prefers-reduced-motion: reduce) { .flow-node-actions { transition:none; } }
```

连线规格：1.5px 折线（elbow，转角圆角 8px）+ 实心箭头（8×8px）；从父卡片右缘中点到子卡片左缘中点；分叉时先水平、再垂直、再水平；标签「等待前置」置于虚线正上方居中，10px。

## 15. 交互、动效与可访问性

- 点击卡片主区域 → `selectTask(id)`；点击子任务进度行 → 展开/折叠；点击勾选框 → `subtasks.toggle(id)`；hover/focus 显示操作区
- 键盘：Tab 顺序沿链从左到右；`Enter` / `Space` 触发按钮默认行为；`Escape` 收起当前展开的子任务清单
- 焦点可见性沿用全局 `button:focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 3px; }`
- 动效仅两类：展开/折叠高度 160ms、连线与徽标颜色 200ms；禁止位移动画；`prefers-reduced-motion` 下关闭
- 可访问性：
  - 卡片 `aria-label` 含任务标题与状态；被阻塞节点追加 `sr-only` 文案「前置任务：xxx，未完成」
  - 子任务清单 `role="group"` + `aria-label="{任务标题} 的子任务"`；进度按钮 `aria-expanded`
  - 图例为纯展示，不加 `aria-hidden`（保留可读文本）
  - 对比度：正文 ≥ 4.5:1；徽标文字使用 `--warning-foreground` 而非 `--warning`

## 16. 边界与异常清单（必须全部覆盖）

| 场景 | 期望表现 |
| --- | --- |
| 无任何任务 | 沿用现有「暂无任务链」文案 |
| 链只有 1 个节点 | 正常渲染单个节点，无连线 |
| 子任务 0 条 | 不渲染子任务区，卡片高度不预留空行 |
| 子任务 1–5 条 | 折叠态只显示进度条与计数 |
| 子任务 > 5 条 | 展开后显示前 5 条 + 「还有 N 项」 |
| 标题超长 | 两行截断（`-webkit-line-clamp:2`），不撑破卡片 |
| `plannedDate` / `estimatedMinutes` 缺失 | 对应 chip 不渲染，不显示空值 |
| 前置任务已删除 / 不在筛选范围 | 链头渲染虚线占位节点「前置任务 / 不在当前筛选范围 / 放宽筛选查看」 |
| `predecessorId` 指向自身 | 按断链处理，占位节点文案同上 |
| A ↔ B 互为前置（成环） | 两个节点各自作为链根渲染，分组头显示「依赖成环，已截断显示」告警，节点加标记；**禁止整条链消失** |
| 前置已取消 | 后续节点显示「前置已取消」徽标，连线灰色虚线 |
| 链深度 > 6 | 自动降级为纵向树（或提示使用紧凑模式） |
| 链数量很多（> 50） | 链容器纵向堆叠，页面整体滚动；不要求虚拟滚动，但不得卡顿 |
| 节点数量大（> 200） | 派生与布局必须 `useMemo` 缓存，禁止每节点订阅 store |
| 深色主题 | 3 个新增 token 生效，状态色与徽标对比度达标 |

## 17. 性能约束

- 派生计算（`buildFlowGraph`、布局）必须 `useMemo`，依赖为 `items` 与 `expandedIds`
- 禁止为每个节点单独订阅 `useTaskStore` / `useUIStore`（整页订阅一次即可）
- 展开态使用 `Set<string>`，禁止深层对象展开导致全树重渲染
- 连线 SVG 只绘制当前链；禁止为每条连线创建独立 React 组件树层级过深
- 不得新增任何网络或 IPC 调用

## 18. 实现验收清单（逐条可验证）

- [ ] 视觉与图 02 一致：横向链路、56px 间距、链分组容器、图例、占位节点、分支布局
- [ ] 视觉与图 03 一致：节点 10 项标注、阻塞态、选中态、连线图例
- [ ] 状态矩阵 13.3 每一格均已实现且截图可核对
- [ ] 依赖关系不靠缩进表达；子任务不作为并排卡片出现
- [ ] 阻塞 / 可开始 / 前置已取消三态可见
- [ ] 成环与范围外前置均有显式提示，无节点静默消失
- [ ] 子任务默认折叠；展开/折叠后连线与布局正确重算
- [ ] 无 `<button>` 嵌套；无 React key 警告；`npm run lint`（`tsc --noEmit`）通过
- [ ] 亮/暗主题均通过截图检查
- [ ] 未改动白名单以外的文件；未新增依赖；未新增 IPC

## 19. 交付物

1. 改动文件清单（新增 / 修改 / 删除），逐个说明职责
2. 与图 02、图 03 的差异说明（若有，逐条给出理由）
3. 自测结果：`npm run lint` 输出；亮/暗主题与以下场景截图：多步链、分支、阻塞态、范围外前置、成环、子任务展开、深度 > 6 降级
4. 未覆盖的边界场景说明（如有）
