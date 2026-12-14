# DoList 周报 / 月报：HTML 网页与 PDF 交付版式设计

日期：2026-12-10
状态：已实现 v1，实施映射与验证记录见 `docs/llm-report-implementation.md`
范围：报告在 **HTML 网页** 与 **PDF** 两种交付形态下的信息架构、版式规范、组件规格、打印分页规则与模板骨架。
上游文档：`docs/llm-report-content-design.md`（数据项、事实包、LLM 调用与校验、存储、选项框）。本文只解决"长什么样、怎么排、怎么打印"，不重复数据口径。

---

## 1. 目标与边界

1. **一套模板，两种交付**：同一份自包含 HTML 既作为网页交付物，也作为 PDF 的打印源（`webContents.printToPDF`），避免两套排版。
2. **与 Markdown 导出同源**：共用同一事实包、同一结论式标题、同一叙述结构，差异只在渲染层；三种格式的数字必须完全一致。
3. **不引入新依赖**：图表沿用 `src/renderer/features/statistics` 的手写 SVG 风格（内联、无图表库）；PDF 用 Electron 自带 `printToPDF`，不引入 PDF 库。
4. **打印优先**：版式以 A4 纵向打印为第一约束，网页版在其上做响应式增强；所有语义色必须同时有文字或图标，黑白打印可读。
5. **自包含**：单个 HTML 文件，内联 CSS 与 SVG，无外链资源、无脚本依赖、无字体文件。

---

## 2. 生成链路

```
事实包 + 已校验叙述
        │
        ▼
渲染器（主进程或渲染层纯函数）→ 自包含 HTML 字符串
        │
        ├─ HTML 交付：dialog.showSaveDialog → 临时文件 → syncFile → rename（原子写入）
        │
        └─ PDF 交付：隐藏 BrowserWindow 加载同一 HTML（临时 file:// 文件）
                     → did-finish-load → webContents.printToPDF({ A4, printBackground, preferCSSPageSize })
                     → 同样的原子写入 → shell.showItemInFolder
```

- 原子写入与"打开所在文件夹"沿用现有导出模式（`src/main/data-export/coordinator.ts#L23-L35`）。
- PDF 生成期间禁用重复点击；失败时保留应用内预览并提示可手动打印，不产生半成品文件。
- 加载源用临时 `file://` 文件而非 `data:` URL，避免大文档 URL 长度限制。

---

## 3. 生成时的选项框（与主设计 4.5 对齐）

| 选项 | 控件 | 取值 | 默认 | 对渲染的影响 |
| --- | --- | --- | --- | --- |
| 交付格式 | 单选 | Markdown / HTML 网页 / PDF | Markdown | 决定导出形态；预览始终在应用内 |
| 包含板块 | 多选 + 全选 | 概览、节奏、层级与流程、流量健康度、专注、分布、Agent 协作、叙述、明细、限制说明 | 全选 | 未选板块整章省略，目录同步移除 |
| 明细表 | 多选 | 逾期、已完成但逾期、停滞、无截止日期、最长任务、完成清单 | 全部 | 未选表格不渲染 |
| 备注 | 单选 | 不含 / 含（截断） | 不含 | 含备注时明细表增加备注列（截断标注） |
| 明细上限 | 数字 | 10–200 | 50 | 超出显示"其余 N 条见事件统计页" |
| 图表呈现 | 单选 | 图形 + 数据表 / 仅数据表 | 图形 + 数据表 | 仅数据表时隐藏 SVG，保留结论式标题与表格 |
| 记住选择 | 复选 | 是 / 否 | 是 | 仅本地保存 |

规则：选项只影响渲染与事实包范围，不影响任何数字；空周期或全部板块不选时使用本地空态模板，不调用模型。

---

## 4. 页面结构

章节顺序固定，未选板块整章省略；每章 = 章节号 + 结论式标题 + 图/表 + 一句解读。

