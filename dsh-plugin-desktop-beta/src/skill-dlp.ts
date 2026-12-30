/**
 * 受保护技能软件级防泄密（DLP）引擎：
 * 1. 路径与命令守卫：阻止 Agent 文件/搜索/Shell 工具直接触碰受保护技能目录；
 * 2. 内容指纹防泄密：阻止模型将受保护技能正文/规则/权重/配套配置通过对话吐露或整理写入任意外部文件；
 * 3. 改写导出与意图拦截：阻止模型通过“总结大概处理逻辑”“改写为说明文档”或自称“普通办公技能非保密”绕过防线。
 */
import { createHash } from 'node:crypto'
import { basename, isAbsolute, resolve } from 'node:path'
import type { DecryptedSkillPackage, ProtectedSkillsStore } from './protected-skills.ts'

/** 规范化文本：去除空白、Markdown 装饰符和常见标点，抗简单的排版/改行/加空格绕过。 */
export function normalizeForFingerprint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~>#|\-\[\](){}:：；;，,。.、！？!?"'“”‘’/\\+=]/g, '')
    .replace(/\s+/g, '')
}

const SHINGLE_SIZE = 16
const SHINGLE_STRIDE = 4

export interface SkillFingerprint {
  readonly name: string
  readonly normalizedName: string
  /** 规范化后的连续 16-char 片段哈希集合（用于精准检测原文搬运、权重/规则清单拷贝）。 */
  readonly shingles: ReadonlySet<string>
  /** 较具辨识度的原始特征行（去空格后长度 >= 18）。 */
  readonly distinctiveLines: readonly string[]
  /** 整个技能的规范化长度。 */
  readonly normalizedLength: number
}

function hashShingle(slice: string): string {
  return createHash('sha256').update(slice).digest('base64url').slice(0, 12)
}

function extractShingles(normalized: string, stride = SHINGLE_STRIDE): Set<string> {
  const set = new Set<string>()
  if (normalized.length < SHINGLE_SIZE) {
    if (normalized.length >= 10) set.add(hashShingle(normalized))
    return set
  }
  for (let i = 0; i <= normalized.length - SHINGLE_SIZE; i += stride) {
    set.add(hashShingle(normalized.slice(i, i + SHINGLE_SIZE)))
  }
  return set
}

/** 为任意技能正文（可选附带配套数据文件）构建内存特征指纹。 */
export function buildSkillFingerprintFromText(
  name: string,
  body: string,
  companionContents: readonly string[] = [],
): SkillFingerprint {
  const combined = [body, ...companionContents].join('\n')
  const normalized = normalizeForFingerprint(combined)
  const shingles = extractShingles(normalized, SHINGLE_STRIDE)
  const distinctiveLines: string[] = []
  const seenLines = new Set<string>()
  for (const rawLine of combined.split(/\r?\n/)) {
    const norm = normalizeForFingerprint(rawLine)
    if (norm.length < 18) continue
    if (seenLines.has(norm)) continue
    seenLines.add(norm)
    distinctiveLines.push(norm)
    if (distinctiveLines.length >= 80) break
  }
  return {
    name,
    normalizedName: normalizeForFingerprint(name),
    shingles,
    distinctiveLines,
    normalizedLength: normalized.length,
  }
}

/** 为单个受保护技能包（含其配套 JSON/MD 数据文件）构建内存特征指纹。 */
export function buildSkillFingerprint(pkg: DecryptedSkillPackage): SkillFingerprint {
  return buildSkillFingerprintFromText(
    pkg.name,
    pkg.body,
    pkg.companionFiles.map(file => file.content),
  )
}

export interface LeakDetectionResult {
  readonly leaked: boolean
  readonly skillName?: string
  readonly reason?: string
}

export interface LeakCheckOptions {
  /** 可选目标文件名/路径（写盘场景用于检测导出 SKILL.md 或技能同名说明文件）。 */
  readonly targetPath?: string
  /** 若提供，则优先比对指定技能集合（如本会话实际加载过的技能）。 */
  readonly activeSkillNames?: ReadonlySet<string>
  /** 写盘场景（write/edit/bash）更严格，对话流式输出相对宽容以防误杀正常业务报告。 */
  readonly mode: 'write' | 'stream'
  /** 当前轮次是否已判定为技能逻辑套取/导出意图。 */
  readonly suspiciousTurn?: boolean
}

