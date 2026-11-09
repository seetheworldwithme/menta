# Menta 品牌

[English](branding.en.md) · 中文

桌面产品统一使用 **Menta**。渠道名称为 Menta、Menta Beta、Menta Next。

| 渠道 | 系统应用标识 | Linux 程序与 deb 包名 | 默认数据目录 |
| --- | --- | --- | --- |
| Stable | `com.megavector.menta.desktop` | `menta` | `~/.menta` |
| Beta | `com.megavector.menta.desktop.beta` | `menta-beta` | `~/.menta-desktop-beta` |
| Next | `com.megavector.menta.desktop.next` | `menta-next` | `~/.menta-desktop-next` |

本次按全新产品处理，不迁移此前品牌的测试数据。Beta 和 Next 分别通过 `MENTA_BETA_HOME`、`MENTA_NEXT_HOME` 指定数据目录；应用内选择仍优先于环境变量。

品牌覆盖应用名称、窗口与页面标题、侧栏、引导、设置、托盘、通知、恢复助手、错误提示、终端欢迎信息、安装包与快捷方式、系统权限说明、导出证书和诊断文件，以及用户文档和首页截图。图标使用产品自有 M 字形。macOS 权限助手名为 **Menta Computer Use**，具有独立的 `com.megavector.menta.computer-use` 标识。

上游界面通过桌面仓库持有的运行时补丁显示 Menta。翻译模板在插入参数之前转换，保留用户输入、项目名称和会话标题的原文。固定的上游 Git 子模块没有修改。

`vendor/menta/` 保存重新构建的 UI、arm64/x64 原生助手及对应源码、补丁和校验记录。底层 npm 包名、导入路径、IPC 标识、上游 API、许可证归属及现有下载/更新服务地址保留其真实名称；它们不作为 Menta 的产品展示名称。终端提供 `menta` 命令入口，Linux 可通过 `menta-beta cli …` 或 `menta-next cli …` 调用随包命令行。

可运行以下检查：

```sh
corepack yarn check:brand
corepack yarn menta:ui:check
corepack yarn icons:check
corepack yarn check:desktop-variants
corepack yarn verify:brand:ui
corepack yarn check
```

`verify:brand:ui` 使用临时数据目录启动真实 Host 和无头浏览器，检查中英文、明暗主题、首页、设置与外观页面，不调用模型。README 使用该流程生成的实际首页截图；横幅是独立矢量品牌图。

探索工作台随 Beta / Next 提供并默认启用，插件包名为 `menta-plugin-exploration`，服务为 `mentaExploration`，导航面板为 `menta-exploration`，工具前缀为 `menta_`，路由为 `/api/menta-exploration/action`。现有 Menta Profile 会补入一次；之后由用户在插件管理器中的选择决定是否启用。
