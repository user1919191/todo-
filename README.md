# DoList

<p align="center">
  <img src="https://cdn.nodeimage.com/i/3oplxDW7w8zkK98Yq1GbFgXSOvjI9tX2.webp" alt="DoList Logo" width="160" />
</p>

<p align="center"><strong>本地优先的 Windows 桌面任务管理应用</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.0.4-111827?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/platform-Windows-2563eb?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Electron-React-TypeScript-f59e0b?style=flat-square" alt="Tech stack" />
  <img src="https://img.shields.io/badge/license-MIT-059669?style=flat-square" alt="License" />
</p>

<p align="center">
  <a href="https://github.com/user1919191/todo-/releases/tag/v7">下载本项目 Windows 发行包</a> ·
  <a href="https://github.com/sanqixy-sudo/DoList">查看原项目仓库</a>
</p>

## 项目说明

DoList 是一个基于 Electron、React 和 TypeScript 的本地优先任务管理应用，适合管理个人待办、学习计划、日常事务和多个并行项目。任务数据保存在本机，不需要账号或云端服务，提供列表、日历、看板、时间线和统计等视图。

本仓库是基于 [sanqixy-sudo/DoList](https://github.com/sanqixy-sudo/DoList) 的个人二次开发版本，不是原项目的官方发行版。原项目版权归原作者所有；本仓库的修改部分同样遵循 MIT License。原项目基础功能的问题请向原仓库反馈。

## 二次开发内容

相较于原项目，本版本重点改进了任务组织、工作流、提醒、数据导出和界面交互。

### 任务与项目

- 今天、任务总览、未来几天、项目和回收站等导航入口。
- 项目组、项目列表和项目管理面板，支持按项目组织任务。
- 任务支持优先级、标签、子任务、附件、重复规则、计划日期、截止日期和预计耗时。
- 任务使用全局唯一 UUID；详情和流程总览可查看、复制完整 ID。
- 前置任务使用完整 ID 精确查询和确认，支持跨项目关联，并校验不存在任务、自引用和依赖环路。
- 看板提供进行中、已完成、未完成和已取消四列；旧待验收任务显示在进行中，执行阶段与任务生命周期仍分开保存。
- 标签支持自定义名称与颜色、一个任务选择多个标签；可在创建时选择，也可在任务详情中增减，列表、看板和时间线同步显示。
- 删除操作提供撤销提示，批量操作、回收站、草稿保存和失败重试保持可用。

### 视图与回顾

- 列表、日历、多日、多周、看板、时间线和四象限视图。
- 今天页面内置日历条和时间线：日历默认显示三条任务并可展开，时间线显示预计耗时和完成时刻。
- 月历格子超过三条任务时折叠为“更多”，点击可查看当天完整任务。
- 时间线仅展示已完成任务，按 `completedAt` 从早到晚串联，使用 `yyyy/MM/dd HH:mm` 显示完整完成时间。
- 四象限只显示今天及未来的未完成任务，逾期任务仍保留在任务列表中供重新安排。
- 流程总览将前置任务链与子任务卡片分开显示，不同任务链纵向排列，并支持复制节点 ID。
- 昨日小结仅保留昨日完成、昨日未完成、昨日完成率和昨日专注时间；24 小时图展示按预计耗时回推的任务区间与番茄钟实际区间，下面列出完成和未完成任务及项目集、项目与日期。
- 今日看板显示今日完成、未完成、完成率及专注时间；完成率按完成数除以完成与未完成之和计算，取消任务不计入。事件统计继续提供趋势、分布和专注历史。

### 提醒与专注

- 番茄钟、专注时段记录、系统托盘驻留和全局快捷键。
- 到期提醒显示任务名称、预计耗时和本地当前时间，固定在工作区右下角，10 秒未操作自动关闭。
- 提醒窗口失败时使用系统通知兜底；关闭主窗口到托盘后仍可提醒，完全退出应用后不再投递。
- 支持默认提示音、自定义本地 `.mp3`、`.wav`、`.ogg` 提示音和静音模式，可试听或恢复默认。
- 自定义音频由主进程托管，大小限制为 `1 MiB`，设置保存在本机 `userData/reminder-sounds/`，不会写入备份或 Todo 导出文件。

### 数据与导出

- `sql.js` 本地数据库、事务日志和延后快照，支持完整备份、恢复、进度显示和取消。
- `任务总览`与`未来几天`的导出为全部未归档任务，不受“只看无项目”筛选影响；`今天`导出当前今天范围。
- 支持 UTF-8、两空格缩进的 `.dolist.json` Todo 格式化导出，导出时自动补齐前置任务关联并保留附件元数据。
- 导出成功后显示文件路径并可直接打开所在文件夹；导出在 worker 中执行，避免阻塞主界面。
- 本地数据不应提交到 Git；跨设备迁移请使用应用内完整备份和恢复。

### 界面改造

- 统一浅色、深色和跟随系统主题，使用系统字体和一致的间距、焦点态、按钮与卡片样式。
- 侧栏默认展开项目组和“视图与回顾”，底部固定回收站、专注时刻和设置入口；用户的折叠选择会保留。
- 设置页改为分类导航，单独提供外观、提醒与声音、备份恢复、数据导出、维护和关于面板。
- 主内容区自适应宽度；流程总览、统计和回顾页面在宽屏下居中布局，滚动区域提供更清晰的滚动条。

## 功能预览

项目内的界面验收截图保存在 `.audit/` 目录，包含今天、日历、看板、时间线、四象限、统计、设置和提醒窗口等场景。该目录是本地验证产物，不作为应用运行所需资源。

## 快速开始

### 直接使用发行包

从  [win版本](https://github.com/user1919191/todo-/releases/tag/v7) 下载 Windows NSIS 安装包或 ZIP 免安装包。安装程序默认保留用户数据；ZIP 解压后运行 `DoList.exe` 即可。

当前本地免安装包：`release/DoList-V8-win-x64.zip`（V8 / 1.0.4）。完整解压后运行 `DoList.exe`，无需安装 Node.js 或 Electron。

使用与升级步骤见 [V8 免安装版说明](docs/portable-v8.md)，本次变更见 [V8 更新记录](docs/redesign-v8.md)，实际 ZIP 校验结果见 [打包验证报告](docs/release-v8-verification.json)。此前的 V7 下载链接保留为历史发行版；本地构建不会自动上传 GitHub。

### 从源码运行

环境要求：Node.js `22.12+` 和 npm。当前项目使用 Node.js `24.19.0` 完成验证。

```bash
npm install
npm run dev
```

常用命令：

```bash
npm run lint       # TypeScript 类型检查
npm run build      # 构建应用
npm run package    # 生成目录形式的桌面应用
npm run make       # 生成 Windows NSIS 安装包和 ZIP
npm run make:zip   # 仅生成 Windows x64 免安装 ZIP，不自动发布
npm run test:full  # 完整功能回归，包含隔离安装/升级/卸载与便携包校验
```

本轮全量测试与优化前后资源测量见 [功能与性能报告](docs/qa-performance-2026-12-03.md)，每轮原始数据见 [测量数据](docs/performance-results-2026-12-03.json)。

## 项目结构

```text
src/
  main/        Electron 主进程、IPC、数据库、备份、提醒、托盘和调度器
  preload/     主窗口与提醒窗口的安全桥接层
  renderer/    React 页面、视图、状态管理和 UI 组件
resources/     图标和静态资源
types/         主进程与渲染进程共享类型
tests/         核心、UI、系统和崩溃回归脚本
```

## 数据存储与隐私

- 数据默认存放在 Electron 的用户数据目录，仅在本机处理。
- 应用运行期间不要直接复制 `.db` 文件；请使用设置中的完整备份，以包含尚未合并到数据库快照的事务日志。
- 编辑内容先保存在本机草稿，保存成功后才写入任务数据。
- 设置提供备份进度、取消操作和未引用附件扫描/清理。
- 自定义提醒音是本机偏好，不随备份和 Todo JSON 导出迁移到其他设备。

## 常用快捷键

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl/Cmd + Shift + D` | 显示或隐藏主窗口 |
| `Ctrl/Cmd + Alt + N` | 全局快速添加任务 |
| `N` | 新建任务 |
| `Ctrl/Cmd + F` | 打开搜索 |
| `P` | 打开或关闭番茄钟 |
| `Shift + /` 或 `?` | 打开快捷键帮助 |
| `Esc` | 关闭当前面板 |

## 技术栈

- Electron 44
- React 18、TypeScript、Vite / electron-vite
- Tailwind CSS、Radix UI、Lucide React
- Zustand、TanStack Virtual、dnd-kit
- `sql.js`、`date-fns`、Electron Builder

## 开源协议

本项目遵循 MIT License，详见 [LICENSE](LICENSE)。本项目为原 DoList 的非官方二次开发版本。

## TodoAgent 预览

已接入本地悬浮 Agent、可配置模型和飞书群签名提醒；默认关闭。使用方法、实现范围和待验收项见 [TodoAgent 实现说明](docs/todo-agent-implementation.md)。