```
封面区（标题 · 周期 · 范围 · 时区 · 生成时间 · 数据版本 · 可信度徽标 · 快照披露）
结论摘要（headline + 最多 3 条要点）
01 本期概览        KPI 网格（含环比）
02 节奏            趋势 + 移动平均 · 峰值 · 连续完成天数
03 层级与流程      项目组/项目进度表 · 阶段分布 · 流程健康
04 流量健康度      净流量 · 积压变化 · 逾期与延期
05 专注            每日专注 · 按项目 · 最长任务
06 分布            项目 / 标签 / 优先级 / 状态
07 Agent 协作      操作数 · 失败率 · token 与花费 · 预算占用
08 叙述            主要成果 · 项目进展 · 风险 · 下期建议
09 明细表          按选项框勾选的表格
10 数据范围与限制  覆盖起点 · 专注覆盖 · 冻结日 · 截断 · 估算标记
页脚（生成时间 · 数据版本 · 页码）
```

- 封面区不单独成页（节省纸张），但目录在网页版为左侧固定锚点、在 PDF 中转为页码。
- 叙述章节（08）不与图表章节混排，保持"先证据、后结论"的阅读顺序。

---

## 5. 版式规范

### 5.1 纸张与栅格

| 项 | PDF（A4 纵向） | 网页 |
| --- | --- | --- |
| 页面 | 210mm × 297mm | 视口自适应 |
| 页边距 | 上 16mm / 右 14mm / 下 18mm / 左 14mm | 24px（移动 16px） |
| 内容宽 | 182mm | 最大 960px |
| 栅格 | 12 列，列间距 4mm | 12 列，列间距 16px |
| 断点 | 无（固定） | ≥1200px 双栏（主 8 + 侧 4）；<768px 单栏 |

### 5.2 字号阶梯（打印友好）

| 层级 | 字号 | 行高 |
| --- | --- | --- |
| 报告标题 | 20pt | 1.3 |
| 章节标题 | 14pt | 1.35 |
| 小节标题 | 11.5pt | 1.4 |
| 正文 / 叙述 | 10.5pt | 1.5 |
| 表格 | 9pt | 1.35 |
| 脚注 / 限制说明 | 8pt | 1.4 |
| KPI 数字 | 22pt | 1.1 |

网页版按 1pt ≈ 1.333px 等比放大，最小正文不小于 14px。

### 5.3 颜色令牌

| 语义 | 色值 | 用途 |
| --- | --- | --- |
| 主色 | `#0F766E` | 章节号、强调、选中（与项目默认项目集色一致） |
| 完成 | `#16A34A` | 完成线、完成条 |
| 新增 | `#2563EB` | 新增线、新增条 |
| 逾期 / 风险 | `#DC2626` | 逾期柱、风险标记 |
| 阻塞 / 警示 | `#D97706` | 阻塞、估算、截断徽标 |
| 中性 | `#111827` / `#6B7280` / `#E5E7EB` / `#F9FAFB` | 正文 / 次要 / 分隔线 / 卡片底 |

约束：

- 语义色必须配文字或图标（▲▼、⚠、✓），黑白打印仍可区分。
- PDF 强制浅色主题；深色主题仅网页版可选，且需另立一套令牌。
- 图表网格线用 `#E5E7EB`，避免与数据线抢视觉。

### 5.4 间距与分隔

- 章节间距 24pt，卡片内边距 12pt，图表与图注间距 6pt，表格行高 6mm。
- 章节之间用 1pt 细线 + 章节号（`01`–`10`），不用大色块。
- 同一章节内最多 2 个并排图表，避免视觉拥挤。

---

## 6. 组件规格

| 组件 | 尺寸（PDF） | 规则 |
| --- | --- | --- |
| 封面区 | 通栏 | 标题、周期（含式结束日）、范围、时区、生成时间、数据版本前 12 位、可信度徽标、快照披露一句话 |
| 结论摘要条 | 通栏，浅底 | headline 一行 + 最多 3 条要点；不引入新数字 |
| KPI 卡 | 宽约 43mm，每行 4 个，最多 2 行 | 标签 9pt、数字 22pt、环比箭头 + 数值；`null` 显示"—"并标原因 |
| 折线 / 面积图 | 182mm × 58mm | 原始值 + 移动平均叠加；`null` 断线；未来桶斜纹并标"未到" |
| 柱形图 | 182mm × 46mm | 峰值柱加标注；未记录桶用虚线框 |
| 水平条形 | 行高 6mm | 标签列 40%、条 45%、数值 15%；最多 8 行，其余折叠为"其他 N 项" |
| 热力图 | 单元格 5mm × 5mm | 必须带图例；色阶 5 级 |
| 环形图 | 直径 42mm | 类别 ≤5；中心显示总数；旁列图例与数值 |
| 表格 | 通栏 | 最多 8 列；表头重复；数字右对齐；单元格最多 3 行，超出省略号（PDF 允许换行） |
| 提示条 | 通栏，左侧 3pt 色条 | 用于限制、快照、估算、截断、不可得 |
| 徽标 | 行内 | 已冻结 / 估算 / 截断 / 不可得 / 未记录 |
| 叙述块 | 通栏 | 10.5pt；成果 / 风险 / 建议用编号列表；引用任务用「」内联，不暴露内部 ID |
| 页眉 / 页脚 | 通栏 | 页眉 = 报告标题 + 周期；页脚 = 生成时间 · 数据版本 · 页码 |

