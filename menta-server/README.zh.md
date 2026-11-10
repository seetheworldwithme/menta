# Menta 团队服务

独立运行的 Node.js + SQLite 服务，提供中文管理台和 Menta Desktop 团队连接。一个部署对应一个组织，用户组用于部门、项目与资源授权。服务不会使用 DeepSeek 官方账户作为团队身份。

## 本机启动

在仓库根目录使用 Node.js 22.19+（22 系列）或 24+、Corepack 和 Yarn 4.18.0：

~~~sh
corepack yarn install --immutable
cp menta-server/.env.example menta-server/.env
# 编辑 .env，填写主密钥、管理员用户名和至少 12 位的初始密码
# 主密钥使用 openssl rand -hex 32 生成
corepack yarn team:build
corepack yarn team:start
~~~

默认地址为 http://127.0.0.1:4317 。初始管理员只会在空数据库上创建，已有数据不会被启动配置覆盖。首次启动后，从 .env 中删除 MENTA_ADMIN_PASSWORD；日常重启不再需要它。没有预置账号或默认口令。

team:dev 重载服务端；yarn workspace menta-server admin:dev 开启前端开发服务。使用开发端口 4318 时，将 MENTA_PUBLIC_URL 设为 http://127.0.0.1:4318，以匹配同源校验。

## 接入桌面端

Menta Beta 是唯一桌面产品，默认账户入口为“登录团队”。填写服务地址、用户名和密码后，从头像菜单的“团队资源”或设置中的“团队账户”查看授权资源、安装插件和查看采集策略。

团队安装可在启动 Desktop 的环境中固定服务地址：

~~~text
MENTA_SERVER_URL=https://menta.company.example
~~~

未登录团队时，用户可以使用个人配置的 API Key、模型和本地功能，也可以安装个人插件；这些操作不依赖团队服务器。团队插件、技能、MCP 和共享模型需要登录并获得授权。团队策略仅在已登录期间生效：退出或登录失效后恢复个人使用，停止新的会话/记忆采集并撤下团队资源；网络故障不会绕过仍然有效的团队登录策略。此前按团队策略停用的个人插件可在退出后手动重新启用。

MENTA_SERVER_URL 固定服务器。首次成功登录会为当前 Profile 保留团队地址绑定；退出登录不清除该地址。旧版 MENTA_TEAM_REQUIRED=1 仅兼容地址绑定标记，不再要求个人功能先登录。服务地址和登录凭证保存在 Profile 的 .menta-team/account.json（私有文件），凭证不会下发给 Renderer。切换绑定服务时，先停止 Desktop、备份该文件并撤销原服务端会话，再移除该文件及启动环境中的固定地址配置。

团队模型支持 OpenAI Chat Completions 和 Anthropic Messages 的文本、思考增量、工具调用与流式响应；Messages 的原生思考签名会保留，用于同一模型路由的工具对话。此通道不声明图像、音频或 Responses API 支持。后台提供 DeepSeek、智谱、千问、Kimi、MiniMax、OpenAI、Anthropic 和自定义厂商预设，可修改基础地址与 Bearer/x-api-key 认证方式。

“从 API 获取模型”由服务端读取模型目录，支持 OpenAI 列表、Anthropic 分页和千问业务空间模型目录；没有列表接口的服务可以手动填写模型 ID。获取列表不调用推理接口，也不会自动授权资源。同一配置可多选模型；每个模型分别保存 ID、上下文与输出上限，再统一设置资源授权。新选择的模型优先读取目录中的容量元数据，未提供时默认 128,000 上下文 / 32,000 最大输出 Token，可按服务实际限制调整。刷新目录不会覆盖已保存的手动容量；可通过“应用 API 容量”显式更新。客户端按供应商显示名称分组，先选择供应商，再按真实模型 ID 逐项选择；团队模型使用蓝色团队图标，包括选中后的输入栏。旧配置默认使用 OpenAI 格式和原“团队模型”分组。

## 管理功能

