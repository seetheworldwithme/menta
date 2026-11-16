# Menta 探索工作台

`menta-plugin-exploration` 是使用 TypeScript 实现的 Menta Host / Client 插件，通过 Menta Agent、Session、工具、审批与领域存储接口实现任务探索。插件使用原生探索图和规划、执行角色，不引入独立 Go 运行时或 PostgreSQL，也不实现流量录制。

当前目标运行时为仓库 Beta 通道固定的 `0.2.2-rc.1`。尚未声明 Stable `0.2.1-rc.3` 的兼容性。插件以独立 bundle 装配，不替换官方前端或修改上游子模块。

## 构建与检查

在仓库根目录使用 Node `^22.19.0 || >=24.0.0` 和 Corepack Yarn 4.18.0：

```sh
corepack yarn install --immutable
corepack yarn check:exploration
```

检查包含独立 Host / Client 类型检查、领域与调度测试、真实 Menta 运行时集成测试及 Host / Client 构建。打包后还会将 tarball 安装到临时 Profile，使用真实 Web / PTC 预设运行两个目标、两个 Worker 和只读问答，核对作用域与资源清理。测试使用确定性模型和本地自有 HTTP fixture，不使用真实 API Key，也不访问外部测试目标。全仓库检查仍使用 `corepack yarn check`。在 Beta 桌面已有构建和 Playwright 浏览器环境时，可执行 `corepack yarn workspace menta-plugin-exploration verify:ui`，使用临时 Profile、自有 HTTP 服务和确定性模型检查固定菜单、自动请求、主侧栏过滤、任务内会话、HTTP 新旧证据预览、Markdown、问答逐步输出和取消，以及窄窗口布局；截图与结果保存到 `output/playwright/menta-workbench/`。

Beta / Next 默认随包提供并启用工作台。独立安装时，通过 Menta 官方插件管理器安装本目录或打包产物，并在目标 Profile 中启用 bundle。不要手工改写正在使用的 Profile 清单。Menta 会将「探索工作台」固定在「插件市场」下方；插件在官方侧栏注册同名入口，沿用现有 ZCode / Menta 主题 token、布局和交互，不创建第二个应用壳。

Host 需要 `agents`、`sessions`、`tools`、`systemPrompt`、`storageDomain`、`agentDefaultModel` 、`sessionPersistence`、`sessionProjections` 和 `sessionProjectionCache` 服务。有界面的 Profile 还需要官方 Connection、locale、layout、renderer、sidebar 和 workspace Client。普通 Web Profile 与 Desktop 都使用官方 Connection 载体；`/api/menta-exploration/action` 精确路由沿用载体的 Host owner 校验。插件不引入私有 Electron IPC。

## 使用

1. 从侧栏「探索工作台」进入。左侧保留任务导航；三步向导依次填写任务说明、执行边界和配置确认，可以选择立即开始或先保存。填写描述、逐行目标、绝对工作目录和可选的 HTTP(S) 网络范围。留空默认允许全部 HTTP(S) 请求，填写后仅访问列出的源。源由协议、主机和端口组成，不包含路径。
2. 开始任务。Planner 通过领域工具创建意图，Worker 在整个插件共享的并发上限内执行并写回事实和发现，随后触发再规划。方向可声明 dependsOn 前置方向，只有它们完成后才派发；每轮最多新增四个方向。每个执行方向绑定独立的 Menta Session，并使用工作区内 `.menta-exploration/<task>/<intent>` 产物目录。规划每轮创建新的 Session，以当前图为依据，历史规划仍可在任务会话中阅读。
3. 「执行进展」集中显示目标进度、Worker 状态、会话入口和提示输入；「任务设置」调整目标和范围；「探索图」选择节点、查看来源与证据。结构化 HTTP 请求默认直接执行，原生工具沿用宿主审批与沙箱策略。规划、执行、摘要和问答记录统一保存在「任务会话」中，点击会话入口在任务内阅读，不切换到普通聊天。
   探索图支持滚轮或触控板捏合缩放、拖动平移、适应窗口和重置为 100%；聚焦画布后可使用方向键平移、加减号缩放、0 适应窗口。任务更新后保留手动调整的视图。工具栏的“全屏查看”将探索图及详情铺满应用内容区，点击“收起视图”或按 Esc 返回；切换时保留手动缩放和平移位置。
   Planner 不再限制累计规划轮数，旧配置 `maxPlannerRounds` 仅保留兼容、不再生效。任务仍可暂停或终止；单次 Agent 会话步数、单轮超时和 Worker 并发配置继续生效。执行失败时显示中文原因、处理建议和原始错误；Agent 失败还包含角色与会话编号，可从错误提示进入任务会话核对。
4. 「资产与证据」管理 URL、覆盖状态和附件，支持证据搜索、HTTP 请求信息/响应头/正文预览、复制、换行及下载；旧证据也可阅读，缺失字段不补造。HTTP 客户端返回的头已规范化，正文可能已解压，不是网络字节级抓包。「发现」关联证据、编辑报告说明和处理复测；「报告」预览并导出当前任务版本。附件使用 Base64 经官方载体传输，保存长度和 SHA-256；发现必须引用本任务已有证据。报告是当前任务版本的文本导出，不把任务执行结束推断为目标没有漏洞。
5. 从发现创建复测，独立记录 `confirmed`、`not-reproduced` 或 `inconclusive` 结果。确定性结果必须提供新增证据，原发现及原证据保留。
6. 在探索图执行冷节点摘要；只有超过配置轮次且没有活跃下游的已结算意图和事实可被摘要。原节点保留；重新变热的节点恢复进入模型上下文。目标、发现、提示不被折叠。
7. 旁路问答使用提交时的任务图快照和当时仍在运行的相关会话摘录，创建独立、没有执行工具的 Menta Session；它不会向主任务注入消息或变更探索图。问题持久化后立即返回受理记录，独立轮询通道展示逐步输出；可单独停止回答，保留部分结果，失败后可以重新提问。提交带幂等 ID，防止网络重试重复创建问题。答案保存快照版本和旁路会话身份。

