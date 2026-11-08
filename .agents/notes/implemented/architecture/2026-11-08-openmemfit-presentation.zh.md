# Agent Note：OpenMemfit 界面与内置功能

状态：已实现，首个预览版

[English](2026-11-08-openmemfit-presentation.md) | 中文

## 产品边界

Beta 是第一个 OpenMemfit 预览版，显示名称为 **OpenMemfit Beta**，应用标识为
`com.megavector.openmemfit.desktop.beta`；Next 同步共享实现，名称为 OpenMemfit Next。
两者分别使用独立的默认数据目录，保留现有 DSH Profile 和其他 OpenMemfit 应用。
Stable 的兼容模式继续使用未修改的官方客户端。固定的 `deepseek-harness` 子模块不变。
原生验收发现的状态问题以 2.0.22-beta.2 交付，便于与首版预览区分。

## 已提供的界面

- 中性浅色与深色界面、OpenMemfit 品牌槽位和原生应用图标。首页使用紧凑的 OpenMemfit
  标识和不限定模型供应商的任务提示，以明确的槽位优先级覆盖内置扩展的大图标。
- 新建任务入口、常驻自动化与插件市场，以及固定版本 Codex UI 扩展提供的项目、
  会话导航和底部设置入口。
- 全窗口设置页，分为基础设置、Agent 能力、数据与统计。外观页提供主题，以及界面、
  正文、代码和终端的独立字号。保留现有 Harness Token 信息。
- 安装包内置 Codex UI、Skills Manager 1.2.35、Archive Manager 1.2.8，即使全新
  Profile 也会一次性选中这些 Bundle。首版预览 Profile 会先备份配置，再通过版本标记
  补齐默认选择。后续启停由官方插件管理器负责，支持即时重载和重启后保留选择；启用的
  插件从安装目录解析。启动时不下载可执行插件，也不从开发者主目录复制插件。

共享 Host 组合由 `dsh-plugin-desktop/src/openmemfit-profile.ts` 负责。各 Desktop
变体分别保留客户端模块，让不同 Cordis 版本使用各自的类型；Beta 和 Next 由变体
校验器检查。界面通过公开槽位和主题服务叠加在官方发布的前端上，不替换其构建资源。

## 产物归属

`vendor/openmemfit/codex-ui.provenance.json` 记录源代码提交、原始源码归档、产品补丁、
打包版本、归档校验和及每个发布文件的哈希。`yarn openmemfit:ui:check` 校验这些内容
以及三个 Desktop 的依赖固定值。源码归档独立保存了 `MichengAI/dsh-codex-ui` 的
`54c9b676a45718b63f0aa6d1b62bd230bd07b2bb` 提交；安装包保留原 Apache-2.0 许可及声明。

修订时，在仓库外解压源码归档，应用 `patches/openmemfit-codex-ui.patch`，按该源码的
锁文件安装 pnpm 依赖并执行其 `build` 脚本。仅打包其 `files` 声明及 package.json，
设置新的 OpenMemfit 产物版本，将产物、来源记录、各 Desktop 依赖固定值和
`yarn.lock` 一起更新。不得改为引用用户 Profile 中可变的文件。构建使用已提交的产物；
目前发布门禁尚不验证从源码重建后的字节完全一致。

预览版明确禁用自动更新，不查询或安装 DSH 上游发行版。启用自动更新前，需要先配置
OpenMemfit 自己的发行服务。

## 验证和后续工作

首个预览版通过完整根目录无界面门禁、Stable/Beta 类型检查、Beta Host/前端冒烟、两种 CPU 架构的主运行时
冒烟、图标资源校验和 Beta/Next 一致性校验。浏览器与打包后应用验证独立于这些检查，
交付记录须分别说明。

已在临时数据目录完成打包后 2.0.22-beta.2 的 macOS 原生验收：打开自动化、桌面设置、
Skills 清单和归档管理；核对版本及上游更新禁用状态；确认深色主题、界面 16px、代码
13px 在完全退出重开及预览版升级后保留。三个内置插件开关均显示启用。归档插件停用后
设置入口即时移除，重启仍保持停用，重新启用后入口恢复。未改动现有账号和会话。
本次验证范围是原生界面和插件生命周期，不包含登录后的模型执行及下列功能差距。

本批不代表已经覆盖 ZCode 的全部功能。Git 分支/Worktree 操作、SSH/WSL/Docker 远程
环境、跨设备同步、用量统计面板，以及更多记忆/IM 集成仍需专项设计和功能验证。
现有 DSH 能力继续保留；未实现的功能不放置暗示可用的占位设置。后续按这些工作流分批
实现，只纳入已审查并固定版本的插件，最终通过干净安装验证后再发布签名 OpenMemfit。
