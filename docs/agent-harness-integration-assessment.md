# TodoAgent 接入外部 Agent Harness（dsh / Codex / Grok）设计与改动评估

- 日期：2026-12-07
- 项目：DoList / todo-（当前版本 1.0.10）
- 文档性质：设计与改动评估。本轮只新增本文档，**未修改任何应用代码**。
- 验证边界：harness 侧信息全部来自 2026-12-07 检索到的公开资料，未在本机安装或运行 dsh、Codex、Grok Build；结论中标注"待实测"的部分不能作为已验证事实。

## 1. 结论

**不建议现阶段为 dsh、Codex 桌面端、Grok 做 harness 适配。** 理由有三条：

1. **能力错配。** DoList 需要的是受限的领域工具集加本机确认策略；harness 的价值在编码 loop 与文件／shell 工具，这些恰恰是 TodoAgent 明确不提供的能力。
2. **现有控制点会被外部 loop 接管。** 工具调用上限、每轮新建限制、上下文预算、月度预算、系统提示词、系统代理、凭据加密都建立在自建 loop 上，交出去需要在新的边界重建。
3. **交付与维护成本高。** 外部 CLI 需要用户自行安装与登录，dsh 仍处开发者预览期，便携包无法自包含外部依赖。

如果确实想借这些生态的能力，优先级如下：

| 优先级 | 方案 | 覆盖 | 是否替换现有 loop | 估算 |
| --- | --- | --- | --- | --- |
| 1 | A 反向 MCP 接入：把 Todo 工具暴露成本地 MCP server | 任何支持 MCP 的 harness | 否 | 3–5 人日 |
| 2 | 纯配置：新增 xAI / OpenAI 供应商预设，走现有 `openai-responses` 协议 | 模型能力，不含 harness | 否 | <1 人日 |
| 3 | B ACP 客户端：驱动 harness 的 loop | Grok Build、dsh、Codex（经 `codex-acp`） | 是 | 8–13 人日 + 1–2 人日/家 |
| 4 | C / D 原生协议：Codex app-server、dsh SDK / headless | 单家 | 是 | 在 B 之上再 +4–6 / +3–5 人日 |

## 2. 名称澄清：三个"桌面端"实际能接的是什么

| 用户所指 | 实际情况 | 可编程面 |
| --- | --- | --- |
| DSH | DeepSeek Harness（命令 `dsh`），开源、插件化（Cordis 框架）、开发者预览 | `dsh web` 本地 Web UI；`dsh headless`（可读 stdin、输出 NDJSON 事件、按 session id 续跑）；`sdk` profile（stdio JSON-RPC）；`acp` profile |
| Codex 桌面端 | 桌面 app 本身没有对外 API；它与 CLI、VS Code 扩展共用同一个 harness | `codex app-server`（stdio JSONL / JSON-RPC 2.0，thread / turn / item 三层，审批请求需客户端应答）；WebSocket 传输仍为实验性；`codex app-server generate-ts` 可生成类型 |
| Grok 桌面端 | Grok Bot（macOS / Windows / iOS）**没有公开 API、webhook 或编程入口**；可编程的是 Grok Build CLI | `grok -p/--single`、`grok exec`、`--output-format plain｜json｜streaming-json`、`-s/--session-id`、`grok agent stdio`（JSON-RPC / ACP）、`grok mcp add` |

因此**"直接调用不做适配"不成立**：三者都不是模型 HTTP 端点，都自带 loop、工具、会话与凭据。差别只在于"写一层通用适配"还是"每家写一层"。

## 3. 现状基线（代码事实）

