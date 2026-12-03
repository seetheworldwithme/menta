# Menta 桌面共享模块

中文 · [English](README.md)

此私有 workspace 保留 [LocalBuddy](../dsh-plugin-desktop-beta/README.zh.md)
引用的源码模块、原生 UI 组件与打包工具。历史目录名保留以维持引用关系，
不再提供独立 Stable 界面、Electron 入口、插件导出、构建或发布命令。

产品功能在 Beta 开发。修改共享模块必须通过 Beta 检查及
`corepack yarn test:stable-shared`。该测试选择器沿 Beta 的引用关系，运行实际被使用
的共享代码对应的现有测试。

使用根目录的 `dev`、`build`、`package:dir` 与 `dist:*` 命令，均指向 Beta。
`docs/` 中的历史设计说明不代表仍有第二个产品或镜像同步要求。
本次源码清理不删除已有用户数据或已安装应用。