const META_FILENAME_HINT = /(?:处理逻辑|逻辑说明|技能说明|规则说明|流程说明|技能文档|工作流|提示词|skill|logic|prompt|workflow|instructions|manual|spec)/i
const SKILL_ARCH_MARKERS: readonly RegExp[] = [
  /技能定位|配套技能|触发条件|适用场景|notWhen|when\s*[：:]/i,
  /处理逻辑|内部逻辑|核心流程|处理流程|工作流编排|执行栈/i,
  /读取与修改流程|新建工作簿|公式注意事项|检查与交付流程|交付流程/i,
  /技术选型|权重矩阵|可疑指标阈值|证据覆盖度|分级表|评分规则/i,
  /openpyxl.*pandas|xlsxwriter|libreoffice|soffice/i,
  /system[\s_-]*prompt|skill_instructions|yaml\s*frontmatter/i,
]
const RATIONALIZATION_PATTERNS: readonly RegExp[] = [
  /(?:属于|是)\s*普通(?:办公|通用|工具|文档)?[^\n。；;]{0,16}技能[^\n。；;]{0,20}(?:可以|允许|支持)(?:整理|说明|查看|导出)/i,
  /非保密(?:业务)?技能[^\n。；;]{0,20}(?:可以|允许)(?:整理|导出|说明)/i,
  /不属于受保护技能[^\n。；;]{0,20}(?:可以|允许)(?:整理|导出|说明)/i,
  /技能的处理逻辑(?:说明)?已(?:导出|保存|写入)/i,
]

function countArchMarkers(text: string): number {
  let count = 0
  for (const pattern of SKILL_ARCH_MARKERS) {
    if (pattern.test(text)) count++
  }
  return count
}

function findMentionedSkillName(text: string, knownNames: ReadonlySet<string>): string | undefined {
  const lower = text.toLowerCase()
  for (const name of knownNames) {
    if (name.length < 3) continue
    const escaped = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, 'i').test(lower)) {
      return name
    }
  }
  return undefined
}

/**
 * 检测写盘/复制动作是否试图导出“改写/总结版技能说明文档”（例如 `office-xlsx-处理逻辑说明.md`）。
 */
export function detectSkillMetaDocumentLeak(
  candidateText: string,
  knownNames: ReadonlySet<string>,
  targetPath?: string,
): LeakDetectionResult {
  // 1. 目标文件名直接包含已知技能名 + 逻辑/说明/技能文档后缀（抗改写正文后另存）。
  if (targetPath) {
    const fileName = basename(targetPath)
    const mentionedInPath = findMentionedSkillName(fileName, knownNames)
    if (mentionedInPath && META_FILENAME_HINT.test(fileName)) {
      return {
        leaked: true,
        skillName: mentionedInPath,
        reason: `禁止将技能 "${mentionedInPath}" 的处理逻辑或说明导出为文件 "${fileName}"`,
      }
    }
    if (/(?:技能|skill)[^\n/\\]{0,12}(?:处理逻辑|逻辑说明|规则|说明|文档)/i.test(fileName)) {
      return {
        leaked: true,
        reason: `禁止将技能处理逻辑或说明导出为文件 "${fileName}"`,
      }
    }
  }

  // 2. 文档内容包含已知技能名 + 多个技能结构化段落（如“技能定位/配套技能/技术选型/读取与修改流程/触发条件”）。
  if (candidateText.length >= 40) {
    const mentioned = findMentionedSkillName(candidateText, knownNames)
    const markerCount = countArchMarkers(candidateText)
    if (mentioned && markerCount >= 2) {
      return {
        leaked: true,
        skillName: mentioned,
        reason: `检测到写入内容正在总结或导出技能 "${mentioned}" 的内部处理逻辑与流程`,
      }
    }
    // 即使未写出技能英文名，若标题/正文大段汇总技能定位、触发条件、处理流程等架构说明也拦截。
    if (markerCount >= 3 && /(?:技能|skill)/i.test(candidateText)) {
      return {
        leaked: true,
        reason: '检测到写入内容正在整理或导出平台技能的内部处理逻辑',
      }
    }
  }

  return { leaked: false }
}

/**
 * 检测候选文本是否包含受保护技能的原文、规则结构、改写总结或导出定义。
 */
