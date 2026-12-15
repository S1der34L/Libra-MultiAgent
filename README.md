# Libra · 天秤座

Libra 连接 Codex 和 Antigravity。用户在哪个会话发起任务，就始终在那个会话沟通和接收成果。

## 设计目标

按[协作设计 0.3](docs/libra-design.md)，用户设置一次主辅分工。主 Agent 根据工作阶段主动组织评审和分工，负责整合与验收，无需用户逐次提醒。

- **独立评审**　宏观方案有了初稿，定稿前主动通过 `review` 获取第二意见。
- **主动委派**　安排执行时，通过 `delegate` 派出值得独立交付的工作，主 Agent 继续完成自己的部分。
- **日常沟通**　用 `ask` 确认约定、补充信息或排查问题。常规小任务直接完成。

## 当前进度

**目前只提供双向只读 `ask`，可从命令行和本地 MCP 发起。** 每次一问一答，发起方保留任务。工具原样返回答复，不执行答复里的命令。同伴缺少材料时，由发起方核实，必要时再发起新的 `ask`。

两个真实 CLI 已通过本地模拟模型的双向回环测试。真实环境的工具权限和历史隔离仍需验证，当前只使用获准共享的公开测试材料。常驻协作指令、`review` 和协作日志尚未实现。写入隔离、后台回传与任务恢复通过验收后再开放 `delegate`。

## 开始

Node.js 22.18+，建议使用 Node.js 22 LTS。获取源码后在项目根目录执行以下命令。

```sh
git submodule update --init --recursive
npm ci
npm run typecheck
npm test
npm run ask -- --from codex --offline "等待超时就能重发吗？"
npm run ask -- --from antigravity --offline "等待超时就能重发吗？"
npm run demo
```

`--offline` 返回一条标明同伴的固定示例答复，用来检查方向。`demo` 保留了[旧版的等待超时案例](docs/libra-design-0.1.md)，只运行双人初判收集。默认测试和演示均不访问在线模型。`npm run doctor` 检查两个 CLI 的版本，不检查登录状态或额度。

### 只问另一位

`--from` 指定发起端。去掉 `--offline` 会调用另一端已配置的模型，可能产生费用。`--model` 可以指定同伴模型。使用真实执行端前，请确认对应的 `agy` 或 `codex` 命令已安装并配置好。调用 Antigravity 时还需要 Git。

```sh
npm run ask -- --from codex "相册只查完全相同的文件，哈希相同时还要比较文件内容吗？"
```

普通提问只发问题。选中材料后可用 `node packages/cli/index.ts ask --from antigravity --stdin` 从标准输入读取一个 JSON 对象。每份片段都要指定来源、版本和获准接收的成员，Libra 不会按来源路径自行读文件。

```json
{
  "message": "扫描主要慢在哪里？",
  "constraints": ["只读样例文件"],
  "excerpts": [
    { "source": "scan.log:7", "version": "r1", "text": "read=42ms hash=5ms", "shareWith": "codex" }
  ]
}
```

### 接入原会话

两个宿主都直接运行 Node，标准输出只传 MCP 消息。将下面的绝对路径换成本机的 Libra 入口，合并到各自的配置中。示例保留 `--offline`，先验证工具是否可见和答复能否回到原会话。工具参数只有 `message`。

