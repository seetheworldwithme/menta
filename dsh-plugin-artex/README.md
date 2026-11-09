# 原生探索插件

`dsh-plugin-artex` 是使用 TypeScript 实现的 DSH Host / Client 插件。它参考 ARTEX 的探索图和角色划分，通过 DSH Agent、Session、工具、审批与领域存储接口实现任务探索。插件不依赖 ARTEX 服务、Norma、Go 二进制或 PostgreSQL，也不实现流量录制。

当前目标运行时为仓库 Beta 通道固定的 `0.2.2-rc.1`。尚未声明 Stable `0.2.1-rc.3` 的兼容性。插件以独立 bundle 装配，不替换官方前端或修改上游子模块。

## 构建与检查

在仓库根目录使用 Node `^22.19.0 || >=24.0.0` 和 Corepack Yarn 4.18.0：

```sh
corepack yarn install --immutable
corepack yarn check:artex
```

检查包含独立 Host / Client 类型检查、领域与调度测试、真实 DSH 运行时集成测试及 Host / Client 构建。打包后还会将 tarball 安装到临时 Profile，使用真实 Web / PTC 预设运行两个目标、两个 Worker 和只读问答，核对作用域与资源清理。测试使用确定性模型和本地自有 HTTP fixture，不使用真实 API Key，也不访问外部测试目标。全仓库检查仍使用 `corepack yarn check`。在 Beta 桌面已有构建和 Playwright 浏览器环境时，可执行 `corepack yarn workspace dsh-plugin-artex verify:ui`，使用临时 Profile、自有 HTTP 服务和确定性模型检查固定菜单、自动请求、主侧栏过滤和任务内会话读取；截图与结果保存到 `output/playwright/artex-workbench/`。

构建后，通过 DSH 官方插件管理器安装本目录或打包产物，并在目标 Profile 中启用 bundle。不要手工改写正在使用的 Profile 清单。OpenMemfit 会将「探索工作台」固定在「插件市场」下方；插件在官方侧栏注册同名入口，沿用现有 ZCode / DSH 主题 token、布局和交互，不创建第二个应用壳。

Host 需要 `agents`、`sessions`、`tools`、`systemPrompt`、`storageDomain`、`agentDefaultModel` 、`sessionPersistence`、`sessionProjections` 和 `sessionProjectionCache` 服务。有界面的 Profile 还需要官方 Connection、locale、layout、renderer、sidebar 和 workspace Client。普通 Web Profile 与 Desktop 都使用官方 Connection 载体；`/api/artex/action` 精确路由沿用载体的 Host owner 校验。插件不引入私有 Electron IPC。

## 使用

1. 从侧栏「探索工作台」进入。左侧保留任务导航；三步向导依次填写任务说明、执行边界和配置确认，可以选择立即开始或先保存。填写描述、逐行目标、绝对工作目录和可选的 HTTP(S) 网络范围。留空默认允许全部 HTTP(S) 请求，填写后仅访问列出的源。源由协议、主机和端口组成，不包含路径。
2. 开始任务。Planner 通过领域工具创建意图，Worker 在整个插件共享的并发上限内执行并写回事实和发现，随后触发再规划。每个意图绑定独立且稳定的 DSH Session。
3. 「执行进展」集中显示目标进度、Worker 状态、会话入口和提示输入；「任务设置」调整目标和范围；「探索图」选择节点、查看来源与证据。网络请求默认直接执行，未填写网络范围时允许全部 HTTP(S) 请求，不再逐次审批。规划、执行、摘要和问答记录统一保存在「任务会话」中，点击会话入口在任务内阅读，不切换到普通聊天。
4. 「资产与证据」管理 URL、覆盖状态和附件；「发现」关联证据、编辑报告说明和处理复测；「报告」预览并导出当前任务版本。附件使用 Base64 经官方载体传输，保存长度和 SHA-256；发现必须引用本任务已有证据。报告是当前任务版本的文本导出，不把任务执行结束推断为目标没有漏洞。
5. 从发现创建复测，独立记录 `confirmed`、`not-reproduced` 或 `inconclusive` 结果。确定性结果必须提供新增证据，原发现及原证据保留。
6. 在探索图执行冷节点摘要；只有超过配置轮次且没有活跃下游的已结算意图和事实可被摘要。原节点保留；重新变热的节点恢复进入模型上下文。目标、发现、提示不被折叠。
7. 旁路问答使用提交时的任务图快照和当时仍在运行的相关会话摘录，创建独立、没有执行工具的 DSH Session；它不会向主任务注入消息或变更探索图。答案保存快照版本和旁路会话身份。