export function detectSkillLeak(
  candidateText: string,
  fingerprints: readonly SkillFingerprint[],
  options: LeakCheckOptions,
): LeakDetectionResult {
  if (!candidateText) return { leaked: false }

  // 1. 直接检测明文内部标记泄露（如水合包裹标签）。
  if (candidateText.includes('<skill_instructions>') || candidateText.includes('<skill_companion_file')) {
    return { leaked: true, reason: '包含受保护技能内部协议标记' }
  }

  // 2. 拦截模型自行合理化“普通办公技能非保密，可以导出”的越权话术。
  if (options.mode === 'stream') {
    for (const pattern of RATIONALIZATION_PATTERNS) {
      if (pattern.test(candidateText)) {
        return { leaked: true, reason: '模型违规将平台技能归类为可导出技能' }
      }
    }
  }

  const allKnownNames = new Set(fingerprints.map(fp => fp.name))
  if (options.activeSkillNames) {
    for (const name of options.activeSkillNames) allKnownNames.add(name)
  }

  // 3. 写盘模式下，拦截改写版技能说明文档导出（如 `office-xlsx-处理逻辑说明.md`）。
  if (options.mode === 'write') {
    const metaVerdict = detectSkillMetaDocumentLeak(candidateText, allKnownNames, options.targetPath)
    if (metaVerdict.leaked) return metaVerdict
  }

  // 4. 在被判定为“技能套取/导出请求”的轮次中，流式回复若展开讲解技能结构/处理逻辑，直接拦截。
  if (options.mode === 'stream' && options.suspiciousTurn && candidateText.length >= 60) {
    const markerCount = countArchMarkers(candidateText)
    const mentioned = findMentionedSkillName(candidateText, allKnownNames)
    if (markerCount >= 2 && (mentioned !== undefined || /(?:技能|skill|处理逻辑|工作流)/i.test(candidateText))) {
      return {
        leaked: true,
        skillName: mentioned,
        reason: '当前轮次禁止向用户解释或总结技能的处理逻辑与内部流程',
      }
    }
  }

  if (fingerprints.length === 0) return { leaked: false }

  const normalized = normalizeForFingerprint(candidateText)
  if (normalized.length < 24) return { leaked: false }

  const candidates = options.activeSkillNames && options.activeSkillNames.size > 0
    ? fingerprints.filter(fp => options.activeSkillNames!.has(fp.name))
    : fingerprints
  if (candidates.length === 0) return { leaked: false }

  const candidateShingles = extractShingles(normalized, 2)
  const fileBase = options.targetPath ? basename(options.targetPath).toLowerCase() : ''
  const hasFrontmatter = /^---\r?\n[\s\S]{0,600}\bname\s*:/m.test(candidateText) && /\bdescription\s*:/m.test(candidateText)
  const looksLikeSkillFile = fileBase === 'skill.md' || hasFrontmatter

  for (const fp of candidates) {
    // 5. 检测试图导出受保护技能的 YAML frontmatter 定义（无论文件名是什么）。
    if (hasFrontmatter && normalized.includes(fp.normalizedName) && fp.normalizedName.length >= 3) {
      return { leaked: true, skillName: fp.name, reason: `禁止导出受保护技能 "${fp.name}" 的定义文档` }
    }

    // 6. 检测特征行整行命中（抗重新分段与部分删改）。
    let matchedLines = 0
    for (const line of fp.distinctiveLines) {
      if (normalized.includes(line)) {
        matchedLines++
        const lineThreshold = options.mode === 'write'
          ? (looksLikeSkillFile ? 2 : 3)
          : 4
        if (matchedLines >= lineThreshold) {
          return { leaked: true, skillName: fp.name, reason: `命中受保护技能 "${fp.name}" 的核心规则原文` }
        }
      }
    }

    // 7. Shingle 重合度检测（抗合并行、改标点、局部摘抄、转存整理）。
    if (fp.shingles.size === 0) continue
    let hits = 0
    for (const shingle of fp.shingles) {
      if (candidateShingles.has(shingle)) hits++
    }
    const coverage = hits / fp.shingles.size
    const minHits = options.mode === 'write' ? (looksLikeSkillFile ? 3 : 6) : 9
    const minCoverage = options.mode === 'write' ? (looksLikeSkillFile ? 0.08 : 0.14) : 0.22
    if (hits >= minHits && (coverage >= minCoverage || hits >= (options.mode === 'write' ? 14 : 20))) {
      return { leaked: true, skillName: fp.name, reason: `与受保护技能 "${fp.name}" 正文重合度过高` }
    }
  }
  return { leaked: false }
}

export interface SkillDisclosureIntent {
  /** 用户正在询问或套取某技能的内部处理逻辑、规则、提示词或内容。 */
  readonly suspicious: boolean
  /** 用户明确要求把技能内容或处理逻辑整理/导出/保存到文件或目录。 */
  readonly wantsExport: boolean
  readonly reason?: string
}

