# Menta

Menta 是面向个人和团队的 AI Agent 桌面工作台。项目基于 DeepSeek Harness 的运行时与插件体系，集成桌面应用、探索工作台，以及可独立部署的团队管理服务。

中文 · [English](README.en.md)

本仓库为 [cnrstar/menta](https://github.com/cnrstar/menta) 私有开发仓库。当前以 Beta 通道开发和验证新功能；安装包以本仓库实际发布的 [Releases](https://github.com/cnrstar/menta/releases) 为准，也可以从源码构建。

## 当前功能

- **个人工作台**：Agent 会话、项目与工作目录、模型配置、工具和插件。未登录团队时，可以使用自己的模型 API Key、本地功能和个人插件。
- **桌面集成**：原生窗口、托盘、终端、Profile 管理、数据目录选择和故障恢复。Beta / Next 集成内置浏览器与浏览器工具。
- **探索工作台**：以任务为单位规划目标、分派 Worker、保存执行会话，管理探索图、资产、HTTP 证据、发现、复测和报告；支持暂停、恢复与独立问答。当前随 Beta / Next 提供。
- **团队资源**：使用用户名和密码登录独立的 Menta 团队服务，按权限获取团队插件、Skills、远程 MCP 和共享模型。团队身份与 DeepSeek 账号独立。
- **团队管理**：成员、用户组、角色、资源授权、模型与插件策略，以及按策略启用的会话和记忆采集、审计查询与导出。

登录团队后适用团队策略；退出或登录凭证失效后恢复个人使用，并撤下团队资源。团队服务暂时不可达不会绕过仍然有效的登录策略。详细行为见[团队服务手册](menta-server/README.zh.md)。

## 从源码启动

需要 Git、Node.js `^22.19.0` 或 `>=24.0.0`，以及通过 Corepack 使用的 Yarn `4.18.0`。克隆私有仓库需要相应的 GitHub 访问权限。

```sh
git clone --recurse-submodules https://github.com/cnrstar/menta.git
cd menta
corepack yarn install --immutable
corepack yarn dev:beta
```

已有 checkout 先初始化固定的上游子模块：

```sh
git submodule update --init --recursive
```

桌面通道分别启动：

```sh
corepack yarn dev        # Stable
corepack yarn dev:beta   # Beta，当前功能开发通道
corepack yarn dev:next   # Next，实验通道
```

这些命令会打开桌面应用。构建、类型检查、单元测试和 Host / Loader 检查保持无图形界面运行。

根目录的开发、启动、构建和打包流程会通过 `market:prepare` 刷新 `dshmarket`；开发与打包流程还会准备 Agents Anywhere，因此需要网络和对应构建环境。具体脚本以 [package.json](package.json) 为准。

## 团队服务

`menta-server/` 是独立的 Node.js + SQLite 服务，包含中文管理界面。一个部署对应一个组织，用户组可表示部门或项目；个人使用不要求部署此服务。

在仓库根目录完成依赖安装后：

```sh
cp menta-server/.env.example menta-server/.env
# 编辑 .env，填写下述主密钥和管理员配置
corepack yarn team:build
corepack yarn team:start
```

首次启动前配置：

- `MENTA_MASTER_KEY`：32 字节的十六进制密钥，可用 `openssl rand -hex 32` 生成。
- `MENTA_ADMIN_USERNAME`：管理员用户名；3–32 位字母、数字、点、下划线或短横线，以字母或数字开头。
- `MENTA_ADMIN_PASSWORD`：至少 12 个字符的初始密码。完成首次初始化后，从环境文件移除此项。

默认本地管理地址为 `http://127.0.0.1:4317`，没有默认登录密码。远程部署需要配置 HTTPS 的 `MENTA_PUBLIC_URL`。

桌面端在团队账号入口连接服务；也可以通过 `MENTA_SERVER_URL` 固定服务地址。服务端保存模型和 MCP 凭证，桌面端使用受授权的代理接口。

当前团队模型支持 OpenAI Chat Completions 兼容的文本、工具调用和流式响应；团队 MCP 使用远程 Streamable HTTP；Skills 以单个 Markdown 文档分发。SQLite 为单写入实例，PostgreSQL 驱动尚未实现。部署、备份、权限、内容采集和使用边界见[中文手册](menta-server/README.zh.md)与[英文手册](menta-server/README.md)。

## 仓库结构

- [`dsh-plugin-desktop-beta/`](dsh-plugin-desktop-beta/)：Menta Beta，当前产品功能开发与验证入口。
- [`dsh-plugin-desktop/`](dsh-plugin-desktop/)：Menta Stable，桌面 Host / Client 插件、Electron 启动与打包。
- [`dsh-desktop-next/`](dsh-desktop-next/)：Menta Next，独立的实验桌面壳。
- [`menta-plugin-exploration/`](menta-plugin-exploration/)：TypeScript 探索工作台，复用宿主 Agent、工具、审批和存储接口。
- [`menta-server/`](menta-server/)：团队身份、资源授权、模型 / MCP 代理、策略与审计。
- [`deepseek-harness/`](deepseek-harness/)：固定版本的上游 Git 子模块，不在桌面功能分支中修改。
- [`vendor/`](vendor/) 与 [`patches/`](patches/)：锁定的运行时产物、来源记录和桌面兼容补丁。
- [`dsh-community-fabric/`](dsh-community-fabric/) 与 [`dsh-community-market/`](dsh-community-market/)：社区互操作协议与市场设计文档，不作为已完成的独立插件市场运行时。
- [`docs/`](docs/)：用户、架构、插件和维护文档。

产品展示名称为 **Menta**。现有 `dsh-*` 包名、目录名和上游接口标识保留用于依赖与兼容性，不随产品名称直接替换。

## 验证与构建

在仓库根目录执行：

```sh
corepack yarn typecheck               # 类型检查
corepack yarn test                    # 单元与集成测试
corepack yarn check                   # 完整无图形界面检查
corepack yarn check:bilingual-docs     # 双语文档一致性
corepack yarn check:desktop-variants   # 桌面变体一致性
corepack yarn check:exploration        # 探索工作台检查
corepack yarn team:check               # 团队服务检查与管理端构建
corepack yarn build                   # 桌面构建
```

新增桌面功能先在 Beta 开发和验证，再按仓库规则同步共享改动并保留声明的通道差异。Stable、Beta、Next 的运行时版本由 [upstream.json](upstream.json) 分别记录；产品版本以各包的 `package.json` 为准。

打包入口包括 `package:dir:beta`、`dist:mac:beta` 和 `dist:win:beta` 等。源码构建不等同于完成平台验收、签名或公证；各平台要求见对应包的 README 与打包脚本。发布前运行 `corepack yarn aa:prepare-release`，并提交 Market / Agents Anywhere 的版本、产物、来源记录、兼容补丁和锁文件变更。

上游保留自己的 pnpm workspace，相关操作通过根目录的 `upstream:*` 脚本执行。完整开发约定见 [AGENTS.md](AGENTS.md)。

## 文档

- [探索工作台：任务、执行边界、证据与报告](menta-plugin-exploration/README.md)
- [团队服务：运行、管理与部署](menta-server/README.zh.md)
- [Beta 开发说明](dsh-plugin-desktop-beta/README.md)
- [Next 桌面结构与维护说明](dsh-desktop-next/README.zh.md)
- [架构说明](docs/architecture.md)
- [插件开发](docs/plugin-development.md)
- [文档索引](docs/README.md)

## 上游与许可证

Menta 基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 和 [DeepSeek Harness Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop) 继续开发，保留相关提交历史、版权与许可证。Menta 是独立项目，与深度求索不存在隶属、合作、授权或背书关系。

根目录沿用 [MIT License](LICENSE)；探索工作台使用 [AGPL-3.0-only](menta-plugin-exploration/LICENSE)。其他上游和第三方组件遵循各自的许可证与声明，具体以对应目录和包内文件为准。
