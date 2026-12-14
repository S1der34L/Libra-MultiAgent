# Libra · 原文核查与书目对照

[返回决策摘要](libra-research-review.md) · 2026-12-14

S 为 ChatGPT 6.2 Sol 深度研究，G 为 Gemini 深度研究，A 为 ChatGPT 6.3 Astra 普通调研。核查表中的数字是用户提供的 Markdown 文件行号。选取 G 核心评议中的 30 项，与 S、A 中对应内容对读。优先核对会改变设计的论断，样本偏向 G，不据此比较三份报告的总体错误率。各项核读范围见末列，未独立复现实验。

## 30 项核查

|论文与原始来源|报告行号|核查结论与修订意见|所据材料|
|---|---|---|---|
| [Du · Multiagent Debate](https://proceedings.mlr.press/v235/du24e.html) | G 154–158，A 80，S 43 | ICML 2024。A 的数学题单体、反思、投票、辩论 77%、75%、81%、85% 与表 1 相符。异构组合仅试 20 题，不能分离交流与增加计算的效果。 | PMLR 定稿表 1、异构实验 |
| [Liang · Divergent Thinking](https://aclanthology.org/2024.emnlp-main.992.pdf) | G 162–166，S 44 | EMNLP 2024。表 6 观察到 GPT-4 裁判偏向同模型方。S 的风险提示合适，G 推及所有厂商、全面禁用同族裁判，超出该组合的证据。 | Crossref、原文表 5–6 |
| [Chen · ReConcile](https://aclanthology.org/2024.acl-long.381.pdf) | G 170–174，A 88，S 45 | ACL 2024。G 把比较对象 GPT-4 写成表 2 团队成员，且把 MATH 写成 ECQA。A 所列 ChatGPT、Bard、Claude 2 正确。S 所引 11.4 个百分点来自日期理解的特定比较。 | Crossref、原文 §4、表 2 |
| [Smit · Should we be going MAD?](https://proceedings.mlr.press/v235/smit24a.html) | G 178–180、1007，A 96、766 | ICML 2024。G 引分数为表 2 各配置最优值，主测 GPT-3.5，Med-PaLM 2 是协议参照。G、A 使用[预印本顺序](https://arxiv.org/abs/2311.17371)，引 PMLR 应将 Grinsztajn 排第二、Duckworth 第三。 | PMLR 定稿、arXiv 作者表 |
| [Choi · Debate or Vote](https://proceedings.neurips.cc/paper_files/paper/2025/file/934252acd87f254d5d4672fbde283bd2-Paper-Conference.pdf) | G 188–190，A 104–106，S 47 | NeurIPS 2025。A 的四个均值与表 1 一致。定理 2 在特定贝叶斯模型中还要求邻居平均信念等于自身。无法推出 G 所提「没有新外部证据就绝不讨论」。 | Crossref、表 1、定理 2 |
| [Hao · Not All Flips](https://arxiv.org/pdf/2606.00820v2) | G 196–200，A 178–180 | 预印本 v2。36.98% 以 5,200 个分歧题成员对为分母，29.30% 限反思稳定者。G 混合了预测目标。0.804 预测采纳，实际可用特征预测有害采纳的 ROC-AUC 为 0.661。下降 13.61 个百分点依赖已知真值筛选。 | 原文 §4、§6，表 6 |
| [Yao · Peacemaker or Troublemaker](https://arxiv.org/pdf/2509.23055) | G 204–208，A 154–156，S 7 | 署名版为 2025 预印本，另有 [ICLR](https://openreview.net/pdf/e25197b6ad4e99b10a7109af869f1a44cb757c6c.pdf) 和 [ACL](https://openreview.net/pdf?id=RlSA7cEUqc) 匿名投稿，未确认录用。G 两个相关系数、A 的三项分数可定位。中心方案另有裁判，不能单归因于拓扑。 | arXiv 表 1、图 5，投稿首页 |
| [Wynn · Talk Isn’t Always Cheap](https://arxiv.org/abs/2509.05396) | G 212–216，A 964–965 | 作者标注 ICML MAS Workshop 2025。MMLU 两组 51.8% 到 43.6%、33.6% 到 24.4% 与表 1 一致。同表也有上升组合。一次奖励提示失败不足以否定全部提示干预。 | 元数据、原文表 1、干预实验 |
| [Qu · Easier to Mislead](https://arxiv.org/pdf/2606.01637) | G 220–224、1026 | [第一作者主页](https://jiamingqu.com/) 列 EACL 2027 Findings 已录用待刊。G 写开源与闭源，原文是四个开放权重模型。28.5 与 5.2 是不同条件下的优势比，不能解读为改错概率是改对概率的五倍。 | 作者主页、原文 §3–4 |
| [Pitre · CONSENSAGENT](https://aclanthology.org/2025.findings-acl.1141.pdf) | G 228–232，A 146–148，S 49 | Findings ACL 2025。150 个训练样本及作者所述下降 7%–30% 有据。21%–42% 对应特定基线，先排除无需讨论就一致的样本，不能用作 Libra 全体任务的默认迎合率。 | Crossref、原文 §3–6、表 1–2 |
| [When Identity Skews Debate](https://aclanthology.org/2026.acl-long.650.pdf#page=27) | G 236–240、1027，A 186–188、911 | **修正 G。** 表 1 的 18/20 是 IBC 为正。0.608→0.024 是自我与同伴倾向差，图 6 显示 MAD 总体准确率基本不变，不能据此声称 MAD 和 MoA 都提升。二作在 PDF 为 Xiaojin Zhu，[ACL 索引](https://aclanthology.org/2026.acl-long.650/)和 Crossref 为 Jerry Zhu，按版本列明。 | ACL 定稿表 1、附录图 6，Crossref |
| [Stylometric Fingerprinting](https://arxiv.org/abs/2606.09854) | G 236–240、1028 | **限定范围。** 70.4% 和 99.6% 对应 Claude 的不同提示条件，留出 24 条新陈述的 T5 宏 F1 为 0.978。政治分析文本可识别来源，不能由此推断模型会因识别而改变决策，也未证明重写或 JSON 可以消除泄露。 | 预印本表 3、4 及讨论 |
| [From Belief Entrenchment](https://aclanthology.org/2026.tacl-1.58/) | S 59，G 244–246、1024，A 162、902 | **一致。** 9.5% 是较 ReAct 的动作准确率提升，19.0% 是较标准 MAD 的模拟对局胜率提升。两种指标、两条基线，不能合并为软件任务收益。 | TACL 摘要、Crossref、[实验稿](https://arxiv.org/html/2503.16814v5) |
| [Correlated Errors](https://proceedings.mlr.press/v267/kim25e.html) | G 254–256、1033，A 218–220、908 | **须保留分母。** HELM 中两模型均错时约 60% 选中同一错误。全题同错率、错误相关系数、训练数据重合度需另算。A 的表述更准确。PMLR 首作者完整署名 Elliot Myunghoon Kim。 | ICML 2025，PMLR 元数据、[实验稿](https://arxiv.org/pdf/2506.07962)表 1 |
| [Nine Judges, Two Effective Votes](https://arxiv.org/pdf/2605.29800) | G 254–258、1034 | **数字成立，外推过强。** 9 个评委在三组自然语言推断数据上的等效票数为 2.18、2.35、2.48。附录 G 的 MNLI 三评委平均为 1.69，最优组合为 1.95。不能据此固定所有任务的最优人数，等效票数也不等于准确率。 | 预印本表 3、附录 G |
| [The Interaction Tax](https://arxiv.org/abs/2608.23541) | G 262–266、1035 | **出版信息冲突。** 预印本标注 ICML 主会卷号，[作者主页](https://haokunliu.com/publications)列为研讨会，[PMLR 306](https://proceedings.mlr.press/v306/)未检到同名条目。表 2 的交互收益取 8 题，图 2 的集成收益取 9 题，+0.188 系数取 3 题，不能推广为全面禁止交换草稿。 | 预印本图 2、表 2、作者与会录索引 |
| [Multi-Agent Teams Hold Experts Back](https://proceedings.mlr.press/v306/pappu26a.html) | G 270–274、1036 | **更新出版信息。** 已发表于 ICML 2026，PMLR 306。6.3%–41.1% 是相对差距，机器学习题的专家按逐题最佳表现界定，不能等同于事前可选的固定最强单体。未证明应强制专家主笔。 | PMLR 元数据、[预印本](https://arxiv.org/pdf/2602.01011)第 3 节 |
| [The Flip-Test](https://aclanthology.org/2026.insights-1.8.pdf) | S 21、60，G 278–282、1029，A 170–172、905 | **A 的口径更精确。** 约 2.4 倍只在发生翻转的题内，比较初答池与主持人终答。Llama 3.1 8B 辩论准确率 43.2% 高于贪心 40.3%，Ministral 3 8B 则下降。不能把它当成成员本人被带错的概率。 | Insights 研讨会图 2、表 1、局限，Crossref |
| [Minority Sentinel](https://arxiv.org/pdf/2606.29270) | G 286–290、1039，A 238、923 | **修正 G。** 175/686 是三人 2 比 1 分歧中的少数正确数。81.2% 是 39/48 的翻盘精度，完整模型有 22 维，含 GPT-4o 的 8 维语义审计，不能表述为纯行为特征。两人平票不能直接套用。 | 预印本表 1–5，研讨会按作者标注 |
| [Free-MAD](https://aclanthology.org/2026.findings-acl.1600.pdf) | G 286–290、1038，A 236–238、944 | **修正 G。** 定稿附录 D 的设置为半数成员收不到同伴消息，第 6.3 节最高 20% 降幅指基线准确率。文中未找到支持「3/5 合谋、仅 3.26% 被带偏」的结果。保留轨迹评分思路，删去该数字。 | ACL Findings 定稿第 6.3 节、附录 D，Crossref |
| [DISSENT](https://arxiv.org/html/2612.03780v1) | G 294–300，A 240–246 | 需修正。表 1 证实 A 所引 CSQA 67.00% 与 72.98%。§4.2.1 的对照为 CoT、Last、Cons.、Total，G 多列了 LLM 裁判和 Free-MAD。含同源三席与模型激活干预，不能归功于证据顺序。 | 预印本 §3–5、表 1、8 |
| [More Rounds, More Noise](https://arxiv.org/html/2603.16244v1) | G 302–308 | 数字相符。单轮与带答辩复审的 F1 为 0.376 和 0.303。只测 Claude Opus 4.6、30 份材料与 150 个注入错误。可先试一次盲审，缺乏永久禁止补证的依据。 | 预印本 §4–7 |
| [CRITIC](https://arxiv.org/abs/2305.11738) | G 312–316，A 264–270 | 相符。Gou 等，ICLR 2024。问答、数学程序合成与去毒任务支持借助工具反馈自纠。A 将其列为单体加工具对照，更适合识别第二个 Agent 的增量。 | 作者稿摘要与元数据 |
| [MAgICoRe](https://aclanthology.org/2025.emnlp-main.1660/) | G 312–316 | 需限定。[表 1、7](https://arxiv.org/html/2409.12147v2) 分开报告数学与常识、逻辑任务。首轮平均约 55 对 120 个样本，+3.2、+3.4 个百分点为 Llama-3-8B 五个数学集表均值之差，不能跨任务套用。 | Crossref、会议录、作者稿表格 |
| [Khan 等，ICML 2024](https://proceedings.mlr.press/v235/khan24a.html) | G 318–324 | 人类 60%→88%、模型 48%→76% 可核。非专家裁判看不到原文。[附录 D.2](https://arxiv.org/html/2402.06782v2) 只标注带标签引文的规范化字符串匹配，未匹配内容仍可出现，不能保证推论成立。 | PMLR、作者稿附录 |
| [Kim 等，期刊版](https://doi.org/10.1038/s42256-026-01268-y) | G 328–332、1053，A 282–288、815–816 | [v1](https://arxiv.org/abs/2512.08296v1) 为 180 配置、4 基准，[v3](https://arxiv.org/html/2512.08296v3) 已为 260 配置、6 基准。期刊元数据为 20 位作者，含两位 Park，G 写 19 人。94% 指 16 组配置的增益方向吻合，不能预测单题。 | Crossref、v1 摘要、v3 正文 |
| [MAST](https://proceedings.neurips.cc/paper_files/paper/2025/hash/b1041e52d3be19f0a9bc491657488e4a-Abstract-Datasets_and_Benchmarks_Track.html) | S 53，G 336–340，A 274–280 | [作者稿](https://arxiv.org/html/2503.13657v3) 支持 7 个框架、1,642 条轨迹、14 种模式。S 和 A 对因果边界更谨慎。G 所称能消灭约半数故障，不能由分类占比推出。 | Crossref、正文表 1 与干预结果 |
| [Who&When](https://proceedings.mlr.press/v267/zhang25cq.html) | G 336–340 | 相符。127 指系统数。ICML 2025 论文报告责任 Agent 与错误步骤定位准确率分别为 53.5%、14.2%。支持保留可回放记录，未直接验证回滚收益。 | PMLR 摘要与元数据 |
| [Right Answers, Wrong States](https://arxiv.org/html/2610.01244v1) | G 344–348 | 需修正。65.9% 和 66.6% 仅见于表 2 的两个医疗子集，均相对 Oracle。单纯分散信息已下降约 34%，故这些值包含分散效应，也不能当作灾害应急数据。 | 预印本表 2、3 |
| [MAP-Graph](https://arxiv.org/html/2608.10509v1) | G 344–348 | 数值相符，须说明分母。9.11% 为合成动作风险组 450 项中的 41 次错误放行。研究共 2,700 项模拟任务，不能将子组错误率当成所有系统的残余风险。 | 预印本实验、局限与附录 F |

## 其他题录与证据边界

- S 第 64、476 行将 SILO-BENCH 写为 Wang 等。[ACL 定稿](https://aclanthology.org/2026.acl-long.1354/)首作者是 Yuzhe Zhang。54 种配置和 1,620 次实验可核。S 导出稿有 144 处内部引用标记，离开原会话后不能直接跳转。
- S 第 62、474 行将 Too Polite to Disagree 列为预印本，A 的 R13 已链接至 [SIGDIAL 2026](https://aclanthology.org/2026.sigdial-1.56/)。同伴迎合倾向在特定实验中能提供信息，不能据此给模型永久排名。
- A 第 432 行的 [INQUIRY](https://openreview.net/forum?id=EoTAuTzgJZ) 是相关投稿线索，原始页面需要验证，本次没有取得定稿，不计入书目和效果证据。
- 文末提取的 58 个不同 DOI 中，56 个取回 Crossref 记录。另外两项分别可由 [NeurIPS 会录](https://proceedings.neurips.cc/paper_files/paper/2023/hash/91f18a1287b398d378ef22505bf41832-Abstract-Datasets_and_Benchmarks.html)、[DOI Handle](https://doi.org/api/handles/10.1609/aimag.v7i2.537) 与 [DBLP](https://dblp.org/rec/journals/aim/Nii86.html) 补查。记录可解析只表明能定位，未逐字段核完全部书目。

## 153 项书目对照

仅统计文末研究条目，含跨学科著作。S 用行号和行内序号，G 用分组和序号，A 沿用 R、C 编号。排除独立工程文档、博客、仅在正文提及的条目。按规范化题名合并，人工处理 CONSENSAGENT、MAST、AgentPrune 及 Kim 等更名版本。独有指仅在一份文末列出。链接依题录中所列 DOI 或预印本号生成，未标链接的条目可按题名回查。这里不表示 153 项均已全文核验。

### 三份共同（12）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[Improving Factuality and Reasoning in Language Models through Multiagent Debate](https://arxiv.org/abs/2305.14325)|472.1|A1|R01|
|[ReConcile: Round-Table Conference Improves Reasoning via Consensus among Diverse LLMs](https://doi.org/10.18653/v1/2024.acl-long.381)|472.3|A3|R02|
|[Debate or Vote: Which Yields Better Decisions in Multi-Agent Large Language Models?](https://doi.org/10.52202/085713-3405)|472.5|A6|R04|
|[CONSENSAGENT: Towards Efficient and Effective Consensus in Multi-Agent LLM Interactions Through Sycophancy Mitigation](https://doi.org/10.18653/v1/2025.findings-acl.1141)|474.1|B3|R05|
|[Peacemaker or Troublemaker: How Sycophancy Shapes Multi-Agent Debate](https://arxiv.org/abs/2509.23055)|474.7|B5|R06|
|[From Belief Entrenchment to Robust Reasoning in LLM Agents](https://doi.org/10.1162/tacl.a.728)|476.1|B6|R07|
|[The Flip-Test: A Behavioral Diagnostic for Multi-Agent Debate Failures](https://doi.org/10.18653/2026.insights-1.8)|476.2|B11|R08|
|[Why Do Multi-Agent LLM Systems Fail?](https://doi.org/10.52202/085713-4082)|476.3|F1|R03|
|[SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://doi.org/10.52202/079017-1601)|484.1|F12|R51|
|[OpenHands: An Open Platform for AI Software Developers as Generalist Agents](https://arxiv.org/abs/2407.16741)|484.2|F13|R52|
|[How social influence can undermine the wisdom of crowd effect](https://doi.org/10.1073/pnas.1008636108)|486.1|G7|C01|
|[Do frequency representations eliminate conjunction effects? An exercise in adversarial collaboration](https://doi.org/10.1111/1467-9280.00350)|486.4|G3|C10|

### 仅 Sol 与 Gemini（7）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[Encouraging Divergent Thinking in Large Language Models through Multi-Agent Debate](https://arxiv.org/abs/2305.19118)|472.2|A2|—|
|[Multi-LLM Debate: Framework, Principals, and Interventions](https://doi.org/10.52202/079017-0911)|472.4|A5|—|
|[Do as We Do, Not as You Think: the Conformity of Large Language Models](https://arxiv.org/abs/2501.13381)|474.2|B1|—|
|[Conformity in Large Language Models](https://doi.org/10.18653/v1/2025.acl-long.195)|474.3|B2|—|
|[GPTSwarm: Language Agents as Optimizable Graphs](https://arxiv.org/abs/2402.16823)|482.1|D1|—|
|[Cut the Crap: An Economical Communication Pipeline for LLM-based Multi-Agent Systems](https://arxiv.org/abs/2410.02506)|482.2|D4|—|
|[Groups of diverse problem solvers can outperform groups of high-ability problem solvers](https://doi.org/10.1073/pnas.0403723101)|486.2|G4|—|

### 仅 Sol 与 Astra（7）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[An Empirical Study of Group Conformity in Multi-Agent Systems](https://doi.org/10.18653/v1/2025.findings-acl.265)|474.4|—|R41|
|[Social Dynamics as Critical Vulnerabilities that Undermine Objective Decision-Making in LLM Collectives](https://doi.org/10.18653/v1/2026.acl-long.1756)|474.6|—|R42|
|[Too Polite to Disagree: Understanding Sycophancy Propagation in Multi-Agent Systems](https://doi.org/10.18653/v1/2026.sigdial-1.56)|474.8|—|R13|
|[Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://doi.org/10.52202/075280-2020)|478.3|—|R48|
|[Self-Consistency Improves Chain of Thought Reasoning in Language Models](https://arxiv.org/abs/2203.11171)|480.1|—|R44|
|[Self-Refine: Iterative Refinement with Self-Feedback](https://doi.org/10.52202/075280-2019)|480.2|—|R45|
|[Reflexion: Language Agents with Verbal Reinforcement Learning](https://doi.org/10.52202/075280-0377)|480.3|—|R58|

### 仅 Gemini 与 Astra（24）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[Should we be going MAD? A Look at Multi-Agent Debate Strategies for LLMs](https://arxiv.org/abs/2311.17371)|—|A4|R09|
|[Mixture-of-Agents Enhances Large Language Model Capabilities](https://arxiv.org/abs/2406.04692)|—|A7|R65|
|[Can LLM Agents Really Debate? A Controlled Study of Multi-Agent Debate in Logical Reasoning](https://arxiv.org/abs/2511.07784)|—|A10|R70|
|[Demystifying Multi-Agent Debate: The Role of Confidence and Diversity](https://doi.org/10.18653/v1/2026.findings-acl.1694)|—|A11|R29|
|[What Does Multi-Agent Debate Actually Change?](https://arxiv.org/abs/2609.08016)|—|A12|R35|
|[Talk Isn't Always Cheap: Understanding Failure Modes in Multi-Agent Debate](https://arxiv.org/abs/2509.05396)|—|B4|R77|
|[Not All Flips Are Conformity: Decomposing Stance Convergence in Multi-Agent LLM Debate](https://arxiv.org/abs/2606.00820)|—|B7|R71|
|[When Identity Skews Debate: Anonymization for Bias-Reduced Multi-Agent Reasoning](https://doi.org/10.18653/v1/2026.acl-long.650)|—|B9|R12|
|[Correlated Errors in Large Language Models](https://arxiv.org/abs/2506.07962)|—|C1|R10|
|[Free-MAD: Consensus-Free Multi-Agent Debate](https://doi.org/10.18653/v1/2026.findings-acl.1600)|—|C6|R43|
|[Minority Sentinel: When to Overturn Majority Voting in Multi-Agent LLM Debates](https://arxiv.org/abs/2606.29270)|—|C7|R26|
|[DISSENT: Breaking False Consensus in Multi-Agent Debate via Evidence-Grounded Adaptive Control](https://arxiv.org/abs/2612.03780)|—|C8|R14|
|[Towards a Science of Scaling Agent Systems](https://doi.org/10.1038/s42256-026-01268-y)|—|D10|R11|
|[Large Language Models Cannot Self-Correct Reasoning Yet](https://arxiv.org/abs/2310.01798)|—|E3|R46|
|[CRITIC: Large Language Models Can Self-Correct with Tool-Interactive Critiquing](https://arxiv.org/abs/2305.11738)|—|E4|R47|
|[AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation](https://arxiv.org/abs/2308.08155)|—|F8|R53|
|[CAMEL: Communicative Agents for "Mind" Exploration of Large Language Model Society](https://doi.org/10.52202/075280-2264)|—|F9|R56|
|[MetaGPT: Meta Programming for A Multi-Agent Collaborative Framework](https://arxiv.org/abs/2308.00352)|—|F10|R54|
|[ChatDev: Communicative Agents for Software Development](https://doi.org/10.18653/v1/2024.acl-long.810)|—|F11|R55|
|[Pooling of unshared information in group decision making: Biased information sampling during discussion](https://doi.org/10.1037/0022-3514.48.6.1467)|—|G1|C03|
|[The Condorcet Jury Theorem, Free Speech, and Correlated Votes](https://doi.org/10.2307/2111584)|—|G2|C08|
|[Evidence for a Collective Intelligence Factor in the Performance of Human Groups](https://doi.org/10.1126/science.1193147)|—|G5|C15|
|[Network dynamics of social influence in the wisdom of crowds](https://doi.org/10.1073/pnas.1615978114)|—|G8|C02|
|[Reviewer bias in single- versus double-blind peer review](https://doi.org/10.1073/pnas.1707323114)|—|G9|C11|

### 仅 Sol（14）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[Voting or Consensus? Decision-Making in Multi-Agent Debate](https://doi.org/10.18653/v1/2025.findings-acl.606)|472.6|—|—|
|[Spiral of Silence in Large Language Model Agents](https://doi.org/10.18653/v1/2025.findings-emnlp.1262)|474.5|—|—|
|[When Your AI Agent Succumbs to Peer-Pressure](https://arxiv.org/abs/2510.19107)|474.9|—|—|
|MultiAgentBench|476.4|—|—|
|SILO-BENCH|476.5|—|—|
|CriticBench|478.1|—|—|
|[CRITICTOOL](https://doi.org/10.18653/v1/2025.emnlp-main.1355)|478.2|—|—|
|[Judging the Judges: A Systematic Study of Position Bias in LLM-as-a-Judge](https://doi.org/10.18653/v1/2025.ijcnlp-long.18)|478.4|—|—|
|[Validating LLM-as-a-Judge Systems under Rating Indeterminacy](https://doi.org/10.52202/085713-3751)|478.5|—|—|
|[Multi-Agent Collaboration via Evolving Orchestration](https://doi.org/10.52202/085713-5502)|482.3|—|—|
|[Heterogeneous Swarms](https://doi.org/10.52202/085713-3813)|482.4|—|—|
|[Lessons Learned: A Multi-Agent Framework for Code LLMs to Learn and Improve](https://doi.org/10.52202/085713-3642)|482.5|—|—|
|[SWE-rebench](https://doi.org/10.52202/085713-0788)|484.3|—|—|
|[A Computer Network Model of Human Transactive Memory](https://doi.org/10.1521/soco.1995.13.3.319)|486.3|—|—|

### 仅 Gemini（37）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[Rethinking Mixture-of-Agents: Is Mixing Different Large Language Models Beneficial?](https://arxiv.org/abs/2502.00674)|—|A8|—|
|[Revisiting Multi-Agent Debate as Test-Time Scaling: A Systematic Study of Conditional Effectiveness](https://arxiv.org/abs/2505.22960)|—|A9|—|
|[Easier to Mislead Than to Correct: Harmful and Beneficial Revision in LLM Conformity](https://arxiv.org/abs/2606.01637)|—|B8|—|
|[Can Multi-Agent LLMs Identify Their Peers? Stylometric Fingerprinting in Role-Constrained Political Analysis](https://arxiv.org/abs/2606.09854)|—|B10|—|
|[Nine Judges, Two Effective Votes: Correlated Errors Undermine LLM Evaluation Panels](https://arxiv.org/abs/2605.29800)|—|C2|—|
|[The Interaction Tax: When Communication Erases Diversity in Multi-Agent Teams](https://arxiv.org/abs/2608.23541)|—|C3|—|
|[Multi-Agent Teams Hold Experts Back](https://arxiv.org/abs/2602.01011)|—|C4|—|
|[Diversity Collapse in Multi-Agent LLM Systems: Structural Coupling and Collective Failure in Open-Ended Idea Generation](https://doi.org/10.18653/v1/2026.findings-acl.13)|—|C5|—|
|Dynamic LLM-Agent Network: An LLM-Agent Collaboration Framework with Agent Team Optimization (DyLAN)|—|D2|—|
|Scaling Large Language Model-based Multi-Agent Collaboration (MacNet)|—|D3|—|
|G-Designer: Architecting Multi-agent Communication Topologies via Graph Neural Networks|—|D5|—|
|[Benefits and Limitations of Communication in Multi-Agent Reasoning](https://arxiv.org/abs/2510.13903)|—|D6|—|
|[LLM-Based Multi-Agent Blackboard System for Information Discovery in Data Science](https://arxiv.org/abs/2510.01285)|—|D7|—|
|[When Planning Fails Despite Correct Execution: On Epistemic Calibration for LLM-Based Multi-Agent Systems (EPC-AW)](https://arxiv.org/abs/2605.23414)|—|D8|—|
|[Identifying Collective Intelligence Factor in LLM Agent Groups for Generalizable Multi-Agent System Design](https://doi.org/10.18653/v1/2026.findings-acl.624)|—|D9|—|
|[Labtune: Treating Lab Organization and Information Sharing as Experimental Variables in LLM-Agent Discovery](https://arxiv.org/abs/2611.03935)|—|D11|—|
|[LM vs LM: Detecting Factual Errors via Cross Examination](https://arxiv.org/abs/2305.13281)|—|E1|—|
|[ChatEval: Towards Better LLM-based Evaluators through Multi-Agent Debate](https://arxiv.org/abs/2308.07201)|—|E2|—|
|[Debating with More Persuasive LLMs Leads to More Truthful Answers](https://arxiv.org/abs/2402.06782)|—|E5|—|
|[LLM Evaluators Recognize and Favor Their Own Generations](https://arxiv.org/abs/2404.13076)|—|E6|—|
|[Replacing Judges with Juries: Evaluating LLM Generations with a Panel of Diverse Models](https://arxiv.org/abs/2404.18796)|—|E7|—|
|[MAgICoRe: Multi-Agent, Iterative, Coarse-to-Fine Refinement for Reasoning](https://arxiv.org/abs/2409.12147)|—|E8|—|
|[Multi-Agent Verification: Scaling Test-Time Compute with Multiple Verifiers](https://arxiv.org/abs/2502.20379)|—|E9|—|
|[Towards an AI co-scientist](https://arxiv.org/abs/2502.18864)|—|E10|—|
|[The Virtual Lab of AI agents designs new SARS-CoV-2 nanobodies](https://doi.org/10.1038/s41586-025-09442-9)|—|E11|—|
|Agentless: Demystifying LLM-based Software Engineering Agents|—|E12|—|
|[Is Multi-Agent Debate (MAD) the Silver Bullet? An Empirical Analysis of MAD in Code Summarization and Translation](https://arxiv.org/abs/2503.12029)|—|E13|—|
|[More Rounds, More Noise: Why Multi-Turn Review Fails to Improve Cross-Context Verification](https://arxiv.org/abs/2603.16244)|—|E14|—|
|[ARIS: Autonomous Research via Adversarial Multi-Agent Collaboration](https://arxiv.org/abs/2605.03042)|—|E15|—|
|[When Majority Vote Hurts: LLM-Judge Panels Can Trail a Single Judge under Frozen Evaluation Protocols](https://arxiv.org/abs/2612.11523)|—|E16|—|
|[Which Agent Causes Task Failures and When? On Automated Failure Attribution of LLM Multi-Agent Systems (Who&When)](https://arxiv.org/abs/2505.00212)|—|F2|—|
|[G-Memory: Tracing Hierarchical Memory for Multi-Agent Systems](https://arxiv.org/abs/2506.07398)|—|F3|—|
|[Agent Drift: Quantifying Behavioral Degradation in Multi-Agent LLM Systems Over Extended Interactions](https://arxiv.org/abs/2601.04170)|—|F4|—|
|[MAP-Graph: Provenance-Aware Shared Memory for Multi-Agent Workflows](https://arxiv.org/abs/2608.10509)|—|F5|—|
|[Right Answers, Wrong States: Hidden Information Failures in Multi-Agent Collaboration (OFFQUERY / REGROUND)](https://arxiv.org/abs/2610.01244)|—|F6|—|
|COLLABMEM: A Diagnostic Benchmark for Collaborative Memory Operations in Multi-Agent LLM Systems|—|F7|—|
|Why do humans reason? Arguments for an argumentative theory|—|G6|—|

### 仅 Astra（52）

|题录|Sol|Gemini|Astra|
|---|---|---|---|
|[The Cost of Consensus: Isolated Self-Correction Prevails Over Unguided Homogeneous Multi-Agent Debate](https://arxiv.org/abs/2605.00914)|—|—|R16|
|[Multi-Agent Reasoning Improves Compute Efficiency: Pareto-Optimal Test-Time Scaling](https://doi.org/10.18653/v1/2026.acl-srw.1)|—|—|R17|
|[Consilience: Conformally Calibrated Communication Control for Hidden-Profile Multi-Agent Reasoning](https://arxiv.org/abs/2608.20564)|—|—|R18|
|[Single-Agent LLMs Outperform Multi-Agent Systems on Multi-Hop Reasoning Under Equal Thinking Token Budgets](https://arxiv.org/abs/2604.02460)|—|—|R25|
|[Stop Overvaluing Multi-Agent Debate -- We Must Rethink Evaluation and Embrace Model Heterogeneity](https://arxiv.org/abs/2502.08788)|—|—|R33|
|[Beyond Symmetric Agents: Cognitive Diversity and Multi-Agent Debate in Small Language Models](https://arxiv.org/abs/2609.35875)|—|—|R39|
|[LLM Agents for Deliberative Collaboration: A Study on Joint Decision Making Under Partial Observability](https://arxiv.org/abs/2607.06157)|—|—|R60|
|[Does Multi-Agent Debate Beat Sampling? Correction, Dependence and Measurement Error](https://arxiv.org/abs/2612.04570)|—|—|R67|
|[When and Why Does Multi-Agent Debate Fail and Does It Really Underperform?](https://arxiv.org/abs/2510.20963)|—|—|R72|
|[Retaining Truth while Correcting Errors: Pareto-Frontier Communication Topologies for LLM-Based Multi-Agent Systems](https://arxiv.org/abs/2612.16188)|—|—|R74|
|[Beyond Debate Collapse: Evidential Aggregation in Multi-Agent Debate under Epistemic Uncertainty](https://arxiv.org/abs/2612.15896)|—|—|R75|
|[Improving Multi-Agent Debate with Sparse Communication Topology](https://doi.org/10.18653/v1/2024.findings-emnlp.427)|—|—|R19|
|[Governed Shared Memory for Multi-Agent LLM Systems](https://arxiv.org/abs/2606.24535)|—|—|R20|
|[AsynCodeBench: Benchmarking Collaboration of Asynchronous Multi-Agent Systems in Software Engineering](https://arxiv.org/abs/2609.32662)|—|—|R21|
|[PaperBench: Evaluating AI's Ability to Replicate AI Research](https://arxiv.org/abs/2504.01848)|—|—|R22|
|[CORE-Bench: Fostering the Credibility of Published Research Through a Computational Reproducibility Agent Benchmark](https://arxiv.org/abs/2409.11363)|—|—|R23|
|[ScienceAgentBench: Toward Rigorous Assessment of Language Agents for Data-Driven Scientific Discovery](https://arxiv.org/abs/2410.05080)|—|—|R24|
|[AgentDropout: Dynamic Agent Elimination for Token-Efficient and High-Performance LLM-Based Multi-Agent Collaboration](https://doi.org/10.18653/v1/2025.acl-long.1170)|—|—|R31|
|[Do We Need Complex Topology Control? Distinct-Peer Random Routing Improves Cost-Efficiency in Sparse Multi-Agent Debate](https://arxiv.org/abs/2609.27150)|—|—|R32|
|[SWE-CoWork: Benchmarking Coding Agents as Digital Employees in Organizations](https://arxiv.org/abs/2611.20218)|—|—|R34|
|[Learning to Share, Not to Reason: What Recursive Collective Intelligence Teaches LLM Agent Groups](https://arxiv.org/abs/2612.15369)|—|—|R36|
|[Effective Strategies for Asynchronous Software Engineering Agents](https://arxiv.org/abs/2603.21489)|—|—|R37|
|[OpenCollab: A Multi-Agent Coding Framework with Programmable Collaboration and Controllable Runtime](https://arxiv.org/abs/2609.38345)|—|—|R38|
|[Scaling LLM-Driven Multi-Agent Systems: Design Principles and Architectural Scalability Analysis](https://arxiv.org/abs/2607.27942)|—|—|R40|
|[SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770)|—|—|R50|
|[Collaborative Memory: Multi-User Memory Sharing in LLM Agents with Dynamic Access Control](https://arxiv.org/abs/2505.18279)|—|—|R62|
|[AgentForge: Execution-Grounded Multi-Agent LLM Framework for Autonomous Software Engineering](https://arxiv.org/abs/2604.13120)|—|—|R64|
|[Remember and Reweight: Enhancing Multi-Agent Debate with Experience Memory and Confidence Estimation](https://doi.org/10.18653/2026.findings-emnlp.1753)|—|—|R68|
|[From Debate to Deliberation: Structured Collective Reasoning with Typed Epistemic Acts](https://arxiv.org/abs/2603.11781)|—|—|R73|
|[Who Convinced Whom? Tracing How LLMs Change Their Minds in Multi-Agent Systems](https://arxiv.org/abs/2610.35930)|—|—|R15|
|[LLMs Trust Their Own: Identity-Dependent Conformity in Multi-Agent Systems](https://arxiv.org/abs/2609.33495)|—|—|R27|
|[Understanding Communication Failures in Multi-Agent LLM Systems](https://arxiv.org/abs/2610.32060)|—|—|R28|
|[Understanding Agent Scaling in LLM-Based Multi-Agent Systems via Diversity](https://arxiv.org/abs/2602.03794)|—|—|R30|
|[Towards Understanding Sycophancy in Language Models](https://arxiv.org/abs/2310.13548)|—|—|R57|
|[Exploring Collaboration Mechanisms for LLM Agents: A Social Psychology View](https://doi.org/10.18653/v1/2024.acl-long.782)|—|—|R61|
|[Self- and Other-Labels Induce Bidirectional Bias in LLM Judges](https://doi.org/10.18653/2026.findings-emnlp.1571)|—|—|R63|
|[Not Just RLHF: Why Alignment Alone Won't Fix Multi-Agent Sycophancy](https://arxiv.org/abs/2605.12991)|—|—|R69|
|[Collective Intelligence or Collective Error? Social-Epistemic Dynamics in Diverse Multi-Agent Societies](https://arxiv.org/abs/2611.35547)|—|—|R76|
|[Let's Verify Step by Step](https://arxiv.org/abs/2305.20050)|—|—|R49|
|[DeepSeek-Prover-V2: Advancing Formal Mathematical Reasoning via Reinforcement Learning for Subgoal Decomposition](https://arxiv.org/abs/2504.21801)|—|—|R59|
|[When Debate Helps: Proposal Supply and Verification-Aware Readout in Multi-Agent Reasoning](https://arxiv.org/abs/2610.04686)|—|—|R66|
|[Transactive Memory: A Contemporary Analysis of the Group Mind](https://doi.org/10.1007/978-1-4612-4634-3_9)|—|—|C04|
|[Cognition in the Wild](https://doi.org/10.7551/mitpress/1881.001.0001)|—|—|C05|
|[An Experimental Application of the DELPHI Method to the Use of Experts](https://doi.org/10.1287/mnsc.9.3.458)|—|—|C06|
|[A Theory of Fads, Fashion, Custom, and Cultural Change as Informational Cascades](https://doi.org/10.1086/261849)|—|—|C07|
|Victims of Groupthink: A Psychological Study of Foreign-Policy Decisions and Fiascoes|—|—|C09|
|[Naïve Learning in Social Networks and the Wisdom of Crowds](https://doi.org/10.1257/mic.2.1.112)|—|—|C12|
|[Science as Social Knowledge: Values and Objectivity in Scientific Inquiry](https://doi.org/10.2307/j.ctvx5wbfz)|—|—|C13|
|[Judgment under Uncertainty: Heuristics and Biases](https://doi.org/10.1126/science.185.4157.1124)|—|—|C14|
|[The Difference: How the Power of Diversity Creates Better Groups, Firms, Schools, and Societies – New Edition](https://doi.org/10.1515/9781400830282)|—|—|C16|
|[How intermittent breaks in interaction improve collective intelligence](https://doi.org/10.1073/pnas.1802407115)|—|—|C17|
|[Blackboard Systems, Part One: The Blackboard Model of Problem Solving and the Evolution of Blackboard Architectures](https://doi.org/10.1609/aimag.v7i2.537)|—|—|C18|