---

## 7. 图表实现约束

- 全部**内联 SVG**，固定 `viewBox`，不依赖外部脚本；PDF 中禁用动画、hover 与 tooltip。
- 口径函数复用 `statisticsDerive.ts`（`buildTrendView`、`buildHeatmap`、`lineSegments`、`heatLevel`），不写第二套绘图逻辑。
- `null` 桶必须断线或标"未记录"，不得画成 0。
- 每张图配**一句结论式标题**（数字由应用模板填充）与**一张数据表**；"仅数据表"模式下只保留标题与表格。
- 图表 `<svg role="img" aria-label="...">` + `<figcaption>`，与现有 `TrendChart` 的可访问性写法一致。

---

## 8. 打印与分页规则

```css
@page { size: A4 portrait; margin: 16mm 14mm 18mm 14mm; }
```

| 规则 | 实现 |
| --- | --- |
| 打印背景色 | `printToPDF({ printBackground: true })`，否则热力图与条形图失色 |
| 章节标题不与正文分离 | `h2 { break-after: avoid; }` |
| 图表与图注不分离 | `figure { break-inside: avoid; }` |
| 表格跨页重复表头 | `thead { display: table-header-group; }` |
| 表格行不跨页 | `tr { break-inside: avoid; }` |
| 避免孤行寡行 | `p, li { orphans: 2; widows: 2; }` |
| 大表单独成节 | 明细表允许跨页，章节前强制分页 |
| 页码与页眉页脚 | 优先 `printToPDF` 的 `displayHeaderFooter` + 模板；备选 CSS `@page` 计数器 |

---

## 9. 网页版交互（最小集）

- 左侧固定目录，锚点跳转；PDF 中转为页码。
- "图形 + 数据表 / 仅数据表"切换（与选项框一致）。
- 打印按钮（调用同一 `printToPDF` 或 `window.print()`）。
- 折叠块（明细表默认折叠前 10 行）——**无脚本时必须完整可读**，交互为渐进增强。

---

## 10. 自包含与安全

- 单文件 HTML：内联 `<style>` 与 SVG；无外链 CSS / JS / 字体 / 图片。
- 建议内嵌 CSP：`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`。
- 字体回退：`"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Source Han Sans SC", sans-serif`；不内嵌字体文件（体积考虑）。
- 所有文本经 `redactHistory` 处理；不含凭据、附件内容、数据库路径、对话正文。
- 任务以标题呈现，内部 ID 仅在"追溯"折叠块中显示。
- 文件名：`DoList-周报-2026-12-08_2026-12-14.html` / `.pdf`（月报同理，日期为含式结束日）。

---

