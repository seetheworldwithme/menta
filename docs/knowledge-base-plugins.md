# DSH 知识库插件实现文档（dsh-knowledge-base · knowledge-rag · @lemoncat7/dsh-knowledge）

> 本文记录当前 DeepSeek Harness（DSH，0.2.2-rc.5，profile `desktop`，Windows）中已部署的三套知识库方案的实现细节、配置、验证结果与已知问题。全部内容来自实际安装与实测（2026-12-03），非理论描述。

## 0. 总览

| | dsh-knowledge-base | knowledge-rag（经 MCP 接入） | @lemoncat7/dsh-knowledge |
|---|---|---|---|
| 形态 | DSH 原生插件（Node，含 Web UI） | 独立 Python MCP 服务（无 UI）+ DSH 接入 bundle | DSH 原生插件（Node，含侧栏 Web 控制台） |
| 版本 | 0.1.5（npm，MIT，作者 htcqp802） | 5.2.0（PyPI，MIT，作者 lyonzin） | 2.23.2（npm，MIT，作者 lemoncat7） |
| 定位 | 文档全文检索库 | 向量语义检索库 | 知识管理套件：知识库+笔记+工作日报+日历 |
| 检索方式 | SQLite FTS5 全文检索（trigram 分词 + BM25 相关度） | BM25 + 向量语义混合检索（加权 RRF 融合）+ 交叉编码器重排 | 知识文档 FTS5 + 笔记目录检索；知识按主题成文，随对话自动提取回写 |
| 中文支持 | trigram 免分词，按字匹配 | bge-small-zh-v1.5 中文嵌入模型 | 原生中文项目，文档/工具指引全中文 |
| 文档入口 | 会话视图「知识库」tab（拖拽导入/目录管理） | 文件夹 `C:\Users\61664\knowledge-rag\documents\`（放入自动索引） | 侧栏「知识库」控制台；笔记区拖拽/上传/Obsidian vault 回流 |
| 数据位置 | `~/.dsh/knowledge-base/kb.sqlite` | `C:\Users\61664\knowledge-rag\data\`（ChromaDB + SQLite FTS5） | `~/.dsh/knowledge/`（knowledge.sqlite + notes/） |
| 外部依赖 | 无（pdfjs-dist 随包分发） | Python 3.13 venv（chromadb、fastembed、onnxruntime、pymupdf 等） | 无（依赖随宿主解析） |
| 互相关系 | **三个库互相独立、互不相通** | 同左 | 同左 |

```
┌─ dsh-knowledge-base ──────────────┐      ┌─ knowledge-rag ─────────────────────────┐
│ 会话「知识库」tab (Client UI)      │      │ documents\ 文件夹 (watcher 10s 防抖)     │
│   ↓ 拖拽导入                       │      │   ↓ 解析→切块→嵌入→ChromaDB              │
│ /api/kb/* (Web 端点, Host)         │      │ search_knowledge 等 13 个 MCP 工具       │
│   ↓ 解析(pdfjs)→切块→入库           │      │   ↑ stdio: venv python -m mcp_server    │
│ kb.sqlite + kb_fts (FTS5/BM25)     │      │   ┌──────────────────────────────┐      │
│   ↑ FTS5 MATCH / LIKE 回退          │      │   │ @local/knowledge-rag-mcp     │      │
│ kb_query/kb_import/... (Agent 工具) │      │   │ cordis.patch.yml → dsh-mcp-client │  │
└───────────────────────────────────┘      │   └──────────────────────────────┘      │
                                           └─────────────────────────────────────────┘
```

---

## 1. dsh-knowledge-base

### 1.1 基本信息与安装

- npm 包：[`dsh-knowledge-base`](https://www.npmjs.com/package/dsh-knowledge-base)@0.1.5，MIT
- 运行时要求：Node ≥ 22.5（使用内置 `node:sqlite`）；依赖仅 `pdfjs-dist`（PDF 解析，随包分发，零系统依赖）
- 本机安装方式：`plugin_manager install_bundle`（等价 `dsh plugin --profile web add dsh-knowledge-base`），安装结果 `application: applied`
- 落盘位置：`C:\Users\61664\.dsh\profiles\desktop\node_modules\dsh-knowledge-base\`
- UI 入口：会话视图顶部「知识库」tab

### 1.2 架构：一个 npm 包，三个插件行

```
dsh-knowledge-base
├── Host 半部 (lib/index.js)      Agent 工具：kb_query / kb_import / kb_list / kb_update / kb_delete
├── Web 半部 (lib/web.js)         /api/kb/* 端点（仅在 web 组合中挂载）
└── Client 半部 (lib/client.js)   会话视图「知识库」tab：拖拽导入、目录树、检索、AI 整理
```

`package.json` 声明 `dsh.bundle.patch: ./cordis.patch.yml`；Client inject：`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-runtime`、`@deepseek-ai/dsh-client-ui-conversation`（platform: web）。

### 1.3 数据模型

存储于 `$DSH_HOME/knowledge-base/kb.sqlite`（本机 `C:\Users\61664\.dsh\knowledge-base\kb.sqlite`）：

| 表 | 结构/作用 |
|---|---|
| `kb` | `id, category, name, summary, payload, tags, source, updated_at`；一条 = 一个切块后的条目 |
| `kb_fts` | FTS5 外部内容表，**trigram tokenizer**（中文按 3 字滑窗切分，免分词），BM25 相关度排序 |
| `meta` | 动态分类（目录）持久化 |

- 分类即目录：默认不预置分类，未指定归入「未分类」；可在 UI「新建目录」运行时创建（持久化到 meta）
- 同名文件重新导入 = **覆盖更新**（按 `source` 匹配），不会重复堆积

### 1.4 导入与切块

- 支持格式：`md / txt / json / yml / docx / pdf`，无大小限制；PDF 用内置 pdfjs-dist 解析
- 切块策略：按标题/段落切块，大文档拆成多条；相邻小块自动合并，减少碎片
- 上传走 base64 JSON（`POST /api/kb/import`），临时文件放 `$DSH_HOME/knowledge-base/inbox/`，导入后自动清理

### 1.5 检索实现

- `kb_query` / `GET /api/kb/search?q=` 在**名称/摘要/内容/标签**上做 FTS5 MATCH（BM25 排序）
- 短词（trigram 需要 ≥3 字符）或查询异常时**自动回退 LIKE**，所以两字词（如"发票"）也能搜
- 实测（对导入的报销单 PDF）：

| 查询词 | 结果 | 说明 |
|---|---|---|
| `报销单` | ✅ 命中 1 条 | |
| `发票金额` | ✅ 命中 1 条 | |
| `徐子跃` | ❌ 0 条 | 该 PDF 文本层是**康熙部首兼容字符**（"⼦" U+2F47 ≠ "子"），精确字面失配；属 PDF 提取问题，非插件缺陷 |
| payload `LIKE '%983.10%'` | ❌ | 合计金额 983.10 在文件名与表单图片区，payload 正文没有该串 |

### 1.6 Agent 工具（模型可直接调用）

| 工具 | 用途 | 要点 |
|---|---|---|
| `kb_import` | 导入本机文件入库 | 支持 md/txt/json/yml/docx/pdf；按标题/段落自动切块；可选 `category`、`tags`；同名文件 = 覆盖更新 |
| `kb_query` | 关键词检索 | 匹配名称/摘要/内容/标签；可按 `category` 过滤；返回条目 id/分类/名称/摘要/来源/更新时间 |
| `kb_list` | 列出条目 | 可按分类过滤，返回 id/分类/名称/来源/更新时间 |
| `kb_update` | 修改分类与标签 | 按条目 `id` 操作（导入后分类不当时使用） |
| `kb_delete` | 删除条目 | 按条目 `id` 操作 |

### 1.7 Web API（供 UI 与第三方集成）

| Method | Path | 用途 |
|---|---|---|
| POST | `/api/kb/import` | 上传文件（base64 JSON）→ 解析切块入库 |
| GET | `/api/kb/list` | 列出条目与分类 |
| GET | `/api/kb/search?q=` | 全文检索（FTS5 + BM25） |
| POST | `/api/kb/update` | 修改条目分类/标签 |
| POST | `/api/kb/create-category` / `rename-category` / `delete-category` | 目录管理 |
| POST | `/api/kb/move-file` / `rename-file` / `delete-file` / `delete-entry` | 文件/条目管理 |

### 1.8 已知问题与观察

- **无 OCR**：扫描件/图片型 PDF 的图像内容不可检索（合计金额 983.10 来自文件名与表单文字层，4 张票据图片明细检索不到）
- PDF 文本层的部首兼容字符会导致部分字面检索 miss（见 1.5 实测）
- 版本 0.1.x，单人维护（2026-08-16 后未再发版）；安装时 pnpm 报 peer 依赖 warning，不影响运行
- UI 的「AI 整理」按钮：对未分类文件自动建议分类/文件名/标签，确认后应用（README 路线图中"导入端点直连 ctx.llm 结构化分类"仍为未勾选项，建议动作由对话模型生成）

---

## 2. knowledge-rag（向量 RAG，经 MCP 接入 DSH）

### 2.1 基本信息

- PyPI 包：[`knowledge-rag`](https://pypi.org/project/knowledge-rag/)@5.2.0，MIT，要求 Python ≥ 3.11（本机 3.13.14）
- 定位：本地 RAG MCP 服务器——混合检索（BM25 + 向量）+ 交叉编码器重排默认全开；**单 Python 进程内嵌 ChromaDB + FastEmbed ONNX，无 Docker、无数据库服务、无 API key**；模型缓存后检索离线可用
- 35 种格式解析器（默认启用 33 种）：MD（按 `##`/`###` 分节）、TXT（1000 字符窗口/200 重叠）、PDF（PyMuPDF，无 OCR）、DOCX（python-docx）、XLSX（openpyxl）、PPTX（python-pptx）、IPYNB、JSON、CSV、XML、YAML、以及 20 余种代码/基础设施格式（解析出函数/类/导入等元数据）
- **无任何 UI**：只有模型工具；文档入口是 `documents/` 文件夹

### 2.2 本机部署布局

```
C:\Users\61664\knowledge-rag\
├── venv\                       Python 3.13 虚拟环境（knowledge-rag 5.2.0 及全部依赖）
├── config.yaml                 主配置（见 2.3）
├── documents\                  文档入口：放入/修改文件，watcher 10s 防抖后自动重建索引
│   └── smoke-test.md           冒烟测试文档
├── data\                       ChromaDB 向量库 + SQLite FTS5 词法索引 + index_metadata.json
└── models_cache\               FastEmbed 模型缓存（bge-small-zh-v1.5、ms-marco-MiniLM-L-6-v2）
```

### 2.3 config.yaml（全文，已按中文语料调优）

```yaml
paths:
  documents_dir: "./documents"
  data_dir: "./data"
  models_cache_dir: "./models_cache"
models:
  embedding:
    profile: "custom"
    model: "BAAI/bge-small-zh-v1.5"   # 中文优化嵌入模型（默认 bge-small-en-v1.5 偏英文）
    dimensions: 512
    gpu: "auto"                        # 有 NVIDIA CUDA 自动用，否则回退 CPU
  reranker:
    enabled: true
    model: "Xenova/ms-marco-MiniLM-L-6-v2"
search:
  default_results: 5
  max_results: 100
server:
  transport: "stdio"                   # DSH 每会话拉起一个进程
  host: "127.0.0.1"
  port: 8179
```

要点：
- 换嵌入模型（如换 `intfloat/multilingual-e5-large` 多语言档）需要**全量重建索引**（`reindex_documents` force/full_rebuild）
- 官方预设 `general / multilingual / developer / research / cybersecurity` 可直接拷贝为 config.yaml；预设会限定文件类型（general/multilingual 仅 md/txt/pdf/docx），本配置为"全格式 + 中文模型"的定制组合
- 数据目录**不要**放在 OneDrive/网盘同步文件夹（ChromaDB HNSW 内存映射与同步争抢会损坏索引；检测到云同步路径会拒绝启动，exit 78）

### 2.4 检索管线

```
ingest:  documents/ → 按格式解析 → 切块(md按节/其余1000+200) → SHA-256 去重 → FastEmbed 嵌入 → ChromaDB
watch:   运行中监听文件变化，10s 无新变更后重建；全量重建走 staging 集合，校验后原子切换
search:  search_knowledge
           → 查询缓存(LRU 100, 5min TTL，写索引即失效)
           → BM25(倒排索引) + 向量检索(FastEmbed ONNX)
           → 加权倒数排名融合 RRF（hybrid_alpha=0.3，偏关键词）
           → 交叉编码器重排(ms-marco-MiniLM-L-6-v2)
           → 返回 文件路径/块号/片段/得分
```

### 2.5 MCP 工具清单（13 个）

| 工具 | 用途 |
|---|---|
| `search_knowledge` | 主检索：关键词+语义混合，支持 category/folder 过滤、min_score、snippet_mode 等 |
| `get_document` / `search_similar` | 取全文 / 按参考文档找相似 |
| `add_document` / `add_from_url` / `update_document` / `remove_document` | 内容导入（文本/URL）、更新、移除 |
| `reindex_documents` / `get_reindex_status` | 增量/强制/全量重建索引，后台进度查询 |
| `list_documents` / `list_categories` / `get_index_stats` / `evaluate_retrieval` | 清单、分类统计、健康指标（模型名/缓存命中率/自召回探针）、检索质量评测(MRR@5) |

在 DSH 中工具名为 `mcp__knowledge-rag__<tool>`（如 `mcp__knowledge-rag__search_knowledge`）。

### 2.6 DSH 接入 bundle：@local/knowledge-rag-mcp

源码目录（工作区，直连安装，改完重启/重载即生效）：
`C:\Users\61664\Documents\deepseek-harness\default-workspace\knowledge-rag-mcp\`

```
knowledge-rag-mcp/
├── package.json         name: @local/knowledge-rag-mcp；dsh.bundle.patch → ./cordis.patch.yml
├── cordis.patch.yml     插入 @deepseek-ai/dsh-mcp-client 配置行（见下）
├── locale/zh.json       中文标题/描述（插件页显示）
├── locale/en.json       英文
├── docs/DETAIL.md       插件详情页（引用 preview.svg）
├── docs/preview.svg     详情配图
└── icon.svg             插件图标
```

`cordis.patch.yml` 全文：

```yaml
- insert:
    - id: knowledge-rag-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: knowledge-rag
        transport: stdio
        command: 'C:/Users/61664/knowledge-rag/venv/Scripts/python.exe'
        args: ['-m', 'mcp_server.server']
        env:
          KNOWLEDGE_RAG_DIR: 'C:/Users/61664/knowledge-rag'
          HF_ENDPOINT: 'https://hf-mirror.com'
        failOnStartupError: true
```

`@deepseek-ai/dsh-mcp-client` 关键配置字段（完整表见其 README）：

| 字段 | 说明 |
|---|---|
| `serverName` | 工具命名空间，`[A-Za-z0-9_-]{1,32}`；决定 `mcp__knowledge-rag__*` 前缀 |
| `transport` | `stdio`（本机进程，每客户端一个）或 `streamable-http`（共享服务） |
| `command`/`args`/`env`/`cwd` | stdio 启动命令；`env` 合并在"已清洗的父环境"之上（KEY/PASSWORD/SECRET/TOKEN、DSH_* 会被清洗） |
| `failOnStartupError` | true = 初始连接/工具同步失败则拒绝激活该插件行（默认 false：宿主照常启动，仅记错误） |
| `toolCallTimeoutMs` | 单次工具调用超时，默认 60000 |
| `reconnect.*` | 断线自动重连（500ms 起指数退避，上限 30s，连续 10 次失败后放弃） |

**为什么带 `HF_ENDPOINT=https://hf-mirror.com`**：首次使用需从 HuggingFace 下载嵌入/重排模型（本组合约 180MB），国内直连不稳定，走 hf-mirror 镜像；模型已缓存进 `models_cache\`，后续离线可用。

### 2.7 传输模式与单实例约束

- `stdio`（当前用法）：DSH 按需拉起进程，一个客户端独占一个进程
- `streamable-http`/`sse`：多客户端共享一个索引与一次模型加载（`python -m mcp_server.server --transport streamable-http`，默认 `127.0.0.1:8179`，`/health` `/readyz` 健康检查，可选 Bearer 认证）
- **每个 data_dir 只允许一个写入者**：第二个进程会拒答所有工具（HTTP 模式直接退出）；因此调试用的临时 HTTP 服务必须先停掉，DSH 的 stdio 实例才能接管

### 2.8 验证记录（2026-12-03）

1. `pip install knowledge-rag` → venv 安装成功（exit 0）
2. HTTP 冒烟：`--transport streamable-http` 启动，`/health` 14 秒内 `status=ok, index=ready`，`/readyz` 200
3. documents\ 放入中文测试文档 → watcher 自动索引
4. MCP JSON-RPC `tools/call search_knowledge`，中文查询「青鸾协议的心跳间隔是多少」→ 精确命中该片段：`score 1.0`，`search_method: semantic`，`reranker_score 8.65`（bge-small-zh-v1.5 生效）
5. 安装 bundle 至 profile → `application: applied`，无警告

---

## 3. @lemoncat7/dsh-knowledge（知识库+笔记+工作日报统一套件）

### 3.1 基本信息与安装

- npm 包：[`@lemoncat7/dsh-knowledge`](https://www.npmjs.com/package/@lemoncat7/dsh-knowledge)@2.23.2，MIT，作者 lemoncat7；要求 Node ≥ 24.9（DSH 内置 Node 24 满足）
- 不按 DSH 版本号限制安装，按实际接口验证兼容（`docs/host-compatibility-policy.md`），包内带 dsh 0.2.2-rc.1/rc.2 兼容性记录——对 0.2.2-rc.5 友好
- 安装：`plugin_manager install_bundle` → `application: applied`，无警告；**热加载生效，无需重启**（当前会话实测工具已可用）
- 数据位置：`~/.dsh/knowledge/knowledge.sqlite`（知识库）；笔记另存 `~/.dsh/knowledge/notes/notes.sqlite` + `notes/objects/`，与知识库物理分离

### 3.2 默认配置（cordis.patch.yml 摘录）

```yaml
- insert:
    - id: knowledge
      name: '@lemoncat7/dsh-knowledge'
      config:
        backend: local                       # 本地 SQLite；可换远程中央知识服务
        databasePath: !!js dshHomePath('knowledge/knowledge.sqlite')
        connectionPath: !!js dshHomePath('knowledge/connection.json')
        exposeApi: false
        exposeWeb: true                      # 侧栏 Web 控制台
        extractionEnabled: true              # 回答后自动提取知识（后台独立模型调用）
```

### 3.3 架构特点：统一工具入口

会话只暴露**一个 `knowledge` 工具**（本机实测 22 项操作，README 写 19 项为旧数），按需发现参数后执行，不与其它插件撞名：

| 模块 | 操作 |
|---|---|
| 知识库 | `knowledge_base_search / knowledge_search / knowledge_read / knowledge_document_status / knowledge_record_incident / knowledge_document_groups / knowledge_document_group_assign / knowledge_base_create / knowledge_base_update` |
| 笔记 | `knowledge_note_list / _search / _read / _create / _update / _preview / _confirm / _move / _delete / _references` |
| 工作日报 | `knowledge_worklog_list / knowledge_worklog_read`（按日采集/整理/导出，默认每天 23:30 保底整理，可关） |
| 工作日历 | `knowledge_calendar`（每日目标/日程/提醒，可导出 .ics，支持 iCloud CalDAV 双向同步） |

- 挂载与权限：侧栏「知识库」创建知识库 →「项目与会话挂载」选择作用域与写入模式（如 `recall, write:audit` = 可召回、回写需审核）；**未挂载不召回不回写**
- 新建笔记/目录与批量创建免确认；修改/删除需确认（before/after 预览 + 逐条确认）

### 3.4 文件导入：分两层

**笔记工作区（支持文件导入）**：
- 目录列表、嵌套目录、目录空白处均可**拖放**；网页上传单文件上限 64 MiB
- 可编辑文本：`.md / .markdown / .txt / JSON / YAML / CSV / 代码 / 配置文件`（保留 ID、类型、版本历史）
- 图片 / PDF 可上传并就地浏览；二进制附件不参与目录扫描回流，需网页导入
- **Obsidian vault 回流**：「同步与本地文件」显示 vault 目录，可用 Obsidian 打开；外部新建/修改的 Markdown（含嵌套目录）经监听 + 5~30s 兜底扫描自动导入，带指纹去重、冲突保护、外部删除进回收站
- 支持从其它 DSH 实例的分享链接导入文档或完整目录（带 SSRF 防护）

**知识库本体（不是"传 PDF"模型）**：
- 每个主题一篇真实 Markdown 文档，**文件系统是内容真源**（SQLite 存注册/索引/版本/写入任务）；外部编辑走 CAS+冲突检测回流
- 条目来源：① 对话回答后后台自动提取 → 审核队列 → 确认入库；② 对话点名记录（工具确认流程）；③ UI 手动编辑
- **笔记与知识库隔离**：笔记正文不进 FTS、不参与自动召回与回写；知识文档通过「关联笔记」栏以结构化关系引用笔记/文件（不嵌入正文语法）

### 3.5 验证记录（2026-12-03）

- 安装 applied、无警告；当前会话热加载后 `knowledge` 工具 22 项操作实测可列出（action=list）
- 侧栏「知识库」入口可用，测试库已按 `recall, write:audit` 挂载

## 4. 选型与配合

| 场景 | 建议 |
|---|---|
| 日常文档问答、要界面管理 | dsh-knowledge-base（拖拽导入，FTS5 够用） |
| 文档量大 / 换种说法问也能搜到 / 跨语言 | knowledge-rag（向量语义 + 重排明显更准） |
| 把文档**消化成结构化知识**（版本历史、审核、会话自动召回） | @lemoncat7/dsh-knowledge（挂载后对话提取回写） |
| 笔记 / 原始资料 / Obsidian 笔记本 / 工作日报与日历 | @lemoncat7/dsh-knowledge 笔记与工作记录 |
| 票据/扫描件图片内容 | 三者都不行（无 OCR）；需先 OCR 或人工读图 |

- 三个库**互相独立**：同一份重要文档建议按需多处放置（UI 拖入一次 + 复制一份到 `documents\` + 挂载后对话提取）
- 对话里 agent 三套工具都在手：`kb_query`（dsh-knowledge-base）、`knowledge`（lemoncat7 统一入口）、`mcp__knowledge-rag__search_knowledge`（向量库），可点名指定

## 5. 运维备忘

| 事项 | 位置/命令 |
|---|---|
| bundle 装卸 | 「插件」页，或 `plugin_manager`（install/remove_bundle）；装卸后**重启 DSH** 生效 |
| dsh-knowledge-base 数据 | `C:\Users\61664\.dsh\knowledge-base\kb.sqlite`（可直接 SQLite 备份） |
| knowledge-rag 数据/模型 | `C:\Users\61664\knowledge-rag\{data,models_cache}`；整目录可拷贝迁移 |
| @lemoncat7/dsh-knowledge 数据 | `C:\Users\61664\.dsh\knowledge\`（knowledge.sqlite + notes/；卸载 bundle 不删数据） |
| knowledge-rag 手动运行/调试 | `$env:KNOWLEDGE_RAG_DIR='C:\Users\61664\knowledge-rag'; & .\venv\Scripts\python.exe -m mcp_server.server --transport streamable-http` → `curl http://127.0.0.1:8179/health`（调试完必须停掉，释放单实例锁） |
| 插件管理器操作日志 | `C:\Users\61664\.dsh\profiles\desktop\.plugin-manager\logs\` |
| 卸载残留 | 两者数据目录独立于插件，卸载 bundle 不会删数据；确认不要后手动删目录 |

## 6. 参考

- dsh-knowledge-base: https://www.npmjs.com/package/dsh-knowledge-base （README 含 Web API 与架构）
- knowledge-rag: https://pypi.org/project/knowledge-rag/ （含架构图、配置手册、性能审计、单实例说明）
- @lemoncat7/dsh-knowledge: https://www.npmjs.com/package/@lemoncat7/dsh-knowledge （最全文档在包内 `docs/usage.md`，另有 architecture、note-workspace-sync、work-calendar 等）
- @deepseek-ai/dsh-mcp-client（DSH 内置，配置字段权威来源）：安装目录 `node_modules/@deepseek-ai/dsh-mcp-client/README.md`
- DSH 插件机制：`dsh-doc` skill（`references/plugin-development.md`、`references/mcp-bundle.md`）
