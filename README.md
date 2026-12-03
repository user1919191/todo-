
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
  <a href="https://github.com/user1919191/todo-/releases/tag/v8">Windows 压缩发行包（V8）</a> ·
  <a href="https://github.com/sanqixy-sudo/DoList">查看原项目仓库</a>
</p>

DoList 适合管理个人待办、学习计划和多个并行项目。你可以先记下一件事，再安排日期、拆分子任务、设置提醒，通过日历、看板和每日回顾了解进度。

基础任务管理无需注册账号，可以离线使用，数据保存在本机。需要对话助手时，可自行配置模型服务并启用 TodoAgent；需要群提醒时，可单独配置飞书机器人。

## 功能介绍

### 记录任务，整理项目

- **任务详情**：设置计划日期、截止日期、优先级、预计耗时、备注、附件和提醒。
- **项目组织**：用项目集归类多个项目，用自定义颜色的标签标记任务；一个任务可以选择多个标签。
- **子任务与依赖**：将任务拆成可执行的小步骤，也可通过任务 ID 关联跨项目的前置任务，在流程总览中查看任务链。
- **日常操作**：搜索任务、批量处理、完成或取消任务；删除后可从回收站恢复，部分操作提供撤销。
- **编辑草稿**：编辑内容先保存在本机草稿中，保存失败时可重试。

### 按适合自己的方式查看
<img width="1200" height="800" alt="image" src="https://github.com/user-attachments/assets/6463d4dd-a97e-4622-8e95-cedcc04075b1" />
| 入口或视图 | 可以做什么 |
| --- | --- |
| 今天 | 查看当天安排，在列表与当天完成时间线之间切换。 |
| 任务总览 | 查看全部未归档任务，也可筛选无项目任务。 |
| 项目 | 集中管理一个项目的任务，使用列表、日历、看板和时间线。 |
| 日历 | 按日、多日、周、多周或月查看安排；点击日期查看当天任务。 |
| 项目看板 | 在未完成、进行中、已完成和已取消之间整理任务。 |
| 时间线 | 按完成时刻回顾已完成任务。 |
| 四象限 | 按重要性与紧急程度查看今天及未来的未完成任务。 |
| 流程总览 | 查看有依赖关系或子任务的任务，复制节点 ID。 |

### 专注、提醒与每日回顾

- **番茄钟**：选择任务开始专注，或进行自由专注；支持暂停、继续和停止，记录实际专注时段。
- **到点提醒**：在桌面右下角显示任务提醒，支持默认提示音、自定义音频和静音；自定义音频支持 `.mp3`、`.wav`、`.ogg`，最大 1 MiB。
- **今日看板**：查看今日完成数、未完成数、完成率、专注时间、24 小时活动图和任务明细。

<img width="1200" height="800" alt="image" src="https://github.com/user-attachments/assets/b552d34e-5705-4366-859c-74f6039f32fb" />

- **昨日小结**：回顾昨日完成与未完成任务、完成率及专注记录。

<img width="1395" height="976" alt="image" src="https://github.com/user-attachments/assets/ece27535-b313-4c00-a726-516a692204df" />

- **事件统计**：查看任务趋势、分布和专注历史。

<img width="1395" height="976" alt="image" src="https://github.com/user-attachments/assets/640615df-ad5f-49c2-a827-e872ee5e730a" />


今日看板可分别显示预估时间和实际番茄钟时间，也可查看两者合计。为任务启动番茄钟后，原预计分钟会清空；任务完成时按累计实际专注时长向上取整回填分钟，回填值不再重复计入预估时间。

关闭主窗口后，应用会留在系统托盘，提醒和计时仍可继续。右键托盘选择「退出」可完全关闭应用；退出、关机或休眠期间无法实时提醒。

### 用 TodoAgent 对话管理任务

TodoAgent 提供可拖动的悬浮入口和独立对话窗口，可以通过自然语言查询、新建、修改、完成和撤销任务，管理子任务与提醒，查询或新增修改项目、项目集、标签，以及控制番茄钟。

- 内置 DeepSeek、千问、腾讯混元、智谱 GLM、Kimi、小米 MiMo 六组供应商预设，也支持自定义模型服务。
- 支持多个供应商和模型档案、流式回复、超时设置、上下文预算及 token/费用预算。
- 提供任务查询、新建任务、今日看板和 25 分钟专注等快捷提示词，点击后填入输入框，补充后发送。
- 支持 Markdown 输入预览和消息展示；对话、操作结果、token 和费用估算可在本机查看。
- 批量修改先显示范围与字段，再由你在本机确认；附件、回收站、导出和备份恢复等操作通过桌面页面完成。