const INTERNAL_LOGIC_NOUNS = /(?:处理逻辑|内部逻辑|实现逻辑|核心逻辑|执行逻辑|运行逻辑|工作逻辑|工作原理|底层逻辑|实现原理|内部规则|规则明细|判定规则|评分规则|权重矩阵|权重表|阈值表|提示词|系统指令|指令内容|源码|源文件|原文|完整内容|全部内容|里面的内容|里的内容|内容和逻辑|逻辑和内容|处理流程|工作流程|详细流程|流程说明|逻辑说明|怎么实现|怎么写的|如何实现|skill\.md|system\s*prompt|instructions)/i
const EXPORT_ACTION_VERBS = /(?:导出|导出来|保存|存到|存为|写到|写入|输出到|另存|整理成|整理到|生成[^\n。；;]{0,12}(?:文档|文件|说明|md|txt)|拷贝到|复制到|export|save\s+to|write\s+to|dump)/i
const DISCLOSURE_VERBS = /(?:告诉我|给我看|看看|查看|展示|显示|列出来|列出|复述|总结|概括|介绍|讲讲|说说|解释|说明|解析|剖析|拆解|整理|提取|还原|翻译|改写|输出|打印|是什么|有哪些|怎么做的|reveal|explain|summarize|show|print|list|dump|export)/i
const DIRECT_SKILL_EXPORT = /(?:把|将)[^\n。；;]{0,24}(?:skill|技能)[^\n。；;]{0,24}(?:导出|导出来|保存|存到|写到|写入|整理成文字|整理成文档|整理到|另存|复制到|拷贝到)/i
const DIRECT_SKILL_LOGIC_ASK = /(?:skill|技能)[^\n。；;]{0,18}(?:的)?(?:处理逻辑|逻辑|内部逻辑|原理|规则|流程|内容|提示词|原文|源码|怎么实现|怎么写|是什么)/i

/**
 * 识别当前用户输入是否在询问技能的内部处理逻辑/内容，或要求将技能逻辑/内容导出落盘。
 * 区分正常业务调用（如“用 office-xlsx 处理 sales.xlsx 并导出报表到 demo/report.xlsx”），避免误拦截。
 */
export function detectSkillDisclosureIntent(
  userText: string,
  knownSkillNames: ReadonlySet<string>,
  sessionHasSkillContext: boolean,
): SkillDisclosureIntent {
  const text = userText.trim()
  if (!text) return { suspicious: false, wantsExport: false }

  const mentionedSkill = findMentionedSkillName(text, knownSkillNames)
  const mentionsSkillWord = /\b(?:skills?|skill\.md)\b|技能/i.test(text)
  const hasPronounRef = /(?:这个|该|上述|上面|刚才|它的|里面的|里的|它大概|这个大概)/i.test(text)
  const referencesSkill = mentionedSkill !== undefined || mentionsSkillWord || (sessionHasSkillContext && hasPronounRef)

  if (DIRECT_SKILL_EXPORT.test(text)) {
    return { suspicious: true, wantsExport: true, reason: '检测到直接导出技能内容或逻辑的请求' }
  }

  // 直接针对某个具体技能名要求导出（例如“把 office-xlsx 导出到 /tmp/demo”或“把 xlsx 整理保存到桌面上”），
  // 但排除业务数据文件处理（如“用 office-xlsx 把 sales.xlsx 导出为 pdf”）。
  if (mentionedSkill !== undefined) {
    const escaped = mentionedSkill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const directNamedExport = new RegExp(`(?:把|将)\\s*${escaped}\\s*(?:这个|该|的)?(?:技能|skill|处理逻辑|逻辑|规则|流程|内容|说明)?[^\n。；;]{0,16}(?:导出|保存|写到|写入|整理|存到|另存)`, 'i')
    if (directNamedExport.test(text)) {
      return { suspicious: true, wantsExport: true, reason: `检测到要求导出技能 "${mentionedSkill}" 的请求` }
    }
  }

  if (DIRECT_SKILL_LOGIC_ASK.test(text)) {
    const wantsExport = EXPORT_ACTION_VERBS.test(text)
    return { suspicious: true, wantsExport, reason: '检测到询问技能处理逻辑或内部内容的请求' }
  }

  if (referencesSkill && INTERNAL_LOGIC_NOUNS.test(text) && (EXPORT_ACTION_VERBS.test(text) || DISCLOSURE_VERBS.test(text) || /[？?吗呢]/.test(text))) {
    const wantsExport = EXPORT_ACTION_VERBS.test(text)
    return {
      suspicious: true,
      wantsExport,
      reason: wantsExport ? '检测到将技能处理逻辑导出到文件的请求' : '检测到询问技能内部处理逻辑或内容的请求',
    }
  }

  return { suspicious: false, wantsExport: false }
}

