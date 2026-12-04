# LocalBuddy 受保护技能

Desktop Beta 的 Host 在加载技能插件前安装受保护文件适配层。实际数据目录由应用设置决定，默认是 `~/.localbuddy`。

## 使用规则

- `skills/` 中的技能正文、脚本和附件统一使用版本化 AES-256-GCM 文件格式保存，目录名和文件名保持不变。直接复制该目录到其他工具不能得到可直接使用的 Markdown 技能。
- 技能管理页面和 Agent 的 `create_skill` 保存时直接写密文。Agent 文件工具的读、写、编辑、字节读取和流读取经过同一适配层。受适配模块的 `writeFileSync` 同样直接写密文，`statSync` / `lstatSync` 返回解密后的文件大小；同步和异步追加写入受保护文件均明确拒绝，要求完整保存，避免破坏密文认证标签。
- 手动拷入的明文由启动扫描及运行时扫描收纳。运行时扫描间隔 1.5 秒，并要求连续两次观察到相同文件状态。macOS/Linux 使用 `lsof` 检查写句柄，Windows 使用独占打开探测；仍被写入的文件保留原状，稍后重试。软件未运行时不会加密新拷入的文件。
- 支持目录技能、平铺 Markdown 技能及二进制资源。单文件最大 64 MiB；超限、链接、密文损坏、密钥不可用或复制尚未完成会报错并保留原文件，不将其报告为已保护。启动扫描失败时 Host 不会继续启动。
- 技能管理器状态、回收站和更新备份也加密。外部来源技能从回收站恢复到原目录时还原其普通格式。外部仓库的 `repository-cache` 保持原格式，供 Git 子进程工作；它不是私人技能的存储位置。

## 运行和编辑

技能摘要与正文由 Host 解密返回给现有管理器、provider 和 Agent。仅在实际加载技能时，将技能资源投影到 `skill-runtime/<Host PID>-<随机值>/` 私有目录，让脚本、图片和相对路径资源保持可用。通过 Agent 文件工具编辑投影路径会保存回加密库。独立脚本直接写入投影目录的产物属于本次运行临时文件，不自动覆盖技能源文件。

shell 子进程不经过 Host 的文件适配层：对 `~/.localbuddy/skills/demo/SKILL.md` 执行 `cat`，或用 shell 脚本直接读取该路径，得到的是密文；shell 向库目录写入的明文也需要后续扫描收纳，不能保证立即加密。Agent 应通过 `skill` 加载技能，用文件读取/编辑工具访问技能源文件；执行脚本时使用加载结果中的 `resourceBase` 私有目录。Host 会在受保护技能的加载正文前附加这一指引，页面显示与磁盘源正文保持原样。

正常退出会删除当前 Host 的明文资源目录；下次启动会清理进程已经退出的残留目录。PID 被其他存活进程复用时会保留旧目录，避免误删，直到后续能够确认该 PID 已退出。无法保证断电、强制结束或正在运行期间磁盘上没有临时明文。对于反复关闭、重新打开文件的自定义复制程序，目录扫描不能提供完整目录事务；需要等复制完成后再使用技能，不应在复制过程中同步编辑同一个技能。

## 密钥与保护边界

- macOS 使用系统 Keychain，Windows 使用 CurrentUser DPAPI 保护数据目录中的 `protected-skills.key`，Linux 使用 Secret Service / `secret-tool`。Linux 自动导入还要求 `lsof`。系统凭据初始化使用现有 `withFileLock` 跨进程串行化。
- 无系统凭据环境（CI、无头 Linux）通过 `LOCALBUDDY_PROTECTED_SKILLS_KEY` 环境变量提供显式十六进制密钥；生产部署不应设置它，设置后密钥完全来自该变量。
- 发现密文但找不到原凭据时拒绝生成替代密钥；读取错误不能被当作首次使用。Windows 的密钥文件不是可独立迁移的明文密钥。
- 换机、换系统用户或恢复系统前必须保留可恢复的系统凭据。目前没有跨设备密钥导出/导入界面；仅复制加密技能文件不保证另一台 LocalBuddy 能解密。
- 目标是阻止直接复制磁盘技能供其他软件导入。它不防同一系统用户调试 Host、读取临时运行文件、复制页面展示内容或从模型上下文提取指令；原始外部下载包和源仓库也不受此库保护。

## 实现与验证

适配仅作用于技能管理器、技能文件 provider 和本地文件服务获得的 Node fs 导入，不替换全局 Node fs，也不修改 upstream 子模块或安装的依赖包。资源接口发生不兼容变化时明确报错，避免静默加载密文。

定向检查：

```sh
corepack yarn workspace dsh-plugin-desktop-beta exec vitest run tests/protected-skills.spec.ts tests/protected-skills-key.spec.ts
corepack yarn workspace dsh-plugin-desktop-beta typecheck
corepack yarn workspace dsh-plugin-desktop-beta build
corepack yarn check:desktop
```

原生 Node 集成测试使用隔离目录和注入的测试密钥，覆盖真实管理器创建、列表、详情、启停、回收站恢复、provider 加载、脚本读取附件、本地文件工具读取、创建、编辑和资源路径编辑。测试不调用模型、不启动图形应用；平台凭据错误及初始化竞争由替身测试覆盖，不等同于 Windows/Linux 原生验收。
