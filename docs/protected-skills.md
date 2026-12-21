# 技能保护机制（已移除）

桌面端不再加密技能。智能体通过文件工具或 shell 仍能读取已加载的技能内容，仅对磁盘文件加密无法防止导出，因此该机制已整体删除：

- 不再注入 `node:fs` 拦截钩子，不再在启动或运行时扫描并加密技能文件；技能、技能管理器状态、回收站和更新备份均以明文保存。
- 不再把技能资源投影到按 Host 进程生成的临时目录；Agent 直接使用技能原目录。
- 不再依赖系统凭据库初始化加密密钥，也不要求设置 `LOCALBUDDY_PROTECTED_SKILLS_KEY`。

为了兼容早先版本写入的密文，Host 启动时仍会运行一次迁移（`src/host/protected-skills.ts` 的 `decryptLegacyProtectedSkills`）：

- 扫描 `skills` 与 `skills-manager` 中带 `LOCALBUDDY-SKILL\x00\x01` 头的文件（跳过 `repository-cache`），使用原有密钥来源（`src/protected-skills-key.ts`）解密，再原子替换为明文。
- 解密结果通过 `skills.decrypted` / `skills.decrypt.failed` 写入 Host 日志；旧密钥不可用时不影响启动，密文文件保留原状。

旧版规划文档位于 `docs/plans/2026-12-04-protected-skills.md`，仅作历史记录。
