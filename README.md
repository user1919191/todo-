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
  <a href="#快速开始">新版免安装包与使用方法</a> ·
  <a href="https://github.com/user1919191/todo-/releases/tag/v7">历史 Windows 发行包（V7）</a> ·
  <a href="https://github.com/sanqixy-sudo/DoList">查看原项目仓库</a>
</p>

## 项目说明

DoList 是一个基于 Electron、React 和 TypeScript 的本地优先任务管理应用，适合管理个人待办、学习计划、日常事务和多个并行项目。基础任务管理无需账号或云端服务，数据保存在本机，提供列表、日历、看板、时间线和统计等视图。可选的 TodoAgent 支持通过对话管理任务，飞书群提醒支持到点推送；两者默认关闭，使用外部服务时需要自行配置凭据和网络。

本仓库是基于 [sanqixy-sudo/DoList](https://github.com/sanqixy-sudo/DoList) 的个人二次开发版本，不是原项目的官方发行版。原项目版权归原作者所有；本仓库的修改部分同样遵循 MIT License。原项目基础功能的问题请向原仓库反馈。

## 主要功能

相较于原项目，本版本重点改进了任务组织、工作流、提醒、数据导出和界面交互，并加入可配置模型的 TodoAgent。以下说明对应当前源码；历史发行包可能不包含全部功能。

当前版本为 **1.0.4 · 国产模型网络修复版**。模型测试、对话和模型列表统一使用 Electron 网络接口，沿用系统代理；修正模型测试固定 30 秒截止的问题，并区分认证失败、权限不足、余额不足、限流、DNS、证书、连接和响应格式错误。

### 任务与项目

- 今天、任务总览、项目和回收站等导航入口；原“未来几天”入口已移除，相关任务仍可在任务总览中管理。
- 项目组、项目列表和项目管理面板，支持按项目组织任务。
- 任务支持优先级、标签、子任务、附件、计划日期、截止日期和预计耗时；支持保存重复规则，尚未实现自动重复任务引擎。
- 任务使用全局唯一 UUID；详情和流程总览可查看、复制完整 ID。
- 前置任务使用完整 ID 精确查询和确认，支持跨项目关联，并校验不存在任务、自引用和依赖环路。
- 看板提供进行中、已完成、未完成和已取消四列；旧待验收任务显示在进行中，执行阶段与任务生命周期仍分开保存。
- 标签支持自定义名称与颜色、一个任务选择多个标签；可在创建时选择，也可在任务详情中增减，列表、看板和时间线同步显示。
- 删除操作提供撤销提示，批量操作、回收站、草稿保存和失败重试保持可用。

### 视图与回顾

- 列表、日历、多日、多周、看板、时间线和四象限视图。
- 今天页面提供列表和今天时间线，仅展示当天范围，不提供日历、周/月或看板切换；项目页面保留日历和看板。
- 月历格子超过三条任务时折叠为“更多”，点击可查看当天完整任务。
- 时间线仅展示已完成任务，按 `completedAt` 从早到晚串联，使用 `yyyy/MM/dd HH:mm` 显示完整完成时间。
- 四象限只显示今天及未来的未完成任务，逾期任务仍保留在任务列表中供重新安排。
- 流程总览仅显示存在前置/后续依赖或子任务的任务，将前置任务链与子任务卡片分开显示；不同任务链纵向排列，支持复制节点 ID。
- 昨日小结仅保留昨日完成、昨日未完成、昨日完成率和昨日专注时间；24 小时图展示按预计耗时回推的任务区间与番茄钟实际区间，下面列出完成和未完成任务及项目集、项目与日期。
- 今日看板显示今日完成、未完成、完成率及专注时间，附今日 24 小时图和已完成/未完成任务列表。完成率按完成数除以完成与未完成之和计算，取消任务不计入；事件统计提供趋势、分布和专注历史。
- 今日专注时间默认合计“总预估时间 + 总番茄钟时间”，可切换单项。预估时间统计今日计划/到期的未完成任务及今日完成任务；番茄钟统计当天实际专注区间，包含自由专注，暂停不计时，跨午夜按当天边界裁剪。
- 为任务启动番茄钟会清空原预计分钟，完成时按累计实际专注时长向上取整回填分钟并结束关联计时；回填值不再次计入总预估时间。

### 提醒与专注

- 番茄钟、专注时段记录、系统托盘驻留和全局快捷键。
- 到期提醒显示任务名称、预计耗时和本地当前时间，固定在工作区右下角，10 秒未操作自动关闭。
- 提醒窗口失败时使用系统通知兜底；关闭主窗口到托盘后仍可提醒，完全退出应用后不再投递。
- 支持默认提示音、自定义本地 `.mp3`、`.wav`、`.ogg` 提示音和静音模式，可试听或恢复默认。
- 自定义音频由主进程托管，大小限制为 `1 MiB`，设置保存在本机 `userData/reminder-sounds/`，不会写入备份或 Todo 导出文件。

### 数据与导出

- `sql.js` 本地数据库、事务日志和延后快照，支持完整备份、恢复、进度显示和取消。
- `任务总览`导出全部未归档任务，不受“只看无项目”筛选影响；`今天`导出当前今天范围。
- 支持 UTF-8、两空格缩进的 `.dolist.json` Todo 格式化导出，自动补齐前置任务关联；启用附件时包含附件内容（Base64）、元数据和 SHA-256。单附件上限 16 MiB，附件合计上限 32 MiB，导出文件上限 64 MiB，任务最多 10000 项；超过范围可使用完整备份。
- 导出成功后显示文件路径并可直接打开所在文件夹；导出在 worker 中执行，避免阻塞主界面。
- 本地数据不应提交到 Git；跨设备迁移请使用应用内完整备份和恢复。

### 界面改造

- 统一浅色、深色和跟随系统主题，使用系统字体和一致的间距、焦点态、按钮与卡片样式。
- 侧栏默认展开项目组和“视图与回顾”，底部固定回收站、专注时刻和设置入口；用户的折叠选择会保留。
- 设置页使用分类导航，提供外观、提醒与声音、TodoAgent 与模型、对话记录、飞书群提醒、备份与恢复、数据导出、维护和关于面板。
- 主内容区自适应宽度；流程总览、统计和回顾页面在宽屏下居中布局，滚动区域提供更清晰的滚动条。

### TodoAgent 与飞书群提醒（预览）

- 独立悬浮入口和对话窗口，支持查询、新建、修改、完成和撤销任务，管理子任务与提醒，查询或新增修改项目、项目集、标签，以及控制番茄钟。
- 批量变更先展示范围和字段，需在本机确认；附件、回收站、导出、备份恢复等操作转交桌面流程。
- 支持多个供应商和模型档案，兼容 Chat Completions、Responses、Anthropic Messages，提供流式开关、上下文预算、超时、token/费用预算和单价配置。
- 内置 DeepSeek、千问、腾讯混元、智谱 GLM、Kimi、小米 MiMo 六组官方 API 预设，也可自定义接口地址和模型；无内置公共 API Key。
- 提供新增任务、今日任务查询、今日看板和 25 分钟专注等快捷提示词，点击后填入输入框，补充后发送。
- 支持 Markdown 输入预览和消息渲染；顶部“＋”新建对话。本机保存对话、token、费用估算和操作记录，可分页查看或删除；历史记录不会自动带入新对话。
- 飞书群提醒通过带签名的群机器人 Webhook 单向发送任务和番茄钟到点摘要，不支持群回复执行任务。到点投递需要应用运行且联网，休眠或关机期间无法实时推送。

首次使用：打开「设置 → TodoAgent 与模型」，启用入口，选择预设或配置兼容接口，填写自己的 API Key 并保存，再点击「测试当前已保存模型」。飞书在「设置 → 飞书群提醒」中单独配置，保存后可手动发送测试消息。

详细使用与边界见 [TodoAgent 实现说明](docs/todo-agent-implementation.md)，今日看板及模型预设变更见 [更新说明](docs/today-agent-update.md)。真实模型/套餐兼容性、飞书群权限、多屏与长期运行等仍需实际环境验收。

六家国产模型的网络接口、系统代理适配及协议回归结果见 [国产模型网络检查](docs/domestic-model-network-check.md)。

## 功能预览

项目内的界面验收截图保存在 `.audit/` 目录，包含今天、日历、看板、时间线、四象限、统计、设置和提醒窗口等场景。该目录是本地验证产物，不作为应用运行所需资源。

## 快速开始

### 直接使用发行包

历史 Windows 发行包可从 [GitHub Releases（V7）](https://github.com/user1919191/todo-/releases/tag/v7) 下载。该链接对应历史版本，当前源码的新功能以本地构建为准。

当前工作区最新免安装包为 **国产模型网络修复版**（应用版本 1.0.4），适用于 Windows 10 / 11 x64，包含上述任务管理、今日看板、TodoAgent、Markdown 对话记录及六组国产模型预设。

- 本地包生成路径：`release/domestic-model-fix/DoList-Domestic-Model-Fix-win-x64.zip`
- 已有包的校验文件：[SHA-256](release/domestic-model-fix/DoList-Domestic-Model-Fix-win-x64.zip.sha256)
- 验证记录：[包验证报告](docs/domestic-model-package-verification.json)、[国产模型网络检查](docs/domestic-model-network-check.md)

`release/` 是本地构建目录，不纳入 Git，尚无对应的 GitHub 新版下载地址。此次文档更新时，本地 ZIP 已不存在，仍保留解压目录和此前校验文件；需要 ZIP 时可按下方「从源码运行」中的命令重新打包。重新生成的文件请重新计算 SHA-256，已有校验文件只对应此前验证的包。本地打包不会自动上传 GitHub。

### 首次启动与升级

1. 已使用旧版时，先在「设置 → 备份与恢复」导出完整备份。
2. 右键系统托盘中的 DoList 图标，选择「退出」。只关闭主窗口会收起到托盘，旧版仍在运行。
3. 将新版 ZIP **完整解压到新文件夹**，例如 `D:\Apps\DoList`。不要直接在压缩软件内运行，也不要只复制 EXE；保留同目录的 `resources`、`locales`、DLL 等文件。
4. 双击 `DoList.exe`，无需安装 Node.js、npm 或 Electron。同一 Windows 用户通常会继续读取原有数据。
5. 跨电脑迁移时，在新版「设置 → 备份与恢复」恢复完整备份，并重新配置模型 Key、飞书凭据和自定义提醒音。

免安装指程序无需安装，用户数据仍存放在 Windows 用户目录，通常为 `%APPDATA%\dolist`，不在解压目录中。详细说明见 [免安装版使用指南](docs/todo-agent-portable-guide.md)。

### 日常任务管理

1. 按 `N` 或点击「添加任务」，填写标题、计划日期、截止日期和预计耗时；需要到点通知时设置提醒。
2. 在「任务总览」管理全部未归档任务，在「今天」处理当日安排；通过项目集、项目、标签和子任务整理任务。任务详情中可设置前置任务，流程总览用于查看依赖关系。
3. 在项目页切换列表、日历或看板；在「今天」切换列表与当天完成时间线。在「视图与回顾」查看今日看板、昨日小结、事件统计和四象限等页面。
4. 按 `P` 打开番茄钟，可选择任务或自由专注。今日看板可分别查看预估时间和实际番茄钟时间；关联任务开始计时后，预计耗时会按实际专注规则回填。
5. 在任务页按页面范围导出，或在「设置 → 数据导出」导出全部未归档任务并选择是否包含附件；迁移或灾难恢复请使用「备份与恢复」中的完整备份。

### 配置 TodoAgent

1. 打开「设置 → TodoAgent 与模型」，勾选启用悬浮入口。
2. 选择国产模型预设，填写对应供应商的 API Key。只填密钥本身，不包含 `Bearer`、引号或换行。使用普通 API Key；订阅套餐专用 Key 可能要求其他地址。
3. 确认「当前 Agent 模型」选中了需要使用的供应商和模型，点击「保存设置」，再点击「测试当前已保存模型」。测试读取已保存配置，不会读取真实任务，但会向该模型发送小型工具测试请求，可能产生供应商费用。
4. 点击悬浮按钮或设置中的「打开对话」。可使用快捷提示词，也可输入“查询今天未完成的任务”“查询今天专注看板”“新建明天下午三点提交报告的任务”或“开始 25 分钟专注”。根据提示补充日期、任务对象等信息；批量修改需审阅后在本机确认。
5. 输入时可预览 Markdown，顶部“＋”新建对话；在「设置 → 对话记录」查看历史消息、操作结果、token 和费用估算。

| 预设 | Base URL | 认证方式 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | Bearer |
| 千问（百炼中国内地） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | Bearer |
| 腾讯混元 | `https://api.hunyuan.cloud.tencent.com/v1` | Bearer |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | Bearer |
| Kimi | `https://api.moonshot.cn/v1` | Bearer |
| 小米 MiMo | `https://api.xiaomimimo.com/v1` | `api-key` 请求头 |

六组预设均使用 OpenAI Chat Completions 兼容协议。接口地址和模型名可修改；Base URL 填根地址，不要追加 `/chat/completions`。模型访问权限、地域、套餐和余额由供应商控制。

### 飞书群提醒（可选）

打开「设置 → 飞书群提醒」，填写群机器人 Webhook URL 和签名密钥，保存后手动点击「发送测试消息」验证。启用后可向群发送任务与番茄钟到点摘要；群内回复不会执行任务操作。应用需要保持运行并联网。

### 模型连接常见问题

| 提示 | 处理方法 |
| --- | --- |
| HTTP 401 认证失败 | 检查 Key 是否属于当前供应商、完整有效；确认当前模型档案并重新保存后测试。 |
| HTTP 403 访问被拒绝 | 检查账号和模型权限，以及地区或 IP 限制。 |
| HTTP 402 / 429 | 检查余额、付费权限、配额和调用频率，限流时稍后重试。 |
| DNS、证书或连接失败 | 检查 Base URL、系统时间、网络及系统代理；使用代理时确认代理服务已运行。 |
| 请求超时 | 在模型设置中适当增加超时时间并保存；模型测试使用所配置时限，对话整轮仍受 60 秒总限制。 |
| 响应格式无效或工具测试未通过 | 核对接口协议和模型的工具调用能力，必要时关闭流式响应后重新保存测试。 |

本版六家预设的模型列表与对话接口共 12 次未认证探测均收到 HTTP 401，说明检查时接口可达；未使用真实 Key 验证生成。类型检查、构建、25 项 Agent 测试、窗口回归及免安装包完整性/启动/持久化检查通过。模拟协议测试与接口连通性不能替代真实账号下的模型权限和生成验证，详情见 [检查记录](docs/domestic-model-network-check.md)。

### 从源码运行

环境要求：Node.js `22.12+` 和 npm。已有验证报告使用 Node.js `24.19.0`。

```bash
npm ci
npm run dev
```

常用命令：

```bash
npm run lint       # TypeScript 类型检查
npm run build      # 构建应用
npm run package    # 生成目录形式的桌面应用
npm run make       # 生成 Windows NSIS 安装包和 ZIP
npm run make:zip   # 仅生成 Windows x64 免安装 ZIP，不自动发布
npm test          # 核心逻辑回归
npm run test:agent # Agent、模型协议与通知专项回归
npm run test:ui    # 构建并运行 Electron UI 回归
npm run test:agent-ui # 构建并运行 Agent 窗口专项回归
npm run test:reminders # 构建并运行提醒专项回归
npm run test:full  # 完整功能回归，包含隔离安装/升级/卸载与便携包校验
```

Windows PowerShell 若阻止 `npm.ps1`，可使用 `npm.cmd` 执行上述命令。`make` / `make:zip` 的产物名称由 `package.json` 的 `build.artifactName` 决定，目前仍使用 `DoList-V8-win-*`。生成与本次修复版同名的 ZIP 可运行：

```bash
npm run build
npx electron-builder --win zip --x64 --publish never --config.directories.output=release/domestic-model-fix --config.artifactName=DoList-Domestic-Model-Fix-win-x64.zip
```

已有全量测试与优化前后资源测量见 [功能与性能报告](docs/qa-performance-2026-12-03.md)，每轮原始数据见 [测量数据](docs/performance-results-2026-12-03.json)。

## 项目结构

```text
src/
  main/        Electron 主进程、IPC、数据库、任务服务、Agent、通知、备份与调度器
  preload/     主窗口、提醒窗口和 Agent 窗口的安全桥接层
  renderer/    React 页面、任务视图、Agent 对话、状态管理和 UI 组件
resources/     图标和静态资源
types/         主进程与渲染进程共享类型
scripts/       回归测试、打包检查和性能测量入口
tests/         核心、Agent、UI、系统和崩溃回归用例
docs/          使用说明、设计文档及历史验证报告
```

## 数据存储与隐私

- 数据默认存放在 Electron 的用户数据目录，Windows 通常为 `%APPDATA%\dolist`；免安装版也使用该目录，数据不随程序文件夹一起移动。基础任务管理在本机处理。
- 使用 TodoAgent 时，消息与必要的任务摘要会发送到所配置的模型端点；飞书只接收到点摘要，不接收备注、附件和聊天。
- API Key、自定义请求头、飞书 Webhook 和签名密钥由 Electron `safeStorage` 加密保存，不进入业务备份或 Todo 导出；换电脑后需重新配置。
- 对话正文和操作记录保存在本机数据库，随完整备份保存；费用是按配置单价计算的估算，以供应商账单为准。删除历史记录不会撤销任务操作。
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