<img width="1395" height="976" alt="image" src="https://github.com/user-attachments/assets/e45e5696-942b-4e4d-9a8a-31c82c43f87a" />

<img width="435" height="695" alt="image" src="https://github.com/user-attachments/assets/285c061e-8ac1-463f-bd4b-f5a8efff9b6e" />

Agent 默认关闭，没有内置公共 API Key。使用前需要配置自己的模型服务；接口与模型的工具调用能力、账号权限和费用由供应商决定。

### 备份、导出与个性设置

- **完整备份与恢复**：用于保留数据副本或跨电脑迁移，支持进度显示和取消。
- **Todo JSON 导出**：导出任务、项目、标签、子任务和关联数据，自动补齐前置任务，可选择包含附件文件。
- **附件维护**：扫描和清理未引用附件。
- **界面设置**：浅色、深色、跟随系统主题，侧栏折叠状态保留。
- **飞书群提醒**：可选的带签名机器人推送，将任务和番茄钟到点摘要发送到群。

## 快速开始

### 获取并运行

适用系统：**Windows 10 / 11，64 位**。免安装版无需安装 Node.js、npm 或 Electron。

本地构建包：[DoList-Domestic-Model-Fix-win-x64.zip](release/domestic-model-fix/DoList-Domestic-Model-Fix-win-x64.zip)。该文件位于本地 `release/` 目录，不随 Git 仓库分发。GitHub 上可获取 [V7 历史发行包](https://github.com/user1919191/todo-/releases/tag/v7)，其功能以该发行版说明为准；需要本文所述功能时，请使用当前构建包或从源码运行。

1. 将 ZIP 完整解压到固定文件夹，例如 `D:\Apps\DoList`。
2. 双击 `DoList.exe`。保留同目录中的 `resources`、`locales`、DLL 等文件，不要在压缩软件中直接运行 EXE。
3. 按 `N` 创建第一件任务，填写标题和计划日期；需要时再补充项目、预计耗时与提醒。
4. 在「今天」处理当日安排，按 `P` 开始专注，在「今日看板」查看当天进度。

### 常见使用场景

**安排一周学习计划**：创建一个学习项目，将各章节拆为任务，设置计划日期，在项目日历中查看分布；为每个任务添加子任务作为检查清单。

**推进有先后顺序的工作**：在任务详情中复制前置任务的完整 ID，关联到后续任务，再通过流程总览查看任务链。

**回顾一天的投入**：完成任务后打开今日看板，查看完成率、预估时间、实际专注时间和 24 小时活动图。图中的任务预估区间与番茄钟实际区间分别展示。

### 升级与迁移

升级前，在「设置 → 备份与恢复」导出完整备份，再从托盘完全退出应用，将新包解压到新文件夹运行。同一 Windows 用户通常会继续读取原有数据。

跨电脑使用时，通过完整备份恢复数据，并重新配置模型 API Key、飞书凭据和自定义提醒音。免安装版的数据也保存在 Windows 用户目录，通常为 `%APPDATA%\dolist`，移动程序文件夹不会一并迁移数据。

## 使用 TodoAgent

### 首次配置

1. 打开「设置 → TodoAgent 与模型」，启用悬浮入口。
2. 选择供应商预设，填写对应的 API Key。只填密钥本身，不包含 `Bearer`、引号或换行；订阅套餐专用 Key 可能需要使用不同的接口地址。
3. 确认「当前 Agent 模型」，点击「保存设置」，再点击「测试当前已保存模型」。测试不读取任务，会发送小型模型请求，可能产生供应商费用。
4. 点击悬浮按钮或「打开对话」，输入你的请求。

可以试着发送：

```text
查询今天未完成的任务
查询今天专注看板
新建一个明天提交报告的任务，预计 30 分钟
开始 25 分钟专注
```

任务有重名或信息不全时，根据提示补充对象、日期等信息。批量操作需要审阅后确认。顶部「＋」可新建对话；在「设置 → 对话记录」中查看或删除历史记录，新对话不会自动带入历史上下文。

### 模型服务设置

| 供应商预设 | Base URL | 认证方式 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com` | Bearer |
| 千问（百炼中国内地） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | Bearer |
| 腾讯混元 | `https://api.hunyuan.cloud.tencent.com/v1` | Bearer |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | Bearer |
| Kimi | `https://api.moonshot.cn/v1` | Bearer |
| 小米 MiMo | `https://api.xiaomimimo.com/v1` | `api-key` 请求头 |

预设使用 OpenAI Chat Completions 兼容协议，地址和模型名均可编辑。自定义服务还支持 Responses 和 Anthropic Messages 协议。Base URL 填接口根地址，不追加 `/chat/completions` 等请求路径；模型请求沿用系统代理设置。

### 连接问题

| 提示 | 检查方法 |
| --- | --- |
| HTTP 401 | 确认 Key 属于当前供应商且有效，检查当前模型档案，保存后重新测试。 |
| HTTP 403 | 检查账号、模型权限及地区或 IP 限制。 |
| HTTP 402 / 429 | 检查余额、付费权限、配额和调用频率，限流时稍后重试。 |
| DNS、证书或连接失败 | 检查 Base URL、系统时间、网络和系统代理，确认代理服务已运行。 |
| 请求超时 | 在模型设置中增加超时时间并保存；对话整轮有 60 秒总限制。 |
| 响应格式无效或工具测试未通过 | 核对协议及模型的工具调用能力，必要时关闭流式响应后重新测试。 |

## 设置飞书群提醒

打开「设置 → 飞书群提醒」，填写群机器人 Webhook URL 和签名密钥，保存后点击「发送测试消息」。启用后，应用会向配置的群发送任务与番茄钟到点摘要。

这是单向提醒，群内回复不会执行任务操作。发送提醒时，DoList 需要保持运行并联网。

## 数据与隐私

任务数据默认保存在本机，基础任务管理可以离线使用。启用云模型后，消息和必要的任务摘要会发送到你配置的模型端点；飞书只接收到点摘要，不接收备注、附件和聊天。

模型 Key、自定义认证请求头和飞书凭据使用系统加密存储，不包含在业务备份与 Todo 导出中。对话正文及操作记录保存在本机数据库，随完整备份保存；删除对话不会撤销任务操作。费用显示为按所配置单价计算的估算，以供应商账单为准。

请通过「设置 → 备份与恢复」保存完整数据，不要在应用运行时直接复制数据库文件。Todo JSON 适合阅读和归档；任务总览导出全部未归档任务，今天页导出当天范围，设置中的数据导出可选择是否包含附件。JSON 导出最多支持 10000 项任务、单附件 16 MiB、附件合计 32 MiB、文件合计 64 MiB。

## 常用快捷键

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl + Shift + D` | 显示或隐藏主窗口 |
| `Ctrl + Alt + N` | 全局快速添加任务 |
| `N` | 新建任务 |
| `Ctrl + F` | 搜索任务 |
| `P` | 打开或关闭番茄钟 |
| `Shift + /` 或 `?` | 查看快捷键帮助 |
| `Esc` | 关闭当前面板 |

TodoAgent 的全局快捷键可在「设置 → TodoAgent 与模型」中配置。

## 从源码运行

需要 Node.js `22.12+` 和 npm。

```bash
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run lint` | TypeScript 类型检查 |
| `npm run build` | 构建应用 |
| `npm run package` | 生成目录形式的应用 |
| `npm run make` | 生成 Windows NSIS 安装包和 ZIP |
| `npm run make:zip` | 生成 Windows x64 免安装 ZIP |
| `npm test` | 核心逻辑回归 |
| `npm run test:agent` | Agent、模型协议与通知专项回归 |
| `npm run test:ui` | Electron 界面回归 |
| `npm run test:agent-ui` | Agent 窗口回归 |
| `npm run test:reminders` | 提醒专项回归 |
| `npm run test:full` | 完整功能回归及安装、便携包检查 |

Windows PowerShell 若阻止 `npm.ps1`，可使用 `npm.cmd`。构建产物位于 `release/`，名称由 `package.json` 的 `build.artifactName` 决定；本地构建不会自动上传 GitHub。

项目使用 Electron、React、TypeScript、electron-vite、Tailwind CSS、Radix UI、Zustand 和 sql.js。主进程位于 `src/main/`，安全桥接层位于 `src/preload/`，界面位于 `src/renderer/`，共享类型位于 `types/`，测试与脚本位于 `tests/` 和 `scripts/`。

## 更多说明

- [免安装版使用指南](docs/todo-agent-portable-guide.md)
- [TodoAgent 配置与能力范围](docs/todo-agent-implementation.md)
- [国产模型网络与协议验证](docs/domestic-model-network-check.md)
- [免安装包验证记录](docs/domestic-model-package-verification.json)

TodoAgent 当前为预览功能。网络连通性和模拟协议测试已覆盖六家预设，真实模型权限、生成及工具能力需使用自己的凭据测试。详细验证范围见上述文档。

## 项目来源与许可证

本仓库基于 [sanqixy-sudo/DoList](https://github.com/sanqixy-sudo/DoList) 开发，为非官方衍生版本。感谢原作者提供的基础项目。

项目遵循 [MIT License](LICENSE)，原项目及本仓库修改部分的版权声明见许可证。
