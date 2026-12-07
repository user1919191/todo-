# 流程展示改造交付说明

按 `docs/flow-display-redesign.md` 第二部分实现，图 02、03 为视觉基准。

## 文件职责

| 文件 | 变更 | 职责 |
| --- | --- | --- |
| `TaskFlowView.tsx` | 修改 | 原有 flow 获取与竞态保护、项目筛选、局部展开状态、三个工具条开关、现有 store 修订刷新及操作反馈 |
| `flowGraph.ts` | 新增 | 展示状态、阻塞/可开始、子任务统计、排序、环检测与链分组；保留环的非循环后续节点 |
| `flowLayout.ts` | 新增 | 水平分支坐标、顶对齐、父节点居中、纵向降级和范围外前置位置 |
| `FlowChainGroup.tsx` | 新增 | 分组、告警、卡片高度观测、布局缓存与重算 |
| `FlowNodeCard.tsx` | 新增 | 节点、内嵌子任务、进度、操作按钮、键盘及辅助技术语义 |
| `FlowConnector.tsx` | 新增 | 原生 SVG 圆角折线、实心箭头、前置状态线型与标签 |
| `FlowLegend.tsx` | 新增 | 五种状态、两种线型和阻塞图例 |
| `flowGraph.test.cjs` | 新增 | 使用已有 esbuild 和 Node 测试运行器验证纯图派生及布局 |
| `../../styles/globals.css` | 修改 | 仅替换/新增 flow 样式和文档指定的亮暗主题 token；删除旧 flow 规则 |

## 与参考图的取舍

- 颜色跟随现有 CSS 变量；图中的示例色不作为硬编码颜色。增加图中未画出的「已取消」图例、未完成链与紧凑模式开关，以满足规约。
- 子任务展开后按实测高度重算布局与连线，采用第 12 节要求，优先于前文「展开不改变依赖线布局」的描述。
- 深度大于 6、窄容器和紧凑模式使用无缩进的纵向节点与显式 SVG 依赖线，优先满足第 10 节「禁止用缩进表达依赖」。紧凑节点宽 180px，其余降级节点占满容器。
- 操作按钮在 hover/focus 时出现在标题右侧，避开右上角阻塞徽标；触摸设备常驻显示，保证可操作。
- 成环节点各自作为链根，保留它们的非循环后续节点；修正文档示例算法可能漏掉这部分后续节点的问题。
- 后台 store 修订刷新时保留已显示节点及键盘焦点，初次加载仍显示原有加载状态。

## 验证

- `npm.cmd run lint`：`tsc --noEmit` 通过。
- `npm.cmd run build`：Electron 主进程、preload、renderer 构建通过。
- `node --test src/renderer/features/task-flow/flowGraph.test.cjs`：验证成环输入顺序、环后续、自指、范围外前置、五态优先级、阻塞与可开始、排序、计数、分支展开和 1000 节点长链。
- Chromium 中挂载真实 `TaskFlowView`，使用内存任务数据及模拟现有 electronAPI，验证展开/折叠/全部展开、超过 5 项、勾选后 store 刷新、复制不打开详情、点击打开详情、Escape 收起并返回焦点、root 模式筛选隐藏、空态、错误态、保留未完成链的已完成祖先、9 步链降级、650px/375px 窄屏、180px 紧凑节点及减少动态效果；无 React 或运行时错误。
- 已核对亮暗主题截图，包括多步链、分支、阻塞、范围外前置、成环及子任务展开。截图与检查脚本是本地 `.audit/` 产物，不纳入产品代码。

| 截图 | 本地路径 |
| --- | --- |
| 亮色总览 | `.audit/flow-light-overview.png` |
| 亮色展开 | `.audit/flow-light-expanded.png` |
| 暗色展开 | `.audit/flow-dark-expanded.png` |
| 暗色深链降级 | `.audit/flow-dark-long-chain.png` |
| 窄屏分支 | `.audit/flow-narrow.png` |
| 紧凑模式 | `.audit/flow-compact.png` |
| 375px 窄屏 | `.audit/flow-small-375.png` |

## 验证边界

此次交互检查模拟 IPC 返回值，没有写入用户实际数据库；真实数据库写入、系统剪贴板和完整 Electron 详情面板未在这组检查中端到端验证。未单独压测超过 50 个链分组的浏览器渲染或使用真实屏幕阅读器进行人工验收。