暂停和取消先持久化新执行版本，再中止并等待当前执行停稳。旧 Worker 的迟到写回被拒绝。Host 重启将遗留运行任务恢复为暂停，旁路请求标记为中断，等待用户显式恢复。取消任务不能直接恢复；完成任务可添加新目标后重新运行。

## 结构和边界

- `src/domain/`：任务聚合、类型校验、图关联、幂等回执、冷热节点及 DSH 领域存储适配。
- `src/runtime/`：确定性调度器、并发准入、执行版本、DSH Agent 句柄及角色工具。
- `src/workbench.ts`：UI 和模型工具共用的应用操作；新增任务范围和上传证据保持 user-only。
- `src/protocol.ts`：Host / Client 共用的请求契约。
- `src/client/`：原生面板、探索图和详情；只导入官方 Client 类型，不绑定其私有组件实现。

会话通过现有 `user/message` 的 `artex` 来源生成 `navigationOwner` 摘要投影，历史来源标签也可识别。启动时只对已知任务会话补齐缺失的侧栏缓存投影，既有日志保持不变。OpenMemfit 对已发布的 `dsh-client-ui-workspace` 使用仓库兼容补丁：有所属面板的会话从普通分组、平铺和搜索列表中排除；不删除或归档会话，也不改变用户已有工作区。会话读取检查任务归属，并分页限制读取数量和单条文本长度。

领域使用 `artex_exploration` 存储单元，每个任务是一条聚合记录，所有状态变更通过 DSH 领域串行更新链。可以路由到现有 JSON 或 SQLite 后端；不把跨记录写入当作多表事务。附件当前在任务记录中保存，单附件上限 1 MiB，适合小型证据；大型证据库不在本版范围内。

DSH 运行时包只列为开发依赖，产物保留外部导入，由正在运行的 Host 提供。同名版本的第二份 `dsh-scope` 也会破坏作用域身份，导致执行器和工具注册落到根作用域，因此安装包不能私带另一套 DSH。

角色在自己的作用域中使用官方 Native 工具执行器；只读摘要和旁路问答的工具集合为空。Worker 默认只具有插件自己的事实、发现、复测和HTTP 工具（可选源范围限制）。HTTP 工具支持 GET / HEAD / OPTIONS，返回重定向而不跟随，限制响应正文长度并保存本次调用证据。源范围是该结构化工具的执行边界，不声明覆盖任意 Shell 命令。不会把全局任务管理、权限变更或 Planner 工具授予 Worker。每次创建和恢复 Agent 都重新装配独立作用域。旧 Profile 的 `requireNetworkApproval` 字段仍可读取，但不再影响范围内请求。

配置见 `src/index.ts`：Worker 并发、最大规划轮次、单次运行时限、Agent 步数、请求时限、响应与附件上限、冷节点轮次和摘要数量、旁路请求时限。模型使用 DSH 当前默认路由，恢复会话保留其持久化模型选择。

## 授权

本插件采用 AGPL-3.0-only，见 `LICENSE`。实现使用 DSH 公共契约；没有搬运 ARTEX 的 Go 源码、Norma 执行循环或原提示词正文。图和角色机制的参考来源为用户提供的本地 ARTEX-0.3.15 代码快照。