- **成员**：创建、编辑、停用，所有者/管理员/审计员/成员四类角色，用户组，密码重置，撤销全部登录。初始/重置密码需由成员修改后才能使用资源。必须保留至少一名启用的所有者。
- **团队插件**：资源 CRUD，精确 npm 版本，上传 .tgz（最多 32 MiB，展开最多 128 MiB），校验包名、版本、DSH bundle 声明与安全路径。成员经授权下载；Desktop 校验 SHA-256 后通过官方插件管理器安装。原有兼容性和构建脚本审批仍由官方管理器负责。更新需要管理员上传新包、成员明确执行更新，不在启动时热更新可执行插件。
- **Skills**：维护标识、说明和 Markdown 内容；Desktop 以 team- 前缀注册虚拟 Skill，并在加载内容时重新检查授权。当前以单个 Markdown 为分发单位，附属脚本/素材请打包为团队插件。
- **MCP**：共享 Streamable HTTP 服务，支持需要 Bearer 凭证的远程端点，代理隔离用户的 MCP 会话。当前不在服务端执行管理员上传的本地 stdio 命令。
- **模型**：配置基础地址、多个模型 ID、各自上下文与最大输出和凭证；凭证加密保存在服务端。代理仅接受此资源已选模型列表内的 ID，按所选模型限制最大输出；旧会话的资源 ID 路由继续指向原主模型。
- **资源授权**：全体成员、指定用户组、指定成员和排除名单；排除优先。管理资源的权限与使用资源的权限分别检查。
- **策略**：自定义模型、个人插件、会话上传、记忆上传、内容保留期。组织默认 + 用户组 + 成员同时适用：允许权限取交集，采集要求取并集，保留期取最短值。范围规则不能放宽组织限制。
- **审计**：登录、失败登录、配置变更、资源下载、模型/MCP 调用及查看审计内容。会话事件不可覆盖，重复提交幂等；按成员、设备和会话归并成时间线。记忆以内容摘要区分版本。查看和删除审计内容也留痕。管理端支持搜索、分页、详情和当前页/完整轨迹 JSON 导出。

会话采集从团队登录且策略启用后开始，不自动补传加入团队前的历史会话。

成员停用、改密、重置密码或撤销登录立即影响后续服务器请求。资源和策略每 15 秒同步；模型调用前重新同步，MCP/模型/包下载每次均在服务端检查。已经返回的内容、已经下载的文件或已经开始的外部请求不能被远程“收回”。

## 数据与运行

数据库默认在 menta-server/data/menta.sqlite，使用 WAL、外键、参数化 SQL 和显式迁移版本。包文件也保存在数据库中，备份不会遗漏安装包。

~~~sh
corepack yarn team:backup /absolute/path/menta-backup.sqlite
~~~

备份必须连同 MENTA_MASTER_KEY 分开安全保管。恢复时停止服务，将备份复制至配置的数据库路径，再以原主密钥启动。错误的主密钥会拒绝启动。更换密钥需要显式解密重加密，不能直接替换环境变量。

- 浏览器使用 HttpOnly、SameSite=Strict Cookie 和会话 CSRF Token；外部部署使用 Secure Cookie
- Desktop 使用服务端可撤销、数据库仅存摘要的 Bearer 会话；7 天绝对有效期。管理浏览器有效期 12 小时
- 密码采用随机盐 scrypt；模型和 MCP 密钥采用带资源 ID 认证数据的 AES-256-GCM
- 登录限速按源 IP 和账户分别计数。反向代理不会默认信任用户可伪造的转发头
- 内容采集先经过常见凭证字段与 Token 脱敏；它不是完整 DLP，提示词中自由格式的敏感内容仍可能出现在审计记录中
- Desktop 审计事件先写私有持久队列，成功上传后删除；队列按服务地址、成员和设备归属重试。最大 64 MiB，无法落盘时拒绝后续受管模型调用并展示错误
- 会话/记忆按策略过期；启动、每小时维护及读取时清理。操作审计不随内容保留期删除
- 审计记录使用前序摘要链，可检测记录被修改或链中间缺失；它不能抵抗掌握数据库写权限者重写整条链。监管级不可抵赖需要外部 WORM/签名锚定
- 后台页面加载失败、权限不足和保存冲突都有反馈；管理员编辑资源使用修订号防止覆盖并发修改

## 部署

