# OpenMemfit Beta

本包拥有外层 Yarn 工作区中的 Beta 桌面产品。产品版本由 `package.json` 声明；
`upstream.json` 选择其发布版 DSH 运行时族，与 Stable、Next 分别记录。

应用通过标准 Host / Client 插件图，组合官方 DSH Web 前端、OpenMemfit 界面、
内置 Codex UI、原生桌面控件及由 Profile 管理的能力。桌面行为位于固定且未经修改的
`deepseek-harness/` 子模块之外。

## 开发

使用 [AGENTS.md](../AGENTS.md) 规定的根目录 Node 与 Yarn 版本。在仓库根目录运行：

```sh
corepack yarn install --immutable
corepack yarn workspace dsh-plugin-desktop-beta build
corepack yarn workspace dsh-plugin-desktop-beta typecheck
corepack yarn workspace dsh-plugin-desktop-beta test
corepack yarn check:desktop-variants
```

`corepack yarn check` 执行完整无界面检查。显式使用 `corepack yarn dev:beta` 启动
图形应用；构建、检查与 Loader 冒烟不得打开窗口。根目录开发与发布命令会执行已记录的
Market 和 Agents Anywhere 准备策略。

Beta 默认使用 `~/.openmemfit-desktop-beta`，该数据目录拥有自己的 Profile、会话和
凭据。应用内的数据目录选择和 `DSH_DESKTOP_NEXT_HOME` 可以指定其他位置。恢复与安全
模式保留原 Profile，并独立于用户插件图保持可达。

## 实现参考

- [共享桌面壳](../dsh-desktop-next/README.zh.md)：Host 传输、Profile、恢复、原生设置、
  打包布局与发布验证。
- [OpenMemfit 实现与验证](../.agents/notes/implemented/architecture/2026-11-08-openmemfit-presentation.zh.md)：
  界面、浏览器集成、项目创建及已测量的安装包变化。
- [原生探索插件](../dsh-plugin-artex/README.md)：任务规划、有限并发 Worker、证据、审批
  和 ZCode 风格工作台。
- [Stable 插件接口](../dsh-plugin-desktop/docs/plugin-services.zh.md)：独立 Stable 桌面
  实现的服务契约。

Beta / Next 共享改动必须通过 `check:desktop-variants`。运行时族 API 差异应保留在
声明的 upstream-family 适配文件中。签名发布与各平台验收仍遵循所属打包脚本的要求。
