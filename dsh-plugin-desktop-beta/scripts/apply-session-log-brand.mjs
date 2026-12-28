/** 把会话日志设置里的中文说明（“帮助改进 DeepSeek 模型与产品”）清空，弱化上游品牌。
 *  幂等：上游包升级或 yarn 重装后重跑一次即可；build 流程自动执行。 */
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"

const require = createRequire(new URL("../package.json", import.meta.url))
const file = new URL("lib/client.js", pathToFileURL(require.resolve("@deepseek-ai/dsh-client-ui-settings-session-log/package.json")))
let src = readFileSync(file, "utf8")
const NEEDLE = "帮助改进 DeepSeek 模型与产品"
if (!src.includes(NEEDLE)) {
  console.log("session-log: 未找到中文说明，上游结构可能已变更，跳过")
} else {
  writeFileSync(file, src.replaceAll(NEEDLE, ""))
  console.log("session-log: 已清空会话日志设置的中文说明")
}
