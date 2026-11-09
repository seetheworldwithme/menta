import { useEffect, useMemo, useState } from 'react'
import { evidenceSchema, type Evidence, type Task } from '../domain/model.ts'
import { decodeBase64, decodeText, httpResponseText, parseHttpEvidence } from '../domain/http-evidence.ts'
import type { Action } from '../protocol.ts'
import type { T } from './locales.ts'
import { Markdown } from './markdown.tsx'
import { Icon, Modal, SectionTitle, bytesLabel, download } from './ui.tsx'

type EvidenceProps = { task: Task; evidence: Evidence; t: T; call(request: Action, signal?: AbortSignal): Promise<unknown> }
export function TextPanel({ text, label, t }: { text: string; label: string; t: T }) {
  const [wrap, setWrap] = useState(true), [copied, setCopied] = useState(false), [error, setError] = useState('')
  useEffect(() => { setCopied(false); setError('') }, [text])
  useEffect(() => { if (copied) { const timer = setTimeout(() => setCopied(false), 1800); return () => clearTimeout(timer) } }, [copied])
  return <div className="axTextPanel"><header><strong>{label}</strong><div className="axActions">
    <button type="button" aria-pressed={wrap} onClick={() => setWrap(value => !value)}>{t('wrapLines')}</button>
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setError('') }).catch(() => setError(t('copyFailed'))) }}>{t(copied ? 'copied' : 'copy')}</button>
  </div></header>{error && <p role="alert">{error}</p>}<pre tabIndex={0} aria-label={label} data-wrap={wrap}><code>{text || t('emptyBody')}</code></pre></div>
}
export function EvidencePreview({ task, evidence, t, call }: EvidenceProps) {
  const [loaded, setLoaded] = useState<Evidence>(), [error, setError] = useState(''), [retry, setRetry] = useState(0)
  const [mode, setMode] = useState<'response' | 'body' | 'source'>('response')
  useEffect(() => {
    const controller = new AbortController()
    setLoaded(undefined); setError(''); setMode('response')
    void call({ action: 'evidence-get', taskId: task.id, evidenceId: evidence.id }, controller.signal).then(value => {
      if (!controller.signal.aborted) setLoaded(evidenceSchema.parse(value))
    }).catch(caught => { if (!controller.signal.aborted) setError(String(caught)) })
    return () => controller.abort()
  }, [task.id, evidence.id, call, retry])
  const decoded = useMemo(() => {
    if (!loaded) return undefined
    try {
      const bytes = decodeBase64(loaded.content), value = decodeText(bytes, loaded.mime)
      const http = parseHttpEvidence(value.text)
      const bodyBytes = http ? decodeBase64(http.bodyBase64) : undefined
      const bodyMime = http?.headers.find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? ''
      return { bytes, ...value, http, bodyBytes, body: bodyBytes ? decodeText(bodyBytes, bodyMime) : undefined }
    } catch { return undefined }
  }, [loaded])
  return <div className="axEvidenceReader"><SectionTitle title={evidence.name}/>
    {error ? <div role="alert"><p className="axFailureText">{error}</p><button onClick={() => setRetry(value => value + 1)}>{t('retryLoad')}</button></div> : !loaded ? <p role="status">{t('loading')}</p> : !decoded ? <p role="alert">{t('invalidEvidence')}</p> : <>
      <div className="axEvidenceToolbar"><button onClick={() => download(loaded.name, decoded.bytes, 'application/octet-stream')}><Icon name="download"/>{t('download')}</button>
        {decoded.bodyBytes && <button onClick={() => download(`${loaded.name}.body`, decoded.bodyBytes!, 'application/octet-stream')}>{t('downloadBody')}</button>}</div>
      {decoded.http ? <>
        <div className="axHttpSummary"><span className="axTag">{decoded.http.method}</span><code>{decoded.http.url}</code><strong data-error={decoded.http.status >= 400}>{decoded.http.status} {decoded.http.statusText}</strong>{decoded.http.durationMs !== undefined && <span>{t('elapsed')} {decoded.http.durationMs} ms</span>}</div>
        <p className="axMuted">{t('httpCaptureNote')}</p>
        <details className="axRequestDetails" open><summary>{t('requestInfo')}</summary><TextPanel t={t} label={t('requestInfo')} text={[`${decoded.http.method} ${decoded.http.url}`, ...(decoded.http.requestHeaders ?? []).map(([key, value]) => `${key}: ${value}`), ...(decoded.http.requestBodyBase64 !== undefined ? ['', decodeText(decodeBase64(decoded.http.requestBodyBase64), decoded.http.requestHeaders?.find(([key]) => key.toLowerCase() === 'content-type')?.[1] ?? '').text] : [])].join('\n')}/>{!decoded.http.requestHeaders && <p className="axMuted">{t('requestHeadersMissing')}</p>}</details>
        {decoded.http.truncated && <p role="status" className="axEvidenceWarning">{t('truncatedBody')}</p>}
        <div className="axFilters">{(['response', 'body', 'source'] as const).map(value => <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{t(value === 'response' ? 'responsePacket' : value === 'body' ? 'responseBody' : 'sourceText')}</button>)}</div>
        {mode === 'source' ? <TextPanel t={t} label={t('sourceText')} text={JSON.stringify(decoded.http, null, 2)}/> : <>
          {decoded.body?.binary && <p className="axEvidenceWarning">{t('binaryBody')}</p>}
          <TextPanel t={t} label={t(mode === 'response' ? 'responsePacket' : 'responseBody')} text={mode === 'response' ? httpResponseText(decoded.http, decoded.body?.binary ? '' : decoded.body?.text ?? '') : decoded.body?.binary ? t('binaryBody') : decoded.body?.text ?? ''}/>
        </>}
      </> : decoded.binary ? <p>{t('binaryBody')}</p> : /markdown/iu.test(loaded.mime) || /\.md$/iu.test(loaded.name) ? <Markdown text={decoded.text} t={t}/> : <TextPanel text={decoded.text} label={t('preview')} t={t}/>}
    </>}
    <details className="axEvidenceMetadata"><summary>{t('evidenceMeta')}</summary><dl><dt>ID</dt><dd><code>{evidence.id}</code></dd><dt>{t('evidenceSource')}</dt><dd>{evidence.source}</dd><dt>{t('hash')}</dt><dd><code>{evidence.sha256}</code></dd><dt>{t('details')}</dt><dd>{evidence.mime} · {bytesLabel(evidence.size)}</dd></dl></details>
  </div>
}
export function EvidenceReferences({ task, ids, t, call }: Omit<EvidenceProps, 'evidence'> & { ids: string[] }) {
  const [selected, setSelected] = useState<string>()
  const evidence = task.evidence.find(item => item.id === selected)
  return <><SectionTitle title={t('nodeEvidence')} count={ids.length}/>{ids.map(id => {
    const item = task.evidence.find(entry => entry.id === id)
    return <button className="axEvidenceRef axEvidenceLink" key={id} disabled={!item} onClick={() => setSelected(id)}><Icon name="file"/><span>{item?.name ?? id}<small>{item ? bytesLabel(item.size) : ''} · {id.slice(0, 8)}</small></span><Icon name="chevron"/></button>
  })}{evidence && <Modal title={t('viewEvidence')} wide close={() => setSelected(undefined)}><div className="axEvidenceModal"><EvidencePreview {...{ task, evidence, t, call }}/></div></Modal>}</>
}
