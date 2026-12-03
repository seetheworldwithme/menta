# LocalBuddy

中文 · [English](README.md)

LocalBuddy 是本 Yarn workspace 唯一的桌面产品，基于发布版 DeepSeek Harness Web
前端组合 LocalBuddy 界面、Codex UI、原生桌面控件、Profile、内置浏览器与探索工作台。
固定的 `deepseek-harness/` 子模块保持不变。

## 开发

使用 [AGENTS.md](../AGENTS.md) 指定的根目录 Node 与 Yarn 版本：

```sh
corepack yarn install --immutable
corepack yarn build
corepack yarn typecheck
corepack yarn test
corepack yarn check:desktop
corepack yarn check
```

显式执行 `corepack yarn dev`（或 `dev:beta` 别名）打开应用。构建与检查保持无图形
界面。根开发与发布命令继续遵守 Market 和 Agents Anywhere 的准备规则。
打包入口为 `package:dir`、`dist:mac`、`dist:win` 和 `dist:linux`。

默认数据目录为 `~/.menta-desktop-beta`，可以通过应用内选择或 `MENTA_BETA_HOME`
覆盖。Profile、会话和凭证保存在该目录，恢复与安全模式保留原始 Profile。
移除旧产品入口不会迁移或删除用户数据。

## 职责

- `src/`：产品 Host、Client、Electron 壳与团队模型选择器。
- `scripts/`：运行时准备、打包与发布验证。
- [共享模块](../dsh-plugin-desktop/README.zh.md)：原生组件与打包工具，无独立应用入口。
- [探索工作台](../menta-plugin-exploration/README.md)：任务规划、执行、证据、审批与报告。
- [团队服务](../menta-server/README.zh.md)：团队资源与模型代理。

不再要求同步 Stable / Next。修改通过完整 Beta 检查及共享模块测试验证。
签名发布与平台验收仍遵守对应打包脚本。
