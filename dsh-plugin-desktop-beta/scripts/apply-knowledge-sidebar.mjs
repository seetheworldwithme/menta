/** 给内置的 dsh-knowledge-base 追加侧边栏入口（LocalBuddy 魔改版无会话顶部 tab）。
 *  注入 main 面板 + sidebar.panellist 图标（order 20，位于插件/自动化与探索工作台之间）。
 *  幂等：上游升级或 yarn 重装后重跑一次即可。用法：corepack yarn workspace dsh-plugin-desktop-beta knowledge:sidebar */
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"

const require = createRequire(new URL("../package.json", import.meta.url))
const file = new URL("lib/client.js", pathToFileURL(require.resolve("dsh-knowledge-base/package.json")))
let source = readFileSync(file, "utf8")
if (source.includes("sidebar.panellist")) {
  console.log("knowledge-base: 侧边栏入口已在位，无需处理")
} else {
  const anchor = `const t = ctx.get("locale").bind(NS);`
  if (!source.includes(anchor)) throw new Error("knowledge-base: 未找到 apply() 注入锚点，上游结构可能已变更")
  // 复用未压缩 bundle 顶层的 react 与已有 KnowledgePanel；图标为内联书本 SVG。
  const injection = `${anchor}
		ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: "knowledge-base", locale: NS, inject: () => ({ t }) }, KnowledgePanel));
		const KnowledgeIcon = () => react.createElement("svg", { viewBox: "0 0 20 20", width: 20, height: 20, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true }, react.createElement("path", { d: "M10 4c-1.7-1.1-4-1.1-5.8-.1v12.2C6 15.1 8.3 15.1 10 16.2c1.7-1.1 4-1.1 5.8-.1V3.9C14 2.9 11.7 2.9 10 4zm0 0v12.2" }));
		ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({ name: "sidebar.panellist", id: "knowledge-base", order: 20, locale: NS, label: () => t("view.knowledgeBase") }, KnowledgeIcon));`
  source = source.replace(anchor, injection)
  writeFileSync(file, source)
  console.log("knowledge-base: 已注入侧边栏入口（插件/自动化与探索工作台之间），重启 LocalBuddy 后生效")
}
