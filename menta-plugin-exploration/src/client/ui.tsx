import { useEffect, useRef, type ReactNode } from 'react'
import type { T } from './locales.ts'

export type Glyph = 'explore' | 'plus' | 'arrow' | 'chevron' | 'play' | 'pause' | 'stop' | 'settings' | 'check' | 'target' | 'branch' | 'file' | 'shield' | 'chat' | 'folder' | 'close' | 'refresh' | 'search' | 'external' | 'download' | 'upload' | 'clock' | 'alert' | 'expand' | 'collapse'
const paths: Record<Glyph, string> = {
  expand: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
  collapse: 'M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5',
  explore: 'm4 5 15 1-7 14L4 5Zm0 0 8 8 7-7M12 13v7', plus: 'M12 5v14M5 12h14', arrow: 'M19 12H5m6-6-6 6 6 6', chevron: 'm9 5 7 7-7 7', play: 'm8 5 11 7-11 7V5Z', pause: 'M8 5v14M16 5v14', stop: 'M6 6h12v12H6z', settings: 'M4 7h16M4 17h16M8 4v6M16 14v6', check: 'm5 12 4 4L19 6', target: 'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5 0 9-9m-5 0h5v5', branch: 'M6 3v12a3 3 0 0 0 3 3h9M6 8h9a3 3 0 0 0 3-3V3', file: 'M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8M8 16h6', shield: 'm12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Zm-4 9 3 3 5-6', chat: 'M4 4h16v12H9l-5 4V4Z', folder: 'M3 6h7l2 2h9v12H3V6Z', close: 'm6 6 12 12M18 6 6 18', refresh: 'M20 7V3m0 4h-4M4 17v4m0-4h4M5 8a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3', search: 'M16 16l5 5M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', external: 'M14 3h7v7m0-7L10 14M10 3H3v18h18v-7', download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5', upload: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 2', alert: 'm12 3 10 18H2L12 3Zm0 5v5m0 3v.1',
}
export function Icon({ name, size = 16 }: { name: Glyph; size?: number }) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg> }
export function Status({ value, t, node = false }: { value: string; t: T; node?: boolean }) { return <span className={`axStatus axStatus-${value}`}><i/>{t(`${node ? 'state' : 'status'}_${value}` as Parameters<T>[0])}</span> }
export function Empty({ icon = 'explore', title, body, children }: { icon?: Glyph; title: string; body?: string; children?: ReactNode }) { return <div className="axEmpty"><span className="axEmptyIcon"><Icon name={icon} size={23}/></span><h3>{title}</h3>{body && <p>{body}</p>}{children}</div> }
export function SectionTitle({ title, count, children }: { title: string; count?: number; children?: ReactNode }) { return <div className="axSectionTitle"><h3>{title}{count !== undefined && <span className="axCount">{count}</span>}</h3>{children}</div> }
export function Modal({ title, close, children, wide = false }: { title: string; close(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(close); closeRef.current = close
  useEffect(() => { const previous = document.activeElement; ref.current?.focus(); return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus() } }, [])
  return <div className="axModalBackdrop" onMouseDown={event => { if (event.target === event.currentTarget) close() }}><div ref={ref} className={`axModal ${wide ? 'axModalWide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); closeRef.current(); return }
    if (event.key !== 'Tab') return
    const controls = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])]
    const first = controls[0], last = controls.at(-1)
    if (!first) { event.preventDefault(); return }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) { event.preventDefault(); first.focus() }
  }}><header className="axModalHeader"><h2>{title}</h2><button className="axIconButton" aria-label="Close" onClick={close}><Icon name="close"/></button></header>{children}</div></div>
}
export const dateLabel = (value: number) => new Intl.DateTimeFormat(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(value)
export const bytesLabel = (value: number) => value < 1024 ? `${value} B` : `${(value / (value < 1024 * 1024 ? 1024 : 1048576)).toFixed(value < 1024 * 1024 ? 0 : 1)} ${value < 1024 * 1024 ? 'KB' : 'MB'}`
export function download(name: string, content: BlobPart, mime: string): void { const url = URL.createObjectURL(new Blob([content], { type: mime })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