远程登录必须配置 HTTPS 的 MENTA_PUBLIC_URL。将服务置于 TLS 反向代理后，绑定专用内网地址。通过 MENTA_UPSTREAM_ORIGINS 将模型/MCP 出站范围限定为批准的源地址（逗号分隔）；如确需内网 HTTP，再设置 MENTA_ALLOW_HTTP_UPSTREAM=1。不向浏览器开放跨源 API。

容器构建（从仓库根目录）：

~~~sh
docker build -f menta-server/Dockerfile -t menta-team .
docker run --env-file /secure/menta.env -e MENTA_HOST=0.0.0.0 -e MENTA_DB=/data/menta.sqlite \
  -v menta-data:/data -p 127.0.0.1:4317:4317 menta-team
~~~

生产环境变量文件需包含 HTTPS 的公开地址和有效主密钥。SQLite 部署为**单写入实例**；不要让多个副本共享 WAL 数据文件。健康检查 /healthz 仅报告进程可响应，不验证上游模型服务。

Desktop 是运行在成员设备上的可扩展软件。此实现控制 Menta 内的身份、资源代理和公开调用路径，不是操作系统级防篡改、网络隔离或 DLP。拥有本地管理员权限、可修改 Profile/代码或自行运行程序的人员，需要配合 MDM、应用签名、网络出口控制和设备权限治理。不得把 UI 开关等同于设备级安全边界。

## PostgreSQL 迁移边界

业务实体使用 UUID、ISO 时间与显式外键；SQL 集中在服务/存储层，不使用 SQLite JSON 查询或隐式 rowid。当前仅实现 SQLite 驱动，不声称已经支持 PostgreSQL。

迁移时需要实现异步 PostgreSQL 存储执行器与事务边界，将 BLOB 改为 BYTEA、替换 SQLite PRAGMA/在线备份，导入各实体并保留主密钥、ID、审计序号和摘要；重新跑并发写入、权限、幂等、审计链与备份恢复测试。sessions 可在迁移时统一撤销，要求成员重新登录。

## 检查与设计

- corepack yarn team:check：类型检查、真实 HTTP/SQLite 集成测试、管理端生产构建
- corepack yarn workspace dsh-plugin-desktop-beta exec vitest run tests/team.spec.ts：Host 连接、队列、授权和 SSE 转换
- corepack yarn workspace dsh-plugin-desktop-beta verify:team（先 build）：真实上游 Host 登录、插件安装/撤销、共享模型/Skill 与会话采集
- 运行 check:desktop、完整 Beta 检查及根 check 验证产品边界与功能

管理界面以 Menta 的中性灰、细线标识和系统字体为基础。采用 4px 间距体系、240px 级侧栏、对齐表格、单一低饱和蓝色操作强调、可见键盘焦点和会话时间线；没有生成图片或无意义动画。设计过程参考 **unslop by Damir Sokolovsky ([@heydamir](https://x.com/heydamir))，CC BY 4.0**。

## 用户名迁移

版本 3 将已有邮箱身份迁移为不区分大小写的用户名，用户 ID、密码摘要、登录会话、授权和资源配置保持不变。默认取原邮箱前缀，规范化不支持的字符，重名时追加数字后缀；管理员可在用户管理中查看和修改。登录、成员表单和 API 响应不再采集或返回邮箱。既有审计记录保持原样，以维持审计链的完整性。新部署使用 MENTA_ADMIN_USERNAME。用户名为 3–32 位字母、数字、点、下划线或短横线，并以字母或数字开头。

厂商地址参考（2026-11-10 核对）：[DeepSeek](https://api-docs.deepseek.com/api/create-message/)、[智谱](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)、[千问](https://help.aliyun.com/zh/model-studio/anthropic-api-messages)、[千问模型目录](https://help.aliyun.com/zh/model-studio/list-models)、[Kimi](https://platform.kimi.ai/docs/api/messages)、[MiniMax](https://platform.minimax.cn/docs/api-reference/text-anthropic-api)。不同地域与订阅套餐的地址可能不同，请按实际账户修改预设。

容量元数据参考：[DeepSeek 模型目录](https://api-docs.deepseek.com/api/list-models/)。
