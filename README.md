# Libra · 天秤座

Libra 让 Codex 和 Antigravity 在同一项工作中分工。用户只在发起会话沟通，负责人组织工作、核查同伴的意见和交付物，最后向原会话交付。

[0.3 设计](docs/libra-design.md)把评审和派工分开。影响产品范围、架构或研究结论的初稿在定稿前主动评审一次。安排执行时，只有边界清楚、可单独验收、符合授权且值得拆分的工作才委派。改字、拼写等小任务直接完成。

| 入口 | 可以做什么 | 权限边界 |
| --- | --- | --- |
| `ask` | 询问一个具体问题，收到原答复后继续工作 | 只读，一问一答 |
| `review` | 发送目标、约束、初稿、依据和取舍，征求独立判断 | 全新只读上下文，不转派 |
| `delegate` | 接单即返回，负责人继续当前工作，同伴可反向提问并交付 | 仅限明确授权的托管会话，交付隔离文件或建议，原项目保持不变 |

普通 stdio MCP 开放已授权的只读工具。`npm run team` 启动的托管会话另有私有回传通道，支持异步委派。它会启动新的本地 CLI 会话，不接管已打开的聊天窗口。**目前只使用获准共享的公开材料。** 宿主的权限限制、临时目录和回环验证不能证明系统级隔离。

## 安装与离线试用

需要 Node.js 22.18+ 和 Git。从仓库根目录运行。

```sh
git submodule update --init --recursive
npm ci
npm run typecheck
npm test
npm run ask -- --from codex --offline "等待超时就能重发吗？"
npm run review -- --from antigravity --offline --json "首版相册按拍摄时间和画面相似度去重，不能自动删除。有什么遗漏？"
npm run instructions -- --from codex
npm run demo
```

`--offline` 只给出固定示例，来源记作 `test`。`demo` 保留了[旧版双人初判](docs/libra-design-0.1.md)。`npm run doctor` 检查本机 `codex` 和 `agy` 的版本，不检查登录状态或额度。去掉 `--offline` 会调用已配置的执行端，可能产生费用。运行托管团队和真实 CLI 集成测试需要两个命令都在 PATH 中。

## 设置团队

把已确认的配置保存在宿主控制的文件里，通过 `--team <文件>` 显式传入。Libra 不从项目文件自动发现授权。可从[公开评测配置](examples/evaluation-team.json)开始，或按项目需要填写。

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
- `dispatchers` 默认空。只有名单中的负责人能在托管会话派工。`decisions` 提示谁对哪些取舍拍板，不授予操作权限。成员的 `writePaths` 是可在隔离交付目录创建的**精确相对文件名**，默认空，不允许目录通配、绝对路径和上级目录。未授权写入时仅交付文字建议。
- `shareSources` 限制可发给该成员的片段来源。省略时仍需逐段指定 `shareWith`，空数组拒绝所有片段。自然语言问题本身由发起方负责筛选。默认不传仓库、历史、凭据和草稿。
- `--mode solo` 关闭协作，`--mode review-only` 只允许评审，`--mode advice-only` 允许答疑、评审和文字建议，禁止交付文件。命令行只能收紧团队限制。托管入口还会识别本次目标或约束中的“这次由你独立完成”“只评审”“先不要写代码”等明确中文要求。自然语言匹配范围见[团队设置](packages/cli/team.ts)。精确限制请直接传 `--mode`。材料正文和模型参数不能变更权限。
- 默认每会话最多派发 32 次，等待上限 120 秒，材料 JSON 最多 16,384 个 UTF-8 字节。`--max-dispatches`、`--timeout-ms`、`--max-bytes` 可调整。托管任务的负责人也受该等待上限约束。超限明示，不静默截断。

## 两种接入方式

### 在原有工具中使用只读协作

用绝对路径直接启动 Node，标准输出只发送 MCP 消息。两端使用同一份团队设置生成常驻指令。命令 `npm run instructions -- --from codex --team <文件>` 可预览。以下示例保留 `--offline`，验证成功后再删除该参数并追加 `"--team", "/absolute/path/team.json"`。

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

`ask` 和 `review` 都只接受 `message`，身份、权限、预算和来源由宿主绑定。答复端不注册任何协作工具。MCP 的 `_meta` 返回同伴、任务与派发标识、结果状态、耗时、执行端报告的模型和用量。只注册工具的对照组可传 `--tools-only`，不加载团队指令。