## 11. 模板骨架（结构示意，非可运行代码）

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
<title>周报：2026-12-08—2026-12-14</title>
<style>
  @page { size: A4 portrait; margin: 16mm 14mm 18mm 14mm; }
  :root { --ink:#111827; --mute:#6B7280; --line:#E5E7EB; --card:#F9FAFB;
          --primary:#0F766E; --done:#16A34A; --new:#2563EB; --risk:#DC2626; --warn:#D97706; }
  body { font: 10.5pt/1.5 "Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif; color: var(--ink); margin: 0; }
  .wrap { max-width: 182mm; margin: 0 auto; }
  h1 { font-size: 20pt; } h2 { font-size: 14pt; break-after: avoid; } h3 { font-size: 11.5pt; }
  section { margin-top: 24pt; border-top: 1pt solid var(--line); padding-top: 12pt; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4mm; }
  .kpi { background: var(--card); padding: 12pt; } .kpi b { font-size: 22pt; display: block; }
  figure { break-inside: avoid; margin: 0 0 12pt; } figcaption { font-size: 8pt; color: var(--mute); }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  th, td { border-bottom: .5pt solid var(--line); padding: 3pt 4pt; text-align: left; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .note { border-left: 3pt solid var(--warn); background: var(--card); padding: 6pt 8pt; font-size: 8pt; }
  .badge { font-size: 8pt; border: .5pt solid var(--line); padding: 0 4pt; }
  p, li { orphans: 2; widows: 2; }
  @media screen { .wrap { max-width: 960px; padding: 24px; } .kpis { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); } }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>周报：2026-12-08—2026-12-14</h1>
    <p>范围：全部项目 · 时区：Asia/Shanghai · 生成时间：2026-12-14 21:30</p>
    <p>数据版本：a1b2c3d4e5f6 · 口径版本：1 <span class="badge">已冻结 3 天</span> <span class="badge">专注自 11-20 起</span></p>
    <p class="note">最近 7 天实时计算，更早日期使用冻结快照（保存于 12-01 至 12-03）；修改旧任务后请在事件统计页重算本周期快照。</p>
  </header>

  <section id="summary"><h2>结论摘要</h2><p>{headline}</p><ol><li>{要点 1}</li><li>{要点 2}</li><li>{要点 3}</li></ol></section>

  <section id="overview"><h2>01 本期概览</h2><div class="kpis"><!-- KPI 卡 --></div></section>
  <section id="rhythm"><h2>02 节奏</h2><figure><figcaption>{结论式标题}</figcaption><svg role="img" aria-label="..."></svg></figure><table>...</table></section>
  <section id="hierarchy"><h2>03 层级与流程</h2><!-- 项目组表 · 阶段分布 · 流程健康 --></section>
  <section id="flow"><h2>04 流量健康度</h2></section>
  <section id="focus"><h2>05 专注</h2></section>
  <section id="distribution"><h2>06 分布</h2></section>
  <section id="agent"><h2>07 Agent 协作与模型花费</h2></section>
  <section id="narrative"><h2>08 叙述</h2></section>
  <section id="details"><h2>09 明细</h2></section>
  <section id="limits"><h2>10 数据范围与限制</h2></section>

  <footer><p>生成时间 2026-12-14 21:30 · 数据版本 a1b2c3d4e5f6 · 第 <span class="page"></span> 页</p></footer>
</div>
</body>
</html>
```

---

## 12. 三种交付格式对照

| 维度 | Markdown | HTML 网页 | PDF |
| --- | --- | --- | --- |
| 图表 | 仅数据表 | 内联 SVG + 数据表 | 内联 SVG + 数据表 |
| 目录 | 无 | 锚点跳转 | 页码 |
| 交互 | 无 | 最小（目录、图形/表格切换、打印） | 无 |
| 版式 | 依赖渲染方 | 响应式 | 固定 A4 |
| 体积 | 小 | 中 | 中 |
| 适用 | 粘贴到 IM / 文档 | 分享链接、在线阅读 | 归档、打印、正式汇报 |

---

## 13. 验收标准

| 场景 | 预期结果 |
| --- | --- |
| 未选板块 | 三种格式中整章省略，目录同步移除，事实包也不含其明细 |
| 同一事实包导出三种格式 | 数字完全一致，仅呈现不同 |
| PDF 打印 | 无内容截断；跨页表头重复；页码正确；背景色保留 |
| 黑白打印 | 语义可区分（颜色之外有文字或图标） |
| HTML 离线打开 | 单文件、无任何外链请求、无脚本也能完整阅读 |
| 图表含 `null` 桶 | 断线或标"未记录"，不显示为 0 |
| 明细超上限 | 显示"其余 N 条见事件统计页"，不静默截断 |
| 导出失败 | 保留应用内预览，不留下半成品文件 |
| 文本安全 | 不含凭据、附件内容、对话正文、数据库路径 |

---

## 14. 待确认决策

1. PDF 页眉页脚用 `printToPDF` 的 `displayHeaderFooter` 还是 CSS `@page` 计数器。
2. 是否额外提供"仅数据表、纯黑白"的打印版本。
3. 网页版是否提供深色主题（需另立一套颜色令牌）。
4. 封面区与目录是否在月报中独立成页。
5. PDF 是否需要更大字号版本（投影或远距离阅读）。
6. 是否需要把图表同时导出为独立 SVG/PNG 附件。
