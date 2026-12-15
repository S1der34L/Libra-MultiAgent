# Libra · 天秤座

Libra 让 Codex 和 Antigravity 在同一项工作中分工。用户只和发起会话沟通，负责人核验同伴的意见、代码和测试结果。

**[0.4 开发版](docs/libra-design.md)目前做到第一步的同步入口。** 普通 MCP 已接通本机 `agy` 的启动和错误回传。本次实机验收受阻于 Antigravity 未登录，尚未验证由它完成真实修改、补测试和跑测试。当前入口需要同步等待。后台回传和反向工程委派仍在计划中。

| 普通 MCP 工具 | 用法 |
| --- | --- |
| `models` | 查看成员设置和本机 CLI 选项。可传 `member`，默认查看同伴 |
| `ask` | 提出具体问题，收到只读答复 |
| `review` | 初稿形成后、定稿前请同伴独立评审 |
| `delegate` | 仅获授权的 Codex 负责人可用。同步请求 Antigravity 在指定工程里操作，原会话负责验收 |

## 安装

需要 Node.js 22.18+、Git，以及已获授权、可从 PATH 调用的原生 CLI。在仓库根目录安装依赖。

```sh
git submodule update --init --recursive
npm ci
npm run doctor
```

`doctor` 只检查命令版本。账号方式可运行 `codex login status` 和 [`agy login --status`](https://antigravity.google/docs/install/?tab=cli) 查看登录情况。实际模型调用可能产生费用。Libra 不负责登录账号，也不为失败的请求切换执行端。

## 从当前 Codex 会话同步委派

把以下团队设置保存在宿主控制的文件中，用工程或独立工作副本的**绝对路径**替换示例路径。只有整个工程都允许交给 Antigravity 时才设置 `workspace`。

```json
{
  "lead": "codex",
  "dispatchers": ["codex"],
  "antigravity": { "workspace": "/absolute/path/album" },
  "timeoutMs": 600000,
  "maxDispatches": 8
}
```

在这个项目的 [Codex MCP 配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)中指定同一个项目路径和团队文件。未传 `--project` 时，以 MCP 启动目录为准。宿主工具超时要覆盖本次等待和差异核对时间。

```toml
[mcp_servers.libra]
command = "node"
args = ["/absolute/path/Libra-MultiAgent/packages/cli/index.ts", "mcp", "--from", "codex", "--team", "/absolute/path/team.json", "--project", "/absolute/path/album"]
tool_timeout_sec = 660
```

在原会话里交代子任务和验收要求即可。例如“让 Antigravity 修复重复计数问题，补回归测试并跑相关用例，保留我已有的改动”。`delegate` 接受 `message`，可补充 `constraints`、`deliverable`、`dependencies` 和 `acceptance`。会话和调用编号由宿主传入，模型不能指定目录、授权或会话。

当前 Codex 会话没有加载该 MCP 时，也可以由它在工程根目录直接调用同一同步入口。它读取当前 `CODEX_THREAD_ID`，没有原会话标识时拒绝派发。无需启动托管团队。

```sh
node /absolute/path/Libra-MultiAgent/packages/cli/index.ts delegate --from codex --team /absolute/path/team.json "修复重复计数问题，补回归测试并运行相关用例。"
```

### 权限与验收

- `workspace` 只决定获准工程。执行时沿用本机 [Antigravity 无界面模式](https://antigravity.google/docs/cli/headless/)的设置、工具与审批。Libra 不自动批准受限命令。工程目录和工作副本都不能提供系统级隔离。若只能授权个别文件，请勿启用整工程委派。旧版 `writePaths` 不能授予、限制或替代该权限。
- 在原目录直接工作，依赖和未提交输入均保留在现场。Libra 使用临时 Git 索引与对象目录比较派工前后的文件，覆盖已暂存、未暂存和未跟踪的输入。`development.files` 列出变化，`existingChanges` 提醒哪些文件原先已有改动，`diff` 指向本机补丁。Git 忽略的未跟踪文件、Libra 状态目录和子模块内部修改不在差异范围内。其他进程的同期修改也可能进入差异。请避免多人改同一文件。
- `development.commands` 只收录原生工具事件中的命令、输出、错误与退出码。没有退出码也没有明确错误时标为 `unverified`，原生审批拒绝列入 `denied`。未派发时检查为 `not-run`。仅有回复、没有工程差异，或工具审批受阻时明确报错。`answered` 只代表收到答复，测试通过和整体验收需要负责人核对。Libra 不替同伴执行命令、写回文件、撤销修改或提交代码。
- `--mode solo` 关闭协作，`review-only` 只允许评审，`advice-only` 允许只读答疑和评审。命令行只能收紧团队限制。普通 MCP 无权读取用户整段对话，负责人应遵守用户当次分工。原生委派也检查本次任务和约束里的显式限制。超时、取消或断连后状态未知，保留原派发编号，先检查工程和日志，勿自动重发。

### 模型和思考强度

用 `models` 工具或以下命令查看本机选项。Codex 通过 [App Server](https://learn.chatgpt.com/docs/app-server) 查询，Antigravity 读取 `agy models` 和 `agy --help`。账号不可用会返回执行端的原因。全局 `--effort` 选项不保证每个模型都支持。

```sh
npm run models -- --from codex --member antigravity
npm run models -- --from codex --member codex
```

在团队文件的 `codex`、`antigravity` 中分别设置 `model`、`effort`。普通 MCP 的 `ask`、`review`、`delegate` 允许按用户要求单次覆盖同名字段，命令行用 `--model` 和 `--effort`。省略时先取成员设置，再由 CLI 使用原生默认值。

只换模型时清除上次档位，只调强度时保留当前模型系列。若 `agy` 列出的模型标识已包含强度，选用同系列对应标识，避免重复传参。明确不可用的组合会返回可选项。选择不会修改后续默认值或分工。`selection.requested` 是本次请求合并成员设置后的选择，`launched` 是实际提交的选项，`confirmed` 只填执行端明确回报的值。`{}` 表示未指定，`null` 表示未启动或未确认。

## 只读接入与旧版托管模式

### 团队设置

把已确认的配置保存在宿主控制的文件里，通过 `--team <文件>` 显式传入。Libra 不从项目文件自动发现授权。按实际授权填写。

```json
{
  "lead": "codex",
  "decisions": { "算法": "codex", "产品范围": "user" },
  "dispatchers": ["codex"],
  "codex": { "shareSources": ["notes.md:2"] },
  "antigravity": {
    "shareSources": ["scanner.ts", "scan.log:7"],
    "writePaths": ["scanner.ts", "scanner.test.ts"]
  },
  "maxDispatches": 8,
  "maxBytes": 16384,
  "timeoutMs": 120000,
  "mode": "auto",
  "logBodies": false
}
```

- `--from` 指定用户所在端。默认由发起端负责。托管会话按 `lead` 选择负责人，从另一端发起也不会改写角色。普通 MCP 在固定辅端只提供 `ask`。可单独设置成员的 `model`，或用 `--model` 指定本次同伴模型。成员不可用时不换人。
- `dispatchers` 默认空。只有名单中的负责人可以派工。`decisions` 提示谁对哪些取舍拍板，不授予操作权限。旧版托管模式的 `writePaths` 是可在隔离交付目录创建的**精确相对文件名**，默认空，不允许目录通配、绝对路径和上级目录。未授权写入时仅交付文字建议。
- `shareSources` 限制可发给该成员的片段来源。省略时仍需逐段指定 `shareWith`，空数组拒绝所有片段。自然语言问题本身由发起方负责筛选。只读调用不传仓库、历史、凭据和草稿。`shareSources` 管理随问题附带的片段，不限制原生工程里的文件访问。
- `--mode solo` 关闭协作，`--mode review-only` 只允许评审，`--mode advice-only` 允许答疑、评审和文字建议，禁止交付文件。命令行只能收紧团队限制。托管入口还会识别本次目标或约束中的“这次由你独立完成”“只评审”“先不要写代码”等明确中文要求。自然语言匹配范围见[团队设置](packages/cli/team.ts)。精确限制请直接传 `--mode`。材料正文和模型参数不能变更权限。
- 默认每会话最多派发 32 次，等待上限 120 秒，材料 JSON 最多 16,384 个 UTF-8 字节。`--max-dispatches`、`--timeout-ms`、`--max-bytes` 可调整。托管任务的负责人也受该等待上限约束。超限明示，不静默截断。

### 在原有工具中使用只读协作

用绝对路径直接启动 Node，标准输出只发送 MCP 消息。两端使用同一份团队设置生成常驻指令。命令 `npm run instructions -- --from codex --team <文件>` 可预览。以下 `--offline` 只返回固定示例，供检查接线。使用真实只读工具时删除该参数并追加 `"--team", "/absolute/path/team.json"`。

[Codex 配置](https://developers.openai.com/codex/mcp/)使用 MCP 初始化指令。

```toml
[mcp_servers.libra]
command = "node"
args = ["/absolute/path/Libra-MultiAgent/packages/cli/index.ts", "mcp", "--from", "codex", "--offline"]
tool_timeout_sec = 150
```

[Antigravity 配置](https://antigravity.google/docs/mcp/?tab=cli)可放入工作区的 `.agents/mcp_config.json`。实测 agy 1.5.31 没有把初始化指令带入第一次模型请求，Libra 因此将同一份规则附在一个预加载工具的说明中。保留两个 `eager` 设置。

```json
{
  "mcpServers": {
    "libra": {
      "command": "node",
      "args": ["/absolute/path/Libra-MultiAgent/packages/cli/index.ts", "mcp", "--from", "antigravity", "--offline"],
      "tools": { "ask": { "eager": true }, "review": { "eager": true } },
      "timeoutSeconds": 150
    }
  }
}
```

`ask` 和 `review` 要求 `message`，在线时可传 `model` 和 `effort`。身份、权限、预算和来源由宿主绑定。答复端不注册任何协作工具。MCP 的 `_meta` 返回同伴、任务与派发标识、结果状态、耗时、执行端报告的模型和用量。如需只注册工具，可传 `--tools-only`，不加载团队指令。

### 保留的 0.3 托管入口

这个入口会另启负责人进程，受托者只能交付隔离文件或文字建议。它不支持 `workspace`。

```sh
npm run team -- --from codex --project album --session design-01 --team examples/evaluation-team.json "设计本地相册首版，先不要写代码。"
npm run team -- --from antigravity --project album --session build-01 --team examples/evaluation-team.json "按约定实现 scanner.ts 和清理页，重复文件只按内容判断。"
```

托管宿主使用[Codex App Server](https://developers.openai.com/codex/app-server)的同一线程或 [agy 流式会话](https://antigravity.google/docs/cli/headless/)的后续轮次。私有通道只向负责人开放获准的工具，受托端只有反向 `ask`。负责人接到回执后继续工作，宿主在当前轮结束时送入提问、受阻或完成消息，无需定时查询。标准错误显示进度、会话编号和接手位置。收到委派结果后，终端另列宿主的交付、验证和验收状态。`--json` 将最终结果、身份和本次收到的 `deliveries` 回执一并写入标准输出。`pending` 表示尚未验收，`unverified` 表示尚未核验。

`delegate` 必填 `message`，可以补充 `deliverable`、`dependencies`、`acceptance` 和 `paths`。工具只列出允许交付的文件。首次派工可省略 `reworkOf` 或留空。收到 Codex 的 `turn/start` 确认或 Antigravity 的 `init` 事件后，才向负责人返回接单回执。启动被拒不会计为接单。

受托端按同一份[结构化交付格式](packages/cli/artifacts.ts)报告产出、检查依据和未完成项。同伴只能提交当前 `paths` 与成员授权范围内的完整文本。宿主检查文件名并写入全新目录，不运行模型提供的命令，不在用户项目中直接写入。补充要求或返工时在 `reworkOf` 中填写原 `taskId`，产生新的 `dispatchId`，仅在原授权内引用前一版交付物。确定失败的任务可根据失败原因返工。状态未知时禁止重发。评审历史不进入执行上下文。

托管模式从干净目录工作。相册示例只交付设计、建议或隔离文件，主项目的集成、运行测试和应用补丁需要在原项目权限下另外完成。受托方自述通过测试不会自动算作验收通过。

### 精确选择材料

`ask`、`review`、`delegate` 和 `run` 均支持 `--stdin`。例如用 `node packages/cli/index.ts review --from codex --stdin` 读取以下 JSON。来源字段仅为标签，Libra 不会按其路径读文件。单次评审或答疑仅将指定材料送给另一位。托管任务按 `shareWith` 区分接收方。

```json
{
  "message": "相册扫描主要慢在什么地方？",
  "constraints": ["不改动照片"],
  "excerpts": [
    { "source": "scan.log:7", "version": "r1", "text": "read=42ms hash=5ms", "shareWith": "antigravity" }
  ]
}
```

## 查日志、验收与恢复

```sh
npm run log -- --project album --session build-01
npm run log -- --project album --dispatch <派发编号>
npm run team -- --from antigravity --project album --session build-01 --team examples/evaluation-team.json --resume
```

- 默认状态目录为仓库根的 `.libra/`，可用 `LIBRA_HOME` 指定独立目录。`requests.sqlite` 兼容 0.2 的哈希去重表。协作日志记录项目、会话、任务、派发、工具、双方、模型、状态、拒绝或失败原因、产物位置、采纳和验收结果。等待时间与执行耗时分列，未知用量为 `null`，并行执行时间不能直接当总交付时间。
- 默认不在日志中保存问题、答复或片段。明确开启 `--log-bodies` 或 `logBodies` 后才记录已许可的正文。原生同步委派的命令输出直接回到调用方，差异单独保存在 `tasks/<dispatchId>/changes.diff`。旧版托管恢复所需的任务说明、报告和隔离文件另存于 `tasks/<dispatchId>/`，仅在有同名授权原文时附上 `changes.diff`。这些交付物可能含正文，需按项目权限保管。执行端也可能自行保存会话或日志。
- 可通过宿主启动参数 `--source explicit|proactive|followup|test|unknown` 记录可确认的来源。缺失时标为未知。没有日志只代表未观察到调用。命令行可用 `--task` 另行绑定任务，`--request` 指定同一次请求。Codex 提供 `threadId/callId`，Antigravity 提供会话 ID 和进度令牌，普通客户端按连接和 RPC 编号区分。跨重连去重需要稳定的会话与请求标识，不能假定进度令牌会沿用。相同任务内的同版评审和同一授权下内容完全相同的首次派工，即使改用新请求编号，也不会重复发出。
- **超时、取消或断连不证明任务已停止。** 状态未知时不重发。以下 `run --resume` 仅限旧版托管模式。未投递的交付用原入口、项目、会话、任务和授权恢复。若原任务由“不要写代码”等要求限制交付，恢复时也传入 `--mode advice-only`。已确认投递的结果不会再发。发送过程中断且无法确认送达时保留 `delivering`，从日志中的 `artifact` 接手。恢复的是原逻辑任务及交付物，不重建私人聊天历史。

负责人可以用 `node packages/cli/index.ts report --from codex --project album --session design-01 --dispatch <派发编号>` 从标准输入回报已核实的决定。以下为评审示例。`impact` 只填写允许记录的简短结论。

```json
{"adoption":"partial","impact":"首版仅检查相同文件","suggestions":{"verified":2,"effective":1}}
```

委派验收可提交 `{"acceptance":"rework","verification":"defect-found"}`。`accepted`、`rework`、`rejected` 分别表示收下、返工和拒收。`verification` 区分 `unverified`、`not-run`、`passed`、`failed` 和 `defect-found`，发现缺陷不等于功能通过。

## 验证与限制

- 用 `npm run typecheck` 检查类型。`node --test tests/native.test.ts` 覆盖授权、模型选项、Git 差异和命令事件，无法证明真实账号可以执行开发任务。
- 0.3 的 `test:hosts` 用真实 CLI 和预设回复检查通信流程。它不能证明同伴能独立开发。旧版 [评测记录](docs/validation-0.3.md)仅供追溯，0.4 不使用替代模型或批量评测。
- 实测环境为 Windows、Node.js 24.15.0、Codex CLI 0.177.4 和 Antigravity CLI 1.5.31。只读答疑与托管模式的子进程应分别配置干净的用户目录与模型授权。Codex 线程仍含[额外指令](https://developers.openai.com/codex/guides/agents-md)时拒绝发出问题。Antigravity 检查已知的[全局规则](https://antigravity.google/docs/rules/)，并在空目录执行 `git init` 限制父目录规则发现。托管模式还要求没有额外的全局 MCP、钩子和插件。这些限制仅用于只读和托管入口。保留原宿主配置，可为它们单独指定 `CODEX_HOME` 和 `HOME`，Windows 同时设置 `USERPROFILE`。
- 执行端按[Codex 逐工具审批设置](https://developers.openai.com/codex/config-reference/)和 [Antigravity 权限规则](https://antigravity.google/docs/permissions/)只授权本次角色的 Libra 工具。实际可用性受 CLI 版本及组织策略影响。只读工具和隔离交付都不授予操作系统级沙箱保证。

## 代码与上游

[协议](packages/protocol/index.ts) · [只读核心](packages/core/ask.ts) · [同步委派](packages/cli/delegate.ts) · [工程差异](packages/cli/workspace.ts) · [团队设置](packages/cli/team.ts) · [MCP](packages/cli/mcp.ts) · [托管会话](packages/cli/run.ts) · [任务和恢复](packages/cli/tasks.ts) · [协作日志](packages/cli/receipts.ts) · [双向验证](tests/hosts.integration.ts)

[原插件](https://github.com/wbw16/codex-plugin-antigravity) 以 Git 子模块固定在 `4cbe306`。新工程直接导入已存在的模块，保留上游 [LICENSE](vendor/codex-plugin-antigravity/LICENSE) 与 [NOTICE](vendor/codex-plugin-antigravity/NOTICE)。当前不要求旁边另有一份插件工程。升级子模块时先跑适配器测试与上游兼容测试。

```sh
npm run test:upstream
TEST_CODEX_CLI=1 node --test vendor/codex-plugin-antigravity/tests/app-server.test.mjs
```

第二条使用本地 Codex CLI 和回环模拟服务。原插件中的 codex-rescue 仍是单向转发器，不能用来充当 Libra 的独立判断方。

## 设计与历史资料

- [当前设计 0.4](docs/libra-design.md) 说明如何从日常会话委派真实开发任务，以及实施顺序和停止条件。
- [旧版设计 0.1](docs/libra-design-0.1.md) 保留三轮评审协议和实验附录。[初版 PDF](docs/libra-design-0.1.pdf) 保留迁移前的路径，复现实验以旧版 Markdown 附录为准。
- [三份调研的决策摘要](docs/libra-research-review.md) 记录旧版设计的研究依据。
- [原文核查与书目对照](docs/libra-reference-audit.md) 包含 30 项重点核查与 153 项书目。
- 三份用户提供的调研原文仅在本机 `research/sources/` 保存，Git 默认忽略。