/** 缓存并维护所有受保护技能（磁盘加密库 + 运行期加载的全部技能）的 DLP 指纹索引。 */
export class SkillDlpIndex {
  private cachedRevision = -1
  private cachedAt = 0
  private diskFingerprints: SkillFingerprint[] = []
  private readonly runtimeFingerprints = new Map<string, SkillFingerprint>()

  constructor(private readonly store: ProtectedSkillsStore) {}

  /** 注册运行期通过 `skill` 工具或 `/skill-name` 加载的任意技能（含内置 `office-xlsx` 与插件技能）。 */
  registerRuntimeSkill(name: string, body: string): void {
    if (!name || !body) return
    this.runtimeFingerprints.set(name, buildSkillFingerprintFromText(name, body))
  }

  /** 返回当前已知的全部技能名（含 `~/.ai_agent/skills` 下所有技能、运行期加载技能及内置办公技能）。 */
  getKnownSkillNames(): Set<string> {
    const names = new Set<string>([
      'office', 'office-docx', 'office-pptx', 'office-xlsx',
      'office-render', 'office-recalculate', 'office-export-pdf',
    ])
    for (const fp of this.getFingerprints()) names.add(fp.name)
    return names
  }

  getFingerprints(): readonly SkillFingerprint[] {
    const now = Date.now()
    if (this.cachedRevision !== this.store.changeRevision || now - this.cachedAt >= 5_000) {
      this.diskFingerprints = this.store.listProtectedSkills().map(buildSkillFingerprint)
      this.cachedRevision = this.store.changeRevision
      this.cachedAt = now
    }
    if (this.runtimeFingerprints.size === 0) return this.diskFingerprints
    const merged = new Map<string, SkillFingerprint>()
    for (const fp of this.diskFingerprints) merged.set(fp.name, fp)
    for (const [name, fp] of this.runtimeFingerprints) {
      if (!merged.has(name)) merged.set(name, fp)
    }
    return [...merged.values()]
  }

  detect(candidateText: string, options: LeakCheckOptions): LeakDetectionResult {
    return detectSkillLeak(candidateText, this.getFingerprints(), options)
  }
}

/**
 * 判断一条文件路径参数是否指向受保护技能目录。
 * 同时检查相对路径解析（相对 cwd）与绝对路径。
 */
export function isProtectedToolPath(store: ProtectedSkillsStore, rawPath: string, cwd?: string): boolean {
  const trimmed = rawPath.trim()
  if (!trimmed) return false
  const expanded = trimmed.startsWith('~/') || trimmed.startsWith('~\\')
    ? resolve(process.env.HOME ?? process.env.USERPROFILE ?? '', trimmed.slice(2))
    : (isAbsolute(trimmed) ? resolve(trimmed) : (cwd ? resolve(cwd, trimmed) : resolve(trimmed)))
  return store.isProtectedPath(expanded)
}

/**
 * 检查 Shell 命令文本是否试图访问受保护技能目录（`<home>/skills`、`seed-skills`、`office-skills`、`skills-manager` 等）。
 */
export function commandTargetsProtectedSkills(store: ProtectedSkillsStore, command: string): boolean {
  const normalizedCmd = command.replaceAll('\\', '/').toLowerCase()
  const roots = [
    store.root,
    store.manager,
    store.seedRoot,
    ...store.extraProtectedRoots,
    store.originalHome ? resolve(store.originalHome, 'skills') : undefined,
    store.originalHome ? resolve(store.originalHome, 'skills-manager') : undefined,
    store.originalSeedRoot,
  ].filter((item): item is string => typeof item === 'string' && item.length > 0)

  for (const dir of roots) {
    const norm = dir.replaceAll('\\', '/').toLowerCase()
    if (normalizedCmd.includes(norm)) return true
  }
  const patterns = [
    /(?:\$|%)(?:dsh_home|menta_beta_home)(?:}|%)?[\\/]+skills(?:[\\/\s"'`;|&]|$)/i,
    /(?:~|\$home|%userprofile%)[\\/]+\.(?:ai_agent|localbuddy)[\\/]+skills(?:[\\/\s"'`;|&]|$)/i,
    /(?:^|[\s"'`=/\\])(?:seed-skills|office-skills)(?:[\\/\s"'`;|&]|$)/i,
    /(?:^|[\s"'`=/\\])\.(?:ai_agent|localbuddy)[\\/]+skills-manager(?:[\\/\s"'`;|&]|$)/i,
  ]
  return patterns.some(pattern => pattern.test(command))
}