### 由 Libra 托管一次完整任务

```sh
npm run team -- --from codex --project album --session design-01 --team examples/evaluation-team.json "设计本地相册首版，先不要写代码。"
npm run team -- --from antigravity --project album --session build-01 --team examples/evaluation-team.json "按约定实现 scanner.ts 和清理页，重复文件只按内容判断。"
```

托管宿主使用[Codex App Server](https://developers.openai.com/codex/app-server)的同一线程或 [agy 流式会话](https://antigravity.google/docs/cli/headless/)的后续轮次。私有通道只向负责人开放获准的工具，受托端只有反向 `ask`。负责人接到回执后继续工作，宿主在当前轮结束时送入提问、受阻或完成消息，无需定时查询。标准错误显示进度、会话编号和接手位置。收到委派结果后，终端另列宿主的交付、验证和验收状态。`--json` 将最终结果、身份和本次收到的 `deliveries` 回执一并写入标准输出。`pending` 表示尚未验收，`unverified` 表示尚未核验。

`delegate` 必填 `message`，可以补充 `deliverable`、`dependencies`、`acceptance` 和 `paths`。工具只列出允许交付的文件。首次派工可省略 `reworkOf` 或留空。收到 Codex 的 `turn/start` 确认或 Antigravity 的 `init` 事件后，才向负责人返回接单回执。启动被拒不会计为接单。

受托端按同一份[结构化交付格式](packages/cli/artifacts.ts)报告产出、检查依据和未完成项。同伴只能提交当前 `paths` 与成员授权范围内的完整文本。宿主检查文件名并写入全新目录，不运行模型提供的命令，不在用户项目中直接写入。补充要求或返工时在 `reworkOf` 中填写原 `taskId`，产生新的 `dispatchId`，仅在原授权内引用前一版交付物。确定失败的任务可根据失败原因返工。状态未知时禁止重发。评审历史不进入执行上下文。

托管模式从干净目录工作。相册示例只交付设计、建议或隔离文件，主项目的集成、运行测试和应用补丁需要在原项目权限下另外完成。受托方自述通过测试不会自动算作验收通过。

### 精确选择材料

`ask`、`review` 和 `run` 均支持 `--stdin`。例如用 `node packages/cli/index.ts review --from codex --stdin` 读取以下 JSON。来源字段仅为标签，Libra 不会按其路径读文件。单次评审或答疑仅将指定材料送给另一位。托管任务按 `shareWith` 区分接收方。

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
- 默认不在日志中保存问题、答复或片段。明确开启 `--log-bodies` 或 `logBodies` 后才记录已许可的正文。恢复所需的任务说明、报告和隔离文件另存于 `tasks/<dispatchId>/`，仅在有同名授权原文时附上 `changes.diff`。这些交付物可能含正文，需按项目权限保管。执行端也可能自行保存会话或日志。
- 可通过宿主启动参数 `--source explicit|proactive|followup|test|unknown` 记录可确认的来源。缺失时标为未知。没有日志只代表未观察到调用。命令行可用 `--task` 另行绑定任务，`--request` 指定同一次只读请求。Codex 提供 `threadId/callId`，Antigravity 提供会话 ID 和进度令牌，普通客户端按连接和 RPC 编号区分。跨重连去重需要稳定的会话与请求标识，不能假定进度令牌会沿用。相同任务内的同版评审和同一授权下内容完全相同的首次派工，即使改用新请求编号，也不会重复发出。
- **超时、取消或断连不证明任务已停止。** 状态未知时不重发。未投递的交付用原入口、项目、会话、任务和授权恢复。若原任务由“不要写代码”等要求限制交付，恢复时也传入 `--mode advice-only`。已确认投递的结果不会再发。发送过程中断且无法确认送达时保留 `delivering`，从日志中的 `artifact` 接手。恢复的是原逻辑任务及交付物，不重建私人聊天历史。

负责人可以用 `node packages/cli/index.ts report --from codex --project album --session design-01 --dispatch <派发编号>` 从标准输入回报已核实的决定。以下为评审示例。`impact` 只填写允许记录的简短结论。

```json
{"adoption":"partial","impact":"首版仅检查相同文件","suggestions":{"verified":2,"effective":1}}
```

委派验收可提交 `{"acceptance":"rework","verification":"defect-found"}`。`accepted`、`rework`、`rejected` 分别表示收下、返工和拒收。`verification` 区分 `unverified`、`not-run`、`passed`、`failed` 和 `defect-found`，发现缺陷不等于功能通过。

## 验证与限制

```sh
npm run test:hosts
npm run evaluate -- --execute --from codex --team examples/evaluation-team.json
npm run evaluate -- --execute --from antigravity --team examples/evaluation-team.json
npm run evaluate -- --score --batch <评测编号>
```

- `test:hosts` 在隔离的临时配置中连接回环模拟模型，使用两个真实 CLI 验证指令加载、双向单次派发、受限读写、反向提问、并发项目隔离、回传和断连恢复。它不判断模型会否主动发起协作。
- **`evaluate --execute` 会使用已配置的模型和额度。** 同一组预标注的六个公开任务各运行两次，分别只注册工具和加载常驻指令。两端对照时更换 `--from` 再运行一次。`--score` 只在本机重算，便于核验建议后查看变化。实际调用与零调用任务均进入统计，测试、点名调用与重复投递不计入主动发起。指标需要结合逐项结果判断。
- 评测标准错误流包含任务标识和最终答复，标准输出为 JSON。按 `projectId` 和 `sessionId` 查日志，回报已核实的建议与验收结果。`finished` 只统计负责人返回答复，`collaboration` 分列实际评审、接单、完成和负责人验收。`cost` 对缺失数据保留 `null`，另列已知值与缺失数。仅凭评审回执不能判定初稿是否完整、意见是否正确或最终答复是否采纳。参见[本地模型实测](docs/validation-0.3.md)。
- 实测环境为 Windows、Node.js 24.15.0、Codex CLI 0.177.4 和 Antigravity CLI 1.5.31。Codex 和 Antigravity 的子进程应分别配置干净的用户目录与模型授权。Codex 线程仍含[额外指令](https://developers.openai.com/codex/guides/agents-md)时拒绝发出问题。Antigravity 检查已知的[全局规则](https://antigravity.google/docs/rules/)，并在空目录执行 `git init` 限制父目录规则发现。托管模式还要求没有额外的全局 MCP、钩子和插件。保留原宿主配置，单独为 Libra 进程指定 `CODEX_HOME` 和 `HOME`，Windows 同时设置 `USERPROFILE`。
- 执行端按[Codex 逐工具审批设置](https://developers.openai.com/codex/config-reference/)和 [Antigravity 权限规则](https://antigravity.google/docs/permissions/)只授权本次角色的 Libra 工具。实际可用性受 CLI 版本及组织策略影响。只读工具和隔离交付都不授予操作系统级沙箱保证。

## 代码与上游

[协议](packages/protocol/index.ts) · [只读核心](packages/core/ask.ts) · [团队设置](packages/cli/team.ts) · [MCP](packages/cli/mcp.ts) · [托管会话](packages/cli/run.ts) · [任务和恢复](packages/cli/tasks.ts) · [协作日志](packages/cli/receipts.ts) · [对照评测](packages/cli/evaluate.ts) · [双向验证](tests/hosts.integration.ts)

[原插件](https://github.com/wbw16/codex-plugin-antigravity) 以 Git 子模块固定在 `4cbe306`。新工程直接导入已存在的模块，保留上游 [LICENSE](vendor/codex-plugin-antigravity/LICENSE) 与 [NOTICE](vendor/codex-plugin-antigravity/NOTICE)。当前不要求旁边另有一份插件工程。升级子模块时先跑适配器测试与上游兼容测试。

```sh
npm run test:upstream
TEST_CODEX_CLI=1 node --test vendor/codex-plugin-antigravity/tests/app-server.test.mjs
```

第二条使用本地 Codex CLI 和回环模拟服务。原插件中的 codex-rescue 仍是单向转发器，不能用来充当 Libra 的独立判断方。

## 设计与历史资料

- [当前设计 0.3](docs/libra-design.md) 包含主动评审与委派规则、协作日志、行为验收和实施顺序。
- [旧版设计 0.1](docs/libra-design-0.1.md) 保留三轮评审协议和实验附录。[初版 PDF](docs/libra-design-0.1.pdf) 保留迁移前的路径，复现实验以旧版 Markdown 附录为准。
- [三份调研的决策摘要](docs/libra-research-review.md) 记录旧版设计的研究依据。
- [原文核查与书目对照](docs/libra-reference-audit.md) 包含 30 项重点核查与 153 项书目。
- 三份用户提供的调研原文仅在本机 `research/sources/` 保存，Git 默认忽略。
