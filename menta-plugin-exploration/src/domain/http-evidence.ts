import { z } from 'zod'

// v1 documents have no format marker or request metadata. Keep them readable.
export const httpEvidenceSchema = z.object({
  url: z.string().url(), method: z.string().regex(/^[A-Z]+$/u), status: z.number().int().min(100).max(599),
  headers: z.array(z.tuple([z.string(), z.string()])), bodyBase64: z.string(), truncated: z.boolean(),
  format: z.literal('menta-http-v2').optional(), statusText: z.string().optional(),
  requestHeaders: z.array(z.tuple([z.string(), z.string()])).optional(),
  requestBodyBase64: z.string().optional(),
  durationMs: z.number().nonnegative().optional(), capturedAt: z.number().optional(),
})
export type HttpEvidence = z.infer<typeof httpEvidenceSchema>
export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0))
}
export function decodeText(bytes: Uint8Array, mime: string): { text: string; binary: boolean } {
  const charset = /charset\s*=\s*["']?([^\s;"']+)/iu.exec(mime)?.[1] ?? 'utf-8'
  let text: string
  try { text = new TextDecoder(charset).decode(bytes) } catch { text = new TextDecoder().decode(bytes) }
  const binaryMime = /^(image|audio|video|font)\/|application\/(octet-stream|pdf|zip|gzip)/iu.test(mime)
  return { text, binary: binaryMime || /[\x00-\x08\x0e-\x1f]/u.test(text.slice(0, 4096)) }
}
export function parseHttpEvidence(value: string): HttpEvidence | undefined {
  try { const parsed = httpEvidenceSchema.safeParse(JSON.parse(value)); return parsed.success ? parsed.data : undefined } catch { return undefined }
}
export function httpResponseText(http: HttpEvidence, body: string): string {
  return [`HTTP ${http.status}${http.statusText ? ` ${http.statusText}` : ''}`, ...http.headers.map(([key, value]) => `${key}: ${value}`), '', body].join('\r\n')
}
