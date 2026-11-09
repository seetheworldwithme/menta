import { describe, expect, it } from 'vitest'
import { decodeBase64, decodeText, httpResponseText, parseHttpEvidence } from '../src/domain/http-evidence.ts'

describe('HTTP evidence compatibility', () => {
  it('reads existing v1 evidence with UTF-8 bodies, headers and truncation without inventing request headers', () => {
    const body = '中文正文\r\n<script>alert("evidence")</script>'
    const document = { url: 'https://example.com/a?q=1', method: 'GET', status: 200, headers: [['content-type', 'text/html; charset=utf-8']], bodyBase64: Buffer.from(body).toString('base64'), truncated: true }
    const packet = parseHttpEvidence(JSON.stringify(document))!
    expect(packet.requestHeaders).toBeUndefined()
    expect(packet.truncated).toBe(true)
    expect(decodeText(decodeBase64(packet.bodyBase64), 'text/html; charset=utf-8')).toEqual({ text: body, binary: false })
    expect(httpResponseText(packet, body)).toContain('content-type: text/html; charset=utf-8\r\n\r\n中文正文')
  })
  it('distinguishes binary, empty, non-UTF-8 and unrelated JSON attachments', () => {
    expect(decodeText(Uint8Array.from([0, 1, 2]), 'application/octet-stream').binary).toBe(true)
    expect(decodeText(new Uint8Array(), 'text/plain')).toEqual({ text: '', binary: false })
    expect(decodeText(Uint8Array.from([0xc4, 0xe3, 0xba, 0xc3]), 'text/html; charset=gbk').text).toBe('你好')
    expect(parseHttpEvidence('{"status":200}')).toBeUndefined()
    expect(parseHttpEvidence('not json')).toBeUndefined()
    expect(() => decodeBase64('!invalid!')).toThrow()
  })
})