暂停和取消先持久化新执行版本，再中止并等待当前执行停稳。旧 Worker 的迟到写回被拒绝。Host 重启将遗留运行任务恢复为暂停，旁路请求标记为中断，等待用户显式恢复。取消任务不能直接恢复；完成任务可添加新目标后重新运行。

## 结构和边界

- `src/domain/`：任务聚合、类型校验、图关联、幂等回执、冷热节点及 Menta 领域存储适配。
- `src/runtime/`：确定性调度器、并发准入、执行版本、Menta Agent 句柄及角色工具。
- `src/workbench.ts`：UI 和模型工具共用的应用操作；新增任务范围和上传证据保持 user-only。
- `src/protocol.ts`：Host / Client 共用的请求契约。
- `src/client/`：原生面板、探索图和详情；Markdown 使用官方公开的 `dsh-client-ui-primitives`，其他服务经官方 Client 契约装配。

会话通过现有 `user/message` 的 `menta-exploration` 来源生成 `navigationOwner` 摘要投影。启动时只对已知任务会话补齐缺失的侧栏缓存投影，既有日志保持不变。Menta 对已发布的 `@deepseek-ai/dsh-client-ui-workspace` 使用仓库兼容补丁：有所属面板的会话从普通分组、平铺和搜索列表中排除；不删除或归档会话，也不改变用户已有工作区。会话读取检查任务归属，并分页限制读取数量和单条文本长度。

领域使用 `menta_exploration` 存储单元，每个任务是一条聚合记录，所有状态变更通过 Menta 领域串行更新链。可以路由到现有 JSON 或 SQLite 后端；不把跨记录写入当作多表事务。附件当前在任务记录中保存，单附件上限 1 MiB，适合小型证据；大型证据库不在本版范围内。

Menta 运行时包只列为开发依赖，产物保留外部导入，由正在运行的 Host 提供。同名版本的第二份 `@deepseek-ai/dsh-scope` 也会破坏作用域身份，导致执行器和工具注册落到根作用域，因此安装包不能私带另一套 Menta。

角色在自己的作用域中使用官方 Native 工具执行器；只读摘要和旁路问答的工具集合为空。Planner 只有规划及任务记录读取工具。Worker 的执行能力包括：

- 结构化 HTTP：GET / HEAD / OPTIONS / POST / PUT / PATCH / DELETE，可显式设置认证头、Cookie 和文本/Base64 正文；不自动跟随重定向，不共享 Cookie jar。限制请求、响应与附件大小，保存请求/响应证据，正文预览较短时可用 `menta_read_record` 搜索和分页读取。
- 宿主已有的命令行、文件和浏览器工具：固定允许列表与 `workerNativeTools` 配置取交集，再与实际可见工具取交集。没有安装或被宿主禁用的能力不会被打开。新任务向导明确显示原生工具开关；旧任务缺少此字段时保持关闭，可在任务设置中启用（先暂停当前执行）。将插件配置设为 `[]` 可全局关闭原生工具。原生工具仍走同一 DSH 工具执行、审批与沙箱链；不允许工作台管理、权限修改、子代理或调度管理工具。浏览器使用执行会话身份，显式导航检查任务 origin。
- `menta_capture_tool_result` 从本执行会话的真实已提交工具结果生成证据；不接受模型自行写出的文本作为工具执行证据。

**边界**：origin 硬校验覆盖结构化 HTTP 和浏览器显式导航；不能声称它覆盖任意 shell 命令、浏览器脚本、页面点击后的全部网络请求。后者沿用宿主沙箱与浏览器策略，角色提示同时要求遵守任务范围。需要只使用可执行 origin 硬边界时，关闭任务的原生工具开关，或将 `workerNativeTools` 设为 `[]`。这次改动没有添加代理、流量录制或修改宿主审批。

执行者必须调用 `menta_finish_intent` 提交 done 或 blocked，done 需要本次执行写入结果；缺少结论、受阻或复测不确定均不能自动记为成功。最后一个目标在存在任何未完成方向时不能达成，以避免取消尚未执行的覆盖项。`menta_retry_intent` 可重排受阻、耗尽或旧任务收官时取消的方向，保留会话与历史，每个方向最多执行三次。已有完成任务不被自动重开或重新测试。

每次创建和恢复 Agent 都重新装配独立作用域。旧 Profile 的 `requireNetworkApproval` 字段仍可读取，但不再影响结构化 HTTP 请求。

配置见 `src/index.ts`：原生 Worker 工具允许列表、Worker 并发、最大规划轮次、单次运行时限、Agent 步数、请求时限、响应与附件上限、冷节点轮次和摘要数量、旁路请求时限。模型使用 Menta 当前默认路由，恢复会话保留其持久化模型选择。

## 授权

本插件采用 AGPL-3.0-only，见 `LICENSE`。实现使用 Menta 公共契约，不包含第三方 Go 运行时、执行循环或提示词正文；架构与中文 prompt 的对照说明见 [本轮变更说明](docs/2026-11-09-workbench-review.md)。