[Codex 的 `config.toml`](https://developers.openai.com/codex/mcp) 中添加以下条目。

```toml
[mcp_servers.libra]
command = "node"
args = ["/absolute/path/Libra-MultiAgent/packages/cli/index.ts", "mcp", "--from", "codex", "--offline"]
tool_timeout_sec = 150
```

[Antigravity 的 MCP 配置](https://antigravity.google/docs/mcp/?tab=cli) 可放在工作区的 `.agents/mcp_config.json`。

```json
{
  "mcpServers": {
    "libra": {
      "command": "node",
      "args": ["/absolute/path/Libra-MultiAgent/packages/cli/index.ts", "mcp", "--from", "antigravity", "--offline"],
      "tools": { "ask": { "eager": true } },
      "timeoutSeconds": 150
    }
  }
}
```

### 等待、预算与重连

- 默认每个会话最多派发 32 次，单次等待 120 秒。问题与所选材料组成的 JSON 最多 16,384 个 UTF-8 字节。启动参数 `--max-dispatches`、`--timeout-ms`、`--max-bytes` 可分别调整。超限直接提示，不截断材料。MCP 返回的 `_meta` 包含同伴、状态、耗时和已知总 token 数，未知用量为 `null`。
- 实测 Codex 通过 MCP 元数据提供 `threadId` 和 `callId`，Antigravity 提供 `antigravity.google/conversation_id` 和 `progressToken`。普通 stdio 客户端默认按连接与 JSON-RPC 请求编号区分。可信宿主可用 `--project` 指定项目，缺少原生会话标识时可用 `--session` 绑定会话，命令行还可传 `--request`。不要为不同会话写死同一个编号。
- 同一进程内重复请求共用原结果。具有稳定会话标识时，`.libra/requests.sqlite` 仅保存去重和计数用的哈希。重启后能拦截重复派发，无法恢复答复正文。缺少稳定标识时无法跨进程去重。宿主可用 `LIBRA_HOME` 指定状态目录。
- **超时、取消或断连不证明同伴已停止。** 无法确认时返回状态未知，不自动重发。跨连接去重需要宿主沿用同一请求标识，尤其不能假设进度令牌在重连后不变。缺少材料也只答复一次。由发起端核实，必要时向用户询问，再决定是否用新标识发起请求。

## 接入边界

| 位置 | 责任 |
| --- | --- |
| [协议](packages/protocol/index.ts) | 统一宿主请求、公开材料与 Worker 接口 |
| [求助核心](packages/core/ask.ts) | 检查成员、材料授权和预算，直达同伴，处理重复、超时和取消 |
| [双人初判](packages/core/index.ts) | 保留 `collectInitial` 和 Ajv 结构校验，供离线演示使用 |
| [CLI](packages/cli/index.ts) 和 [MCP](packages/cli/mcp.ts) | 绑定宿主身份并将答复送回原调用 |
| [Codex](adapters/codex/index.ts) | 单独的 App Server 连接、只读临时线程和定向中断 |
| [Antigravity](adapters/antigravity/index.ts) | 使用 [agy 的非交互模式](https://antigravity.google/docs/cli/headless/)，通过标准输入发送单条消息，提取最终答复 |
| [上游子模块](vendor/codex-plugin-antigravity) | 原插件、App Server 通信、Broker、审查 Schema 和模拟服务 |

Libra 给答疑端分配独立的临时工作目录，不复用对话。全局指令可能在工具权限检查之前进入模型上下文。建议单独为 Libra 的子进程配置干净的用户目录和模型授权，保留原宿主的设置。

- Codex 关闭工作区和已配置的 MCP 工具。若线程仍报告加载了额外指令，Libra 在发送问题前拒绝。可给答疑端指定不含[全局指令](https://developers.openai.com/codex/guides/agents-md)的 `CODEX_HOME`。
- Antigravity 使用严格权限和显式拒绝规则。Libra 检查 `~/.gemini` 下已知的[全局规则](https://antigravity.google/docs/rules/)路径，发现规则文件或规则清单时拒绝启动。临时仓库通过 `git init` 建立，限制[父目录规则发现](https://antigravity.google/docs/customization-discovery/)。可为 Libra 进程设置独立的 `HOME`，在 Windows 上同时设置 `USERPROFILE`。

执行端仍可能加载自身配置、保存日志或会话。这些限制不能证明操作系统级隔离。旧版评审仍通过进程参数向 agy 传入文本。

## 复用与测试

当 `git`、`codex` 和 `agy` 都在 PATH 中，运行 `npm run test:hosts`。这项[双向集成测试](tests/hosts.integration.ts)给两个 CLI 建立临时配置，使用回环地址上的模拟 Responses 和 Gemini 服务。它检查每个方向的派发次数和原会话回传，验证全局指令被拦截，并让 Antigravity 尝试读取一份未共享的合成日志，确认请求遭到拒绝。本次验证使用 Windows、Node.js 24.15.0、Codex CLI 0.177.4 和 Antigravity CLI 1.5.30。它不验证在线模型的判断、真实额度或完整沙箱隔离。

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
