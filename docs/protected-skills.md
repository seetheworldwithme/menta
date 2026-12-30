# AI智能体平台受保护技能（v2）

Desktop Beta 提供**系统级加密**与**软件级防泄密**双层技能保护，默认数据目录为 `~/.ai_agent`（启动时自动一次性迁移旧版 `~/.localbuddy` 或 `~/.menta-desktop-beta`）。

## 一、系统级加密（静态落盘密文 + 同软件跨机互通）

- **全链路加密**：
  - 打包阶段（`scripts/primary-runtime.ts`）即对安装目录内的预装技能 `seed-skills/` 执行 v2 加密，安装目录下无明文 `SKILL.md`；
  - Host 首启播种（`src/host/seed-skills.ts`）直接拷贝密文到 `~/.ai_agent/skills/`；
  - 通过软件新建、编辑、导入的技能，以及手动拷入 `~/.ai_agent/skills/` 的明文技能，均以 v2 密文格式落盘。
- **密文格式与跨机互通**：
  - 采用 16 字节二进制魔数头 + 16 字节随机 Salt + 12 字节随机 IV + 16 字节 GCM AuthTag + AES-256-GCM 密文（HKDF-SHA256 按文件派生密钥）。
  - 双击打开或命令行 `cat` / `type` 均显示二进制乱码，复制到其他智能体平台无法识别或解析；
  - 拷贝到另一台安装本软件的电脑对应 `~/.ai_agent/skills/` 目录后，本软件可直接解密正常使用。
  - 纯 Node `node:crypto` 实现，完全移除旧版对 Keychain / DPAPI / `secret-tool` / `lsof` 的外部依赖，跨 Windows / macOS / 麒麟 Linux 稳定运行。
  - 支持构建与打包期通过环境变量 `AI_PLATFORM_SKILL_KEY` 覆写客户专属根密钥（不同交付密钥之间互相无法解开）。
- **最小化解密边界**：
  - 仅向 `@deepseek-ai/dsh-skill-filesystem` 与 `@michengai/dsh-skills-manager` 注入透明加解密层，不向 `@deepseek-ai/dsh-fs-local` 暴露解密能力；
  - 不将 `SKILL.md` 明文投影到磁盘临时目录；侧边栏“技能管理”面板保留正常查看、新建、编辑与启停能力；
  - 兼容旧版 `LOCALBUDDY-SKILL\x00\x01` 密文：启动时自动尝试迁移解密，随后由 v2 扫描器重新加密落盘。

## 二、软件级防泄密（四道纵深防线，`src/host/skill-guard.ts`）

1. **系统级保密提示词**：前缀与后缀双强化，明确允许模型正常调用受保护技能完成用户业务任务，严禁复述、引用、总结、改写、翻译、编码或导出技能原文与内部规则逻辑。
2. **占位符持久化 + `llm/stream` 内存水合**：`skill` 工具结果与 `/skill-name` 显式调用在会话日志与前端聊天气泡中仅保留不透明占位符，明文永不落盘会话日志、永不发往前端卡片或浏览器抓包；仅在正常会话发往大模型前于内存中水合（包含同目录 `scoring.json` 等轻量配套数据），压缩/标题生成请求不水合。
3. **工具执行单调硬拦截（`ctx.tools.guard`）**：
   - 禁止 `read` / `write` / `edit` / `apply_patch` / `glob` / `grep` / `bash` / `pwsh` 读取、搜索或修改受保护技能目录；
   - 基于内存特征指纹（`src/skill-dlp.ts`）拦截 `write` / `edit` / `apply_patch` / `bash` / `pwsh` 将受保护技能内容整理、改写或保存到任何外部文件/目录。
4. **LLM 流式输出实时防泄密**：在 `llm/stream` 响应流中对 `text-delta` 与 `reasoning-delta` 做滑动窗口 DLP 检测，若模型被越狱诱导直接输出受保护技能原文或规则明细，实时截断并替换为统一保密拒答提示。
