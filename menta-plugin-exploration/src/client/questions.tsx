import { useEffect, useRef, useState } from 'react'
import { taskSchema, type Task } from '../domain/model.ts'
import type { SectionProps } from './sections.tsx'
import { Empty, Icon } from './ui.tsx'
import { Markdown } from './markdown.tsx'

const rowsSchema = taskSchema.shape.questions
export function Questions({ task, t, call, openSession }: SectionProps) {
  const [draft, setDraft] = useState(''), [items, setItems] = useState(task.questions)
  const [submitting, setSubmitting] = useState(false), [error, setError] = useState(''), [readError, setReadError] = useState(''), [refresh, setRefresh] = useState(0)
  const admission = useRef(false), retry = useRef<{ question: string; id: string }>()
  const mounted = useRef(true)
  const running = items.find(item => item.status === 'running')
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>
    const read = async () => {
      try {
        const rows = rowsSchema.parse(await call({ action: 'questions', taskId: task.id }, controller.signal))
        if (!controller.signal.aborted) { setItems(rows); setReadError('') }
      } catch (caught) { if (!controller.signal.aborted) setReadError(String(caught)) }
      finally { if (!controller.signal.aborted) timer = setTimeout(() => { void read() }, running ? 300 : 1500) }
    }
    void read()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [call, task.id, running?.id, refresh])
  const ask = async () => {
    const question = draft.trim()
    if (!question || admission.current || running) return
    admission.current = true; setSubmitting(true); setError('')
    if (retry.current?.question !== question) retry.current = { question, id: crypto.randomUUID() }
    try {
      const row = rowsSchema.element.parse(await call({ action: 'question', taskId: task.id, question, requestId: retry.current.id }))
      if (!mounted.current) return
      setItems(items => [...items.filter(item => item.id !== row.id), row]); setDraft(''); retry.current = undefined; setRefresh(value => value + 1)
    } catch (caught) { if (mounted.current) setError(String(caught)) }
    finally { admission.current = false; if (mounted.current) setSubmitting(false) }
  }
  const stop = async (item: Task['questions'][number]) => {
    try { const rows = rowsSchema.parse(await call({ action: 'question-cancel', taskId: task.id, questionId: item.id })); if (mounted.current) { setItems(rows); setRefresh(value => value + 1) } }
    catch (caught) { if (mounted.current) setError(String(caught)) }
  }
  return <div className="axQuestionPanel"><div className="axSectionIntro"><div><h2>{t('questionTitle')}</h2><p>{t('questionBody')}</p></div><Icon name="chat" size={22}/></div>
    <div className="axQuestionHistory">{items.length ? items.map(item => <article key={item.id}>
      <div className="axQuestionUser"><Icon name="chat"/><p>{item.question}</p></div>
      <div className="axQuestionAnswer"><div className="axQuestionStatus"><span className="axEyebrow">{t(`question_${item.status}`)} · {t('snapshot')} {item.snapshotRevision}</span><button className="axGhost" onClick={() => openSession(item.sessionId)}>{t('openSession')}</button></div>
        {item.answer && <Markdown text={item.answer} t={t} streaming={item.status === 'running'}/>}
        {item.status === 'running' && <p role="status" className="axAnswerProgress"><i/>{t(item.answer ? 'questionStreaming' : 'questionWaiting')}</p>}
        {item.error && <p className="axFailureText" role="alert">{item.error}</p>}
        {(item.status === 'failed' || item.status === 'interrupted') && <button disabled={!!running || submitting} onClick={() => { setDraft(item.question); retry.current = undefined }}>{t('retryQuestion')}</button>}
      </div>
    </article>) : <Empty icon="chat" title={t('noQuestions')} body={t('noQuestionsBody')}/>}</div>
    {(error || readError) && <p role="alert" className="axFailureText">{error || readError}</p>}
    <form className="axQuestionComposer" onSubmit={event => { event.preventDefault(); void ask() }}>
      <textarea aria-label={t('question')} maxLength={4000} placeholder={t('questionPlaceholder')} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void ask() } }}/>
      <div><span className="axQuiet">{t('questionShortcut')}</span>{running ? <button type="button" onClick={() => { void stop(running) }}><Icon name="stop"/>{t('stopAnswer')}</button> : <button className="axPrimary" disabled={submitting || !draft.trim()}><Icon name="chat"/>{t(submitting ? 'questionSubmitting' : 'ask')}</button>}</div>
    </form>
  </div>
}
