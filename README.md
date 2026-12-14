# Libra · 天秤座

Libra 让两个 Agent 在各自的工具里独立工作，需要时可以直接联系同伴。用户在哪个会话发起任务，就始终和那个会话的 Agent 沟通。用户可以指定谁派工、谁执行，以及有分歧时谁拍板。

## 设计目标

按[轻量协作设计](docs/libra-design.md)，Agent 只需用自然语言做两件事。

- `ask("帮我看看这段日志还漏了哪种解释？")` 由同伴提供意见，原负责人继续工作。
- `delegate("请实现扫描模块，补齐重复文件的测试。")` 由同伴接手子任务，结果回到原会话。

共同规划、查漏补缺和执行中求助都可以用 `ask`。首版每次求助一问一答。同伴缺少材料时在答复中说明，本次求助随即结束。原会话的 Agent 先自行核实，必要时向用户索取材料，仍需同伴帮助时再发起新的 `ask`。

## 当前进度

**两个工具尚未实现。** 目前可运行环境检查和离线演示。已有双人初判收集、结构校验，以及通过本地模拟服务测试的 Codex 和 Antigravity 执行端适配器。

下一步先做双向 `ask`，让两个宿主都能发起一次只读求助并在原会话收到答复。验证权限、后台回传与任务恢复后再开放 `delegate`。

## 开始

Node.js 22.18+，建议使用 Node.js 22 LTS。获取源码后在项目根目录执行以下命令。

```sh
git submodule update --init --recursive
npm ci
npm run typecheck
npm test
npm run demo
```

演示保留了[旧版的等待超时案例](docs/libra-design-0.1.md)。两份模拟初判都认为任务已经终止，实测中原任务却在稍后完成。演示只运行初判收集，演示与单元测试均不访问模型服务。已安装两个 CLI 时，可运行 `npm run doctor` 检查可执行文件和版本。它不会检查模型额度或登录状态。

## 接入边界

| 位置 | 责任 |
| --- | --- |
| [协议](packages/protocol/index.ts) | 统一宿主请求、公开材料与 Worker 接口 |
| [核心](packages/core/index.ts) | 各发一份独立输入，等待两人交齐，使用 Ajv 校验。缺席或结构错误时只返回失败席位 |
| [CLI](packages/cli/index.ts) | 首个宿主，提供 doctor 和 demo |
| [Codex](adapters/codex/index.ts) | 调用上游 runAppServerTurn，使用只读临时会话和结构化输出 |
| [Antigravity](adapters/antigravity/index.ts) | 调用 [agy 的非交互模式](https://antigravity.google/docs/cli/headless/)，从 structured_output 读取结果 |
| [上游子模块](vendor/codex-plugin-antigravity) | 原插件、App Server 通信、Broker、审查 Schema 和模拟服务 |

宿主负责发起请求并接收结果，适配器负责调用指定的执行端。两者分开，同一套核心就能支持不同的入口和模型。现有的 `collectInitial` 会等待双方提交。日常求助将单独调用同伴，直接返回文本。

核心只接收由宿主控制的可信 Schema。运行时为双方提供独立的材料副本。当前屏障只控制通过 Libra 传递的消息。不同目录、只读参数和计划模式都不能单独保证文件、工具和历史记录隔离。Antigravity 的任务文本通过进程参数传入。在验证隔离前，仅用可公开的测试材料。

## 复用与测试

[原插件](https://github.com/wbw16/codex-plugin-antigravity) 以 Git 子模块固定在 `4cbe306`。新工程直接导入已存在的模块，保留上游 [LICENSE](vendor/codex-plugin-antigravity/LICENSE) 与 [NOTICE](vendor/codex-plugin-antigravity/NOTICE)。当前不要求旁边另有一份插件工程。升级子模块时先跑适配器测试与上游兼容测试。

```sh
npm run test:upstream
TEST_CODEX_CLI=1 node --test vendor/codex-plugin-antigravity/tests/app-server.test.mjs
```

第二条使用本地 Codex CLI 和回环模拟服务。原插件中的 codex-rescue 仍是单向转发器，不能用来充当 Libra 的独立判断方。

## 设计与历史资料

- [当前设计 0.2](docs/libra-design.md) 包含实际使用示例、分工与决策规则、接入顺序和验收条件。
- [旧版设计 0.1](docs/libra-design-0.1.md) 保留三轮评审协议和实验附录。[初版 PDF](docs/libra-design-0.1.pdf) 保留迁移前的路径，复现实验以旧版 Markdown 附录为准。
- [三份调研的决策摘要](docs/libra-research-review.md) 记录旧版设计的研究依据。
- [原文核查与书目对照](docs/libra-reference-audit.md) 包含 30 项重点核查与 153 项书目。
- 三份用户提供的调研原文仅在本机 `research/sources/` 保存，Git 默认忽略。