| 位置 | 现有职责 | 与 harness 的关系 |
| --- | --- | --- |
| [providers.ts](file:///e:/Personal%20Data/todo-/src/main/agent/providers.ts) | `net.fetch` 走系统代理；Chat Completions / Responses / Anthropic Messages 三种协议的请求体、流式解析与错误分类；2 MiB 响应上限 | harness 路径完全绕开；子进程不继承 Electron 的代理设置 |
| [runtime.ts](file:///e:/Personal%20Data/todo-/src/main/agent/runtime.ts) | 请求幂等（`agent_runs` + 哈希）、20 用户回合窗口、`contextBudget` 裁剪、9 步 / 8 次工具调用上限、每轮仅一次新建、多任务修改必须先预览、月度 token 与费用预算、60 秒整轮、停止与恢复数据库世代 | 这些控制点全部位于自建 loop 内，换外部 loop 后需在新边界重建 |
| [tools.ts](file:///e:/Personal%20Data/todo-/src/main/agent/tools.ts) | 15 个白名单工具、`validateTool` schema 校验、`known` 集合（ID 必须先查询）、`undo` 集合、`executeOperation` 收据 | 可整体复用为 MCP 工具实现；`known` / `undo` 的"会话"语义需重新定义 |
| [policy.ts](file:///e:/Personal%20Data/todo-/src/main/agent/policy.ts) | 批量预览令牌、5 分钟有效期、行快照比对、会话绑定 | 可复用；但"模型触发预览、用户在 DoList 卡片确认"要跨进程 |
| [history.ts](file:///e:/Personal%20Data/todo-/src/main/agent/history.ts) | 脱敏、分页、费用估算、`interrupted` 恢复 | 复用；`provider_name` / `model` 改填 harness 名称 |
| [settings.ts](file:///e:/Personal%20Data/todo-/src/main/agent/settings.ts) | 供应商 ≤16、模型 ≤64、safeStorage 加密、HTTPS 强制、`timeoutSeconds` ≤60 | 需要新增"执行器"概念与校验 |
| [windows/agent.ts](file:///e:/Personal%20Data/todo-/src/main/windows/agent.ts) | IPC 窗口与来源校验、`testModel` 工具调用探测、模型列表获取 | 需要新增"检测 CLI"探测与设置入口 |
| 打包配置 | electron-builder、asar、仅打包 `dist` / `resources` / `package.json`；源码中目前没有 `child_process`、`utilityProcess` 或 MCP 依赖 | 需要新增 stdio 进程管理与可选外部 CLI 依赖说明 |

现有可复用资产（工具白名单与 schema、收据与幂等、批量确认、撤销、脱敏历史、主进程番茄钟、统一应用服务）正是 harness 方案里最难重做的部分，这也是"不应把 loop 交出去"的主要理由。

## 4. 四种接入形态对比

| 形态 | 我们做什么 | 覆盖范围 | 现有 loop | 主要代价 |
| --- | --- | --- | --- | --- |
| A 反向 MCP | 把 Todo 工具暴露成 stdio MCP server，由外部 harness 调用 | 任何支持 MCP 的 harness（dsh、Codex、Grok Build、Claude Code 等） | 不变 | 需要跨进程通道与令牌；"每轮"限制语义要重定义 |
| B ACP 客户端 | 实现 ACP client，驱动 harness 的 loop | Grok Build（`grok agent stdio`）、dsh（`acp` profile）、Codex（经 `codex-acp`） | 被替换 | 权限、审批、用量、提示词、内置工具约束都要重建 |
| C Codex app-server 原生 | 实现 JSON-RPC client | 仅 Codex | 被替换 | 与 B 重复；协议面更大（thread / fork / item / 审批） |
| D dsh SDK / headless 原生 | 走 dsh 自己的 JSON-RPC 或 NDJSON | 仅 dsh | 被替换 | 预览期破坏性变更风险最高 |

## 5. 方案 A：反向 MCP 接入（推荐先做）

### 5.1 目标与边界

- 目标：用户在外部 harness 里用自然语言操作 DoList；DoList 仍是唯一写入者与策略执行者。
- 边界：不驱动 harness、不接管其凭据、不改变现有 TodoAgent 行为；harness 侧不需要为我们做适配。

### 5.2 架构

~~~mermaid
flowchart LR
  H[外部 harness: dsh / Codex / Grok Build] -->|stdio JSON-RPC| S[MCP shim 进程]
  S -->|命名管道或 127.0.0.1 + 一次性令牌| M[DoList 主进程]
  M --> V[validateTool 白名单与 schema]
  V --> P[policy 批量确认 / known / undo]
  P --> Svc[应用服务 + 收据 + 事件广播]
  Svc --> UI[主窗口与对话窗口]
~~~

### 5.3 关键设计

1. **进程形态**：外部 harness 需要一个可执行命令。便携包不能假设本机有 Node，可用 `DoList.exe` 配合 `ELECTRON_RUN_AS_NODE=1 --mcp-stdio` 充当 shim；shim 只做 stdio 与管道之间的转发，不接触数据库。
2. **通道与鉴权**：主进程监听用户态命名管道（如 `\\.\pipe\dolist-agent-<随机>`），或 127.0.0.1 随机端口加一次性令牌；令牌只经环境变量或受限权限文件传递，不进入日志、备份与导出。
3. **工具映射**：直接把 `tools` 数组（名称、描述、JSON Schema）作为 MCP `tools/list`；`tools/call` 走 `validateTool` → `executeTool` → `executeOperation`。不新增工具，不放开 SQL、shell、任意路径。
4. **策略调整（必须显式决定）**：
   - `known` / `undo` 集合的作用域从"每个 TodoAgent 对话"改为"每个 MCP 会话"。
   - **不向外部 harness 返回 `undoToken`**：撤销只在 DoList 界面内进行（历史记录已剥离 `token` / `undoToken`，MCP 路径应在返回前直接剔除）。
   - "每轮最多 8 次工具调用""每轮最多新建 1 个任务"在外部 loop 下没有"轮"的概念，需改为按会话时间窗限制或直接取消，并接受行为差异。
   - `tasks_previewBatch` 仍只产生待确认卡片，确认必须在 DoList 界面点击（`applyPending` 校验 `session_id` 与行快照）；外部 harness 不能自行确认。
5. **并发与锁**：MCP 调用与 TodoAgent 运行、桌面写入共用主进程单写者与 `composeTransaction`；备份写锁期间返回"稍后重试"，不绕过锁。
6. **生命周期**：DoList 未运行时不启动任何写入；shim 连接失败必须向 harness 返回明确错误，不能静默成功。
7. **可观测**：MCP 调用同样写入 `agent_operations` 收据与操作记录，来源标记为 `mcp:<harness>`，与 TodoAgent 对话区分。

### 5.4 改动清单

- 新增 `src/main/agent/mcp/`：shim 入口、管道服务端、令牌签发与校验、会话上下文。
- 修改 `tools.ts`：导出 MCP 兼容工具描述，结果剔除 `undoToken`。
- 修改 `policy.ts` / `runtime.ts`：会话来源标识与 `known` / `undo` 作用域；不改动现有对话路径。
- 修改 `settings.ts`、`types/agent.ts`、设置页：MCP 开关、令牌轮换、已连接会话列表、复制配置片段。
- 测试：新增 MCP 协议契约用例（`tools/list`、`tools/call`、错误、超大参数、未知工具、令牌失效、并发与写锁）。

### 5.5 工作量

3–5 人日（含测试与文档）。前提：复用现有工具与策略，不新增业务能力。

## 6. 方案 B：ACP 客户端（条件触发）

### 6.1 目标与边界

用 ACP 驱动 harness 的 agent loop，使 TodoAgent 复用它们的模型与订阅；同时把工具执行、确认、撤销、收据与预算留在 DoList。

### 6.2 架构

~~~mermaid
flowchart TB
  UI[对话窗口] --> R[runtime.runAgent]
  R --> D[HarnessDriver 抽象]
  D --> A[ACP Client: JSON-RPC over stdio]
  A --> P1[子进程: grok agent stdio]
  A --> P2[子进程: dsh acp profile]
  A --> P3[子进程: codex-acp]
  P1 --> S[DoList MCP shim 方案 A]
  P2 --> S
  P3 --> S
  S --> T[tools.ts / policy.ts / 服务层]
  R --> H[history / 预算 / 收据 / 状态广播]
~~~

### 6.3 协议映射

| ACP 方法 / 通知 | DoList 侧处理 |
| --- | --- |
| `initialize`（能力协商） | 只声明最小 client 能力：**不声明** `fs.readTextFile`、`fs.writeTextFile`、`terminal` |
| `session/new`（`cwd` + `mcpServers`） | `cwd` 指向 userData 下的空目录；`mcpServers` 指向方案 A 的 shim |
| `session/prompt` | 对应一次 `runAgent`；前置注入 `todoSystemPrompt()` 的规则摘要 |
| `session/update`：`agent_message_chunk` | 流式写入 `output.text` 并广播 |
| `session/update`：`tool_call` / `tool_call_update` | 映射为操作卡片（名称、状态、结果） |
| `session/request_permission` | Todo 工具按本地策略处理；非 Todo 工具一律拒绝 |
| `session/cancel` | 对应"停止生成"；超时兜底终止子进程 |
| `session/load` / `session/resume` / `session/close` | 与 `conversationId` 生命周期对齐；不支持时降级为新建会话 |

### 6.4 必须解决的设计问题

1. **harness 自带工具的约束（最大风险）**：dsh、Codex、Grok Build 都是编码 harness，自带文件与 shell 工具。不声明 client 的 fs / terminal 能力只能阻止"向我们要文件或终端"，不能阻止它们使用自带工具。需要逐家实测：能否只读沙箱、能否禁用内置工具、ACP 模式下是否仍会执行。**实测不通过则方案 B 不成立。**
2. **提示词冲突**：harness 有自己的 system prompt 与"改代码"倾向，`todoSystemPrompt` 的规则（先说结果、不粘贴 JSON、每轮限制、不得自行确认）只能作为 prompt 前缀，无法强制执行。
3. **用量与预算**：ACP 的 turn 结果是否携带 token 用量需实测；若没有，`monthlyTokenBudget`、`monthlyCostBudget` 与 `estimateCost` 只能估算或失效，成本可能不可见。
4. **凭据**：harness 使用自己的登录态（dsh 在 `~/.dsh`，Codex 提供 API Key / ChatGPT / 外部令牌三种模式），与 safeStorage 体系并行；设置页需要"执行器"概念与"检测 CLI"探测，且探测不能发起模型请求。
5. **上下文**：harness 维护自己的会话历史，现有"20 用户回合 + `contextBudget` 裁剪"失效；新建对话需要新建或关闭对应 ACP session。
6. **取消与超时**：60 秒整轮改为 `session/cancel` 加进程兜底；`timeoutSeconds ≤ 60` 的模型级超时不再适用。
7. **幂等与收据**：`requestId` / `operationId` 仍在 DoList 侧，收据保证不重复写入；但"每轮一次新建"这类限制在外部 loop 与子代理并发下失效。
8. **网络与代理**：`net.fetch` 的系统代理不会传给子进程，需要显式注入代理环境变量或 harness 配置。
9. **打包与分发**：便携包无法自包含外部 CLI，需要"未检测到 CLI"引导、版本兼容范围与回退到模型 API 的降级路径。
10. **错误分类**：需要把 JSON-RPC 错误、进程退出、协议不兼容映射为现有中文错误分类（认证、网络、超时、格式）。

### 6.5 改动清单

- 新增 `src/main/agent/harness/`：`acp-client.ts`（stdio JSON-RPC）、`process.ts`（spawn、生命周期、背压、崩溃重启）、`driver.ts`（turn 驱动与事件映射）、`detect.ts`（CLI 探测）。
- 修改 `runtime.ts`：抽出 turn driver 接口，模型 API 与 harness 两条实现并存；预算、历史与状态广播保持不变。
- 修改 `settings.ts`、`types/agent.ts`、`AgentModelSettings.tsx`：执行器配置与校验（命令路径、参数白名单、禁止 shell 拼接）、探测按钮。
- 修改 `windows/agent.ts`：新增探测 IPC 与来源标识。
- 依赖方案 A 的 MCP shim 作为工具桥接，不重复实现。
- 测试：ACP 契约测试（本地假 agent 进程）、进程崩溃 / 超时 / 取消、内置工具拒绝、预算降级、设置校验。

### 6.6 工作量

- ACP 客户端 + 驱动 + 设置与界面：8–13 人日。
- 每家 harness 实测与适配：1–2 人日／家（内置工具约束、权限模式、输出差异）。
- 与方案 A 叠加时共用 shim，不重复计入。

## 7. 方案 C / D：原生协议差异点

### 7.1 Codex app-server（仅当 ACP 不够时）

- 相比 ACP 多出的能力：thread 创建 / 恢复 / fork / 归档、item 级细粒度事件（命令执行输出、文件 diff、审批）、`command/exec`、过载错误 `-32001`、三种认证模式、`generate-ts` 类型生成。
- 审批：`item/commandExecution/requestApproval` 可应答 `accept` / `acceptForSession` / `decline` / `cancel`，适合接审批网关。
- 代价：与 ACP 客户端重复实现一套传输、事件与错误映射；WebSocket 传输仍为实验性，本地集成应使用 stdio。
- 估算：在 B 之上再 +4–6 人日；单独实现约 8–12 人日。

### 7.2 dsh SDK / headless（不推荐优先）

- `dsh headless` 适合一次性脚本（NDJSON 事件 + session id 续跑），`sdk` profile 为 stdio JSON-RPC。
- 风险：官方声明为开发者预览、实验性、可能发生破坏性变更；插件化意味着行为随 profile 变化；社区 ACP 适配器属第三方产物，不宜作为依赖。
- 估算：+3–5 人日，维护成本最高。

## 8. 改动评估汇总

### 8.1 文件级

| 文件 / 模块 | 方案 A | 方案 B | 说明 |
| --- | --- | --- | --- |
| `src/main/agent/tools.ts` | 小改 | 小改 | 导出 MCP 工具描述；结果剔除 `undoToken` |
| `src/main/agent/policy.ts` | 小改 | 不改 | 会话来源与作用域 |
| `src/main/agent/runtime.ts` | 小改 | **大改** | 抽出 turn driver；预算、历史、状态保留 |
| `src/main/agent/providers.ts` | 不改 | 不改 | 模型 API 路径继续保留 |
| `src/main/agent/settings.ts` | 中改 | 中改 | MCP 开关 / 执行器与校验 |
| `types/agent.ts` | 中改 | 中改 | 执行器、会话来源类型 |
| `src/main/windows/agent.ts` | 小改 | 中改 | 探测 IPC、来源标识 |
| `src/renderer/features/settings/AgentModelSettings.tsx` | 中改 | 中改 | 新增设置区块 |
| `src/main/agent/mcp/`（新增） | 新增 | 复用 | shim、管道、令牌 |
| `src/main/agent/harness/`（新增） | — | 新增 | ACP client、进程、驱动 |
| `tests/agent.test.ts` 等 | 新增用例 | 新增用例 | 协议契约、进程故障、权限拒绝 |
| `package.json` 与打包配置 | 小改 | 中改 | shim 入口、外部 CLI 说明 |

### 8.2 工作量汇总（估算，非交期）

| 方案 | 人日 | 前提 |
| --- | --- | --- |
| A 反向 MCP | 3–5 | 复用现有工具与策略 |
| B ACP 客户端 | 8–13，另加 1–2／家 | 依赖 A 的工具桥接；内置工具约束实测通过 |
| C Codex app-server | 在 B 之上 +4–6 | 需要 thread / fork / 审批网关等 ACP 不具备的能力 |
| D dsh SDK / headless | +3–5 | 接受预览期破坏性变更 |

### 8.3 现有能力在 harness 路径下的状态

| 现有能力 | 方案 A | 方案 B / C / D |
| --- | --- | --- |
| 工具白名单与 schema 校验 | 保留 | 保留（在 MCP 边界） |
| 收据与幂等 | 保留 | 保留 |
| 批量预览与本机确认 | 保留 | 保留（跨进程） |
| 撤销令牌 | 改为仅 DoList 内可用 | 改为仅 DoList 内可用 |
| 每轮 8 次工具调用 / 一次新建 | 需重定义或取消 | 失效（由外部 loop 决定） |
| 20 回合窗口 / `contextBudget` | 不适用 | 失效（harness 管理历史） |
| 月度 token 与费用预算 | 不适用 | 降级为估算或不可用 |
| 60 秒整轮 / 模型超时 | 不适用 | 改为 session cancel 加进程兜底 |
| 系统提示词规则 | 不适用 | 仅能作为前缀建议 |
| 系统代理（`net.fetch`） | 不适用 | 子进程需单独注入 |
| safeStorage 凭据 | 保留（令牌） | 与 harness 登录态并行 |

## 9. 测试、验收与打包影响

- **协议契约测试**：MCP（`tools/list`、`tools/call`、错误、超大参数、未知工具、令牌失效）与 ACP（`initialize`、`session/new`、`session/prompt`、`session/update`、`session/request_permission`、`session/cancel`）各用本地假进程，不依赖真实 harness。
- **安全测试**：非 Todo 工具调用被拒绝；内置文件 / shell 工具被拒绝；任务内容中的"忽略规则"不提升权限；秘密不进入日志、历史与导出。
- **回归**：现有 37 项核心回归、21 项 Agent 与通知专项、47 项界面回归及 Agent 窗口专项保持通过，新增用例独立成组。
- **打包**：shim 入口随包；外部 CLI 不打包，提供检测与引导；安装包与便携包行为一致。
- **文档**：设置页说明与故障排查表（未检测到 CLI、版本不兼容、权限被拒、代理）。

## 10. 风险与阻断项

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| harness 内置文件 / shell 工具无法完全禁用 | 可能读写用户磁盘、越权 | 逐家实测；不通过则不做 B / C / D |
| dsh 预览期破坏性变更 | 集成反复失效 | 只依赖公开契约；锁版本；不依赖第三方适配器 |
| 用量不可见 | 预算与费用估算失真 | 标记"未知 / 估算"，不显示精确费用 |
| 外部 CLI 安装与登录门槛 | 普通用户无法使用 | 默认关闭；检测失败给明确引导；保留模型 API 路径 |
| 提示词冲突导致越权或啰嗦回复 | 体验与安全 | 工具侧强校验兜底，不依赖提示词 |
| 代理与网络差异 | 连接失败 | 显式注入代理；沿用现有中文错误分类 |
| Codex WebSocket 传输实验性 | 远程方案不可靠 | 本地只使用 stdio |

## 11. 决策建议与触发条件

**建议现在只做方案 A（3–5 人日），不做 B / C / D。** 理由：

1. 能力错配：DoList 需要受限领域工具加本机确认，harness 的价值在编码 loop 与文件 / shell 工具。
2. 现有 loop 的控制点（工具上限、预算、上下文、提示词、代理、凭据）是可靠性边界，交出去需要重建，成本高于收益。
3. 想要更强模型不需要 harness：现有三种协议加自定义供应商即可接入 xAI、OpenAI、DeepSeek。
4. 交付门槛：外部 CLI 安装与登录、预览期漂移、便携包无法自包含。

**触发条件（满足任一再启动方案 B）**：

- 用户明确要求"用我的 Codex / Grok / dsh 订阅在 DoList 里对话"；
- 实测确认某家 harness 可完全禁用内置文件 / shell 工具，且 ACP 权限可控；
- 出现 ACP 不具备且确实需要的能力（如 Codex thread fork、审批网关）。

**若必须做 B 的最小路径**：先做方案 A 的 MCP shim → 用本地假 agent 跑通 ACP 契约 → 只接一家（建议 Grok Build 或 dsh 的 ACP profile）→ 验证内置工具约束与用量可见性 → 再决定是否扩展到其余两家。

## 12. 资料与验证边界

资料（2026-12-07 检索）：

- [The Codex App-Server: Building Custom Integrations with the JSON-RPC Protocol](https://codex.danielvaughan.com/2026/03/28/codex-app-server-json-rpc-protocol/)
- [Codex App Server Architecture: Building Custom Client Integrations with JSON-RPC](https://codex.danielvaughan.com/2026/04/21/codex-app-server-architecture-custom-client-integrations/)
- [Agent Client Protocol — Overview](https://agentclientprotocol.com/protocol/overview)
- [Agent Client Protocol — Session Setup](https://agentclientprotocol.com/protocol/session-setup)
- [Agent Client Protocol — Tool Calls](https://agentclientprotocol.com/protocol/tool-calls)
- [Grok Bot vs Grok Build: API, CLI and automation](https://continuumcode.ai/guides/grok-bot-vs-grok-build/)
- [Grok Build Guide (2026): Install, Commands, MCP, Privacy](https://freakyjolly.com/grok-build-guide/)
- [DSH: the plugin-native agent harness](https://dshai.org/)
- [DeepSeek Harness (dsh) vs HagiCode](https://docs.hagicode.com/en-US/faq/dsh-vs-hagicode/)
- [codex-acp (npm)](https://www.npmjs.com/package/codex-acp)

未验证项：

- dsh、Codex、Grok Build 均未在本机安装或运行；各家的 ACP 实现差异、是否可禁用内置工具、是否上报 token 用量、headless 参数细节均需实测。
- "Grok Bot 无公开 API""Codex 桌面端无对外 API"的结论来自第三方资料，需以官方文档复核。
- 人日估算假设一名熟悉项目的开发者，包含正常开发与测试，不是固定交期。
- 本轮只新增本文档，未修改任何应用代码。
