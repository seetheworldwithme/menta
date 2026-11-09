import { useMemo } from 'react'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { T } from './locales.ts'

/** Use the same safe GFM renderer and code controls as the surrounding chat. */
export function Markdown({ text, t, streaming = false }: { text: string; t: T; streaming?: boolean }) {
  const copyLabel = t('copy'), copiedLabel = t('copied'), footnotes = t('footnotes')
  const labels = useMemo(() => ({ code: { copyLabel, copiedLabel }, footnotes }), [copyLabel, copiedLabel, footnotes])
  return <div className="axMarkdown"><MarkdownText text={text} streaming={streaming} labels={labels}/></div>
}
