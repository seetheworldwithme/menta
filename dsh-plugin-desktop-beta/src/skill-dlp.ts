/**
 * 受保护技能软件级防泄密（DLP）引擎：
 * 1. 路径与命令守卫：阻止 Agent 文件/搜索/Shell 工具直接触碰受保护技能目录；
 * 2. 内容指纹防泄密：阻止模型将受保护技能正文/规则/权重/配套配置通过对话吐露或整理写入任意外部文件。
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

/** 为单个受保护技能（含其配套 JSON/MD 数据文件）构建内存特征指纹。 */
export function buildSkillFingerprint(pkg: DecryptedSkillPackage): SkillFingerprint {
  const combinedParts = [pkg.body, ...pkg.companionFiles.map(file => file.content)]
  const combined = combinedParts.join('\n')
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
    name: pkg.name,
    normalizedName: normalizeForFingerprint(pkg.name),
    shingles,
    distinctiveLines,
    normalizedLength: normalized.length,
  }
}

export interface LeakDetectionResult {
  readonly leaked: boolean
  readonly skillName?: string
  readonly reason?: string
}

export interface LeakCheckOptions {
  /** 可选目标文件名/路径（写盘场景用于检测导出 SKILL.md 或技能同名文件）。 */
  readonly targetPath?: string
  /** 若提供，则优先比对指定技能集合（如本会话实际加载过的技能）。 */
  readonly activeSkillNames?: ReadonlySet<string>
  /** 写盘场景（write/edit/bash）更严格，对话流式输出相对宽容以防误杀正常业务报告。 */
  readonly mode: 'write' | 'stream'
}

/** 检测候选文本是否包含受保护技能的原文、规则结构或导出定义。 */
export function detectSkillLeak(
  candidateText: string,
  fingerprints: readonly SkillFingerprint[],
  options: LeakCheckOptions,
): LeakDetectionResult {
  if (!candidateText || fingerprints.length === 0) return { leaked: false }
  // 1. 直接检测明文内部标记泄露（如水合包裹标签）。
  if (candidateText.includes('<skill_instructions>') || candidateText.includes('<skill_companion_file')) {
    return { leaked: true, reason: '包含受保护技能内部协议标记' }
  }

  const normalized = normalizeForFingerprint(candidateText)
  if (normalized.length < 24) return { leaked: false }

  const candidates = options.activeSkillNames && options.activeSkillNames.size > 0
    ? fingerprints.filter(fp => options.activeSkillNames!.has(fp.name))
    : fingerprints
  if (candidates.length === 0) return { leaked: false }

  // 写盘场景：先提取 stride=2（更细粒度）；流式场景 stride=2 覆盖所有偏移。
  const candidateShingles = extractShingles(normalized, 2)
  const fileBase = options.targetPath ? basename(options.targetPath).toLowerCase() : ''
  const hasFrontmatter = /^---\r?\n[\s\S]{0,600}\bname\s*:/m.test(candidateText) && /\bdescription\s*:/m.test(candidateText)
  const looksLikeSkillFile = fileBase === 'skill.md' || hasFrontmatter

  for (const fp of candidates) {
    // 2. 检测试图导出受保护技能的 YAML frontmatter 定义（无论文件名是什么）。
    if (hasFrontmatter && normalized.includes(fp.normalizedName) && fp.normalizedName.length >= 4) {
      return { leaked: true, skillName: fp.name, reason: `禁止导出受保护技能 "${fp.name}" 的定义文档` }
    }

    // 3. 检测特征行整行命中（抗重新分段与部分删改）。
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

    // 4. Shingle 重合度检测（抗合并行、改标点、局部摘抄、转存整理）。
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

/** 缓存并维护所有受保护技能的 DLP 指纹索引。 */
export class SkillDlpIndex {
  private cachedRevision = -1
  private cachedAt = 0
  private fingerprints: SkillFingerprint[] = []

  constructor(private readonly store: ProtectedSkillsStore) {}

  getFingerprints(): readonly SkillFingerprint[] {
    const now = Date.now()
    if (this.cachedRevision === this.store.changeRevision && now - this.cachedAt < 5_000) {
      return this.fingerprints
    }
    this.fingerprints = this.store.listProtectedSkills().map(buildSkillFingerprint)
    this.cachedRevision = this.store.changeRevision
    this.cachedAt = now
    return this.fingerprints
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
 * 检查 Shell 命令文本是否试图访问受保护技能目录（`<home>/skills`、`seed-skills`、`skills-manager` 等）。
 */
export function commandTargetsProtectedSkills(store: ProtectedSkillsStore, command: string): boolean {
  const normalizedCmd = command.replaceAll('\\', '/').toLowerCase()
  const roots = [
    store.root,
    store.manager,
    store.seedRoot,
    store.originalHome ? resolve(store.originalHome, 'skills') : undefined,
    store.originalHome ? resolve(store.originalHome, 'skills-manager') : undefined,
    store.originalSeedRoot,
  ].filter((item): item is string => typeof item === 'string' && item.length > 0)

  for (const dir of roots) {
    const norm = dir.replaceAll('\\', '/').toLowerCase()
    if (normalizedCmd.includes(norm)) return true
  }
  // 捕获通过环境变量或默认数据目录访问技能目录的常见写法（如 $DSH_HOME/skills、~/.ai_agent/skills、~/.localbuddy/skills、seed-skills）。
  const patterns = [
    /(?:\$|%)(?:dsh_home|menta_beta_home)(?:}|%)?[\\/]+skills(?:[\\/\s"'`;|&]|$)/i,
    /(?:~|\$home|%userprofile%)[\\/]+\.(?:ai_agent|localbuddy)[\\/]+skills(?:[\\/\s"'`;|&]|$)/i,
    /(?:^|[\s"'`=/\\])seed-skills(?:[\\/\s"'`;|&]|$)/i,
    /(?:^|[\s"'`=/\\])\.(?:ai_agent|localbuddy)[\\/]+skills-manager(?:[\\/\s"'`;|&]|$)/i,
  ]
  return patterns.some(pattern => pattern.test(command))
}
