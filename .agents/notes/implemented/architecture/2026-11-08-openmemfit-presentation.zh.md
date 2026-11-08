# Agent Note：OpenMemfit 界面与内置功能

状态：已实现，Beta.4 预览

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
环境、跨设备同步，以及更多 IM 集成仍需专项设计和功能验证。
现有 DSH 能力继续保留；未实现的功能不放置暗示可用的占位设置。后续按这些工作流分批
实现，只纳入已审查并固定版本的插件，最终通过干净安装验证后再发布签名 OpenMemfit。

## Beta.3：账号入口和五项能力

未登录时，侧栏底部直接显示“登录”，独立齿轮按钮通过官方公开回调打开设置。官方账号
组件继续负责登录、失效与退出对话框；移除了旧界面扩展中模拟点击账号菜单的底部改写。

新增默认选中的固定版本插件：浏览器 `dsh-browser-playwright-codex` 0.7.7、记忆
`@fooxe/dsh-memory` 0.13.10、MCP `@guowenzhang/dsh-mcp-manager` 1.7.1、使用统计
`dsh-usage-guard` 0.1.1。它们和现有三个插件一同交付，Profile 迁移标记为 2；从标记 1
升级只添加四项新能力，不恢复用户主动关闭的旧插件。插件和浏览器运行时均不在启动时下载。

浏览器设置提供启停、可见窗口/后台模式、页面读取方式、登录状态和缓存管理。打包阶段
按插件锁定的 Playwright Core 1.62.1 准备 Chromium，macOS 同时携带 arm64/x64；
运行时路径由应用生成的底层配置提供，用户配置仍有更高优先级。浏览器个人资料存放在
应用自己的数据目录。任意页面 JavaScript、CDP 和诊断工具默认关闭。

电脑控制设置提供通用原生驱动开关、按需 `/computer-use` 模式和系统权限入口。官方
macOS PTC 组件也已内置，默认关闭。官方 0.2.2-rc.1 源码归档缺少原生构建文件，因此
在仓库外使用其原始 Swift 源码分别执行 `xcrun python3 native/build_app.py --arch arm64`
和 `--arch x86_64`，保存含临时签名的原生应用。唯一 JavaScript 兼容改动将该组件的
二进制路径指向 `app.asar.unpacked`。原始上游归档保持不变，替代产物、来源、文件哈希
和锁文件一起提交；根门禁校验原始归档及替代产物。系统辅助功能/屏幕录制授权仍由用户
在权限页面完成。

记忆以 Markdown 保存个人及工作区内容，提供搜索、新增、编辑、删除，按工作区注入。
MCP 提供 stdio/SSE/HTTP 配置、连接测试、工具清单和启停，服务定义由用户填写。
使用统计从会话日志累计 Token、请求、活跃天数、热力图、趋势和模型分布；费用按可配置
单价估算，预算限制默认关闭。各页面通过真实插件接口工作，不使用静态演示数据。

`verify:openmemfit-capabilities` 在独立临时数据目录中运行官方前端与实际 Host，覆盖登录
对话框、直接打开设置、五项页面、记忆保存读取、MCP 本地服务的工具探测/配置写入/停用、
用量历史回填及电脑控制启停。`verify:openmemfit-browser` 通过实际插件及内置浏览器
完成导航、引用快照、填写和点击，并由本地 HTTP 服务独立验证收到的数据。截图和夹具
不代表已登录真实网站或模型端到端执行。

新包输出可通过 `DSH_MAC_SMOKE_OUTPUT` 指定 dist 下的单个目录名，保留正在运行的旧
预览及其安装包。Beta.3 的安装包与原生验证记录另行保存；Beta.2 的原生验收仍只适用于
该旧版本。

## Beta.3 交付记录

macOS arm64 预览安装包：`dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta3/OpenMemfit-Beta-2.0.22-beta.3-arm64.dmg`。
大小 931795314 字节，SHA-256：`81222158a85626b8d63defa82345d03def5598ece1a3e9be376e7b65944f0588`。同目录保留
`OpenMemfit-preview-verification.json`；`mac-arm64/OpenMemfit Beta.app` 可直接运行，无需
覆盖安装。预览未签名、未公证。

完整根门禁已通过。Beta 和 Next 的单测记录均为 1245 通过、9 跳过，Stable 共享测试
676 通过、6 跳过。实际前端验证覆盖登录、设置、五项页面和临时数据目录中的操作，
记忆及用量在新的 Host 进程中保留。浏览器高级权限重写配置后，应用通过默认配置仍
使用安装包内的浏览器和本应用的数据目录，显式自定义路径仍有更高优先级。

安装包归档与准备目录的 29643 个文件逐项一致，3238 个文件解包在归档旁；实际打包
Host 中七个默认 Bundle 和官方 macOS CUA 提供者均激活。Python、Node、pnpm、Office
运行时验证通过。另一次冒烟从 `app.asar` 加载浏览器插件，使用 Resources 中的 Chromium
完成导航、快照、填写和点击，并由独立本地 HTTP 接收端确认内容。DMG 已挂载、检查并
卸载。Beta/Next 的生产依赖分别检查 810 个包，5 个需保留额外声明，声明随包保留。

以上为无界面实际前端、Host、原生组件加载和打包验证；没有执行真实模型任务，也没有
自动更改系统权限。旧 Beta.2 的运行目录和安装包仍保留。

## Beta.4 设置布局修复

当前设置壳的标题/搜索区与导航列表互为兄弟元素。原扩展把 macOS 标题栏避让加到
导航列表上，造成标题仍被窗口按钮遮挡、搜索下方反而出现空白。本次在产品 CSS 中
把避让放到标题区域，并去掉导航列表顶部的重复留白；全屏取消避让，窄窗口返回按钮
也保留安全空间。不改动固定上游或其默认前端。

实际前端新增几何检查，通过 macOS 平台标记覆盖此前普通 Web 冒烟遗漏的布局：
标题位于窗口按钮下方、搜索与首个菜单分组间距不超过 28px，并验证全屏和窄窗口。
完整根门禁、366 文件变体一致性、能力冒烟及打包验证均通过。随后正常退出旧 Beta.3，
直接启动 Beta.4，在原数据目录的实际深色窗口确认两处修复，账号与原会话保留。

产物：`dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta4/OpenMemfit-Beta-2.0.22-beta.4-arm64.dmg`，
931825524 字节，SHA-256：`2f56d8764b1c151d09959e25c31101075353cf68b3bda61aa0918954cce41805`。
同目录保存验证记录；可直接运行其中的 `.app`，无需覆盖安装。预览仍未签名、未公证。
