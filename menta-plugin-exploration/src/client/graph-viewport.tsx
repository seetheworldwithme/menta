import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { T } from './locales.ts'
import { Icon } from './ui.tsx'

interface View { x: number; y: number; scale: number }
const minScale = 0.02, maxScale = 3
const clampScale = (scale: number) => Math.max(minScale, Math.min(maxScale, scale))

export function GraphViewport({ width, height, t, expanded, toggleExpanded, children }: { width: number; height: number; t: T; expanded: boolean; toggleExpanded(): void; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ x: 20, y: 20, scale: 1 })
  const [dragging, setDragging] = useState(false)
  const autoFit = useRef(true)
  const gesture = useRef<{ id: number; x: number; y: number; moved: boolean }>()
  const suppressClick = useRef(false)
  const fit = () => {
    const element = viewport.current
    if (!element) return
    const scale = clampScale(Math.min(1, (element.clientWidth - 40) / width, (element.clientHeight - 40) / height))
    setView({ x: (element.clientWidth - width * scale) / 2, y: (element.clientHeight - height * scale) / 2, scale })
  }
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(() => { if (autoFit.current) fit() })
    observer.observe(element)
    if (autoFit.current) fit()
    return () => observer.disconnect()
  }, [width, height])
  const zoom = (factor: number, anchor?: { x: number; y: number }) => {
    const element = viewport.current
    if (!element) return
    autoFit.current = false
    const point = anchor ?? { x: element.clientWidth / 2, y: element.clientHeight / 2 }
    setView(current => {
      const scale = clampScale(current.scale * factor), ratio = scale / current.scale
      return { x: point.x - (point.x - current.x) * ratio, y: point.y - (point.y - current.y) * ratio, scale }
    })
  }
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1)
      // Trackpad pinch arrives as Ctrl+wheel with much smaller deltas than a mouse wheel.
      const sensitivity = event.ctrlKey ? 0.012 : 0.006
      zoom(Math.exp(-Math.max(-400, Math.min(400, delta)) * sensitivity), { x: event.clientX - rect.left, y: event.clientY - rect.top })
    }
    // React's delegated wheel listener is passive; local registration keeps zoom inside the graph.
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])
  return <div className="axGraphExplorer">
    <div className="axGraphToolbar" role="toolbar" aria-label={t('graphControls')}>
      <button className="axIconButton" aria-label={t('graphZoomOut')} title={t('graphZoomOut')} disabled={view.scale <= minScale} onClick={() => zoom(1 / 1.25)}>−</button>
      <output className="axGraphScale" aria-label={t('graphZoom')}>{Math.round(view.scale * 100)}%</output>
      <button className="axIconButton" aria-label={t('graphZoomIn')} title={t('graphZoomIn')} disabled={view.scale >= maxScale} onClick={() => zoom(1.25)}><Icon name="plus" size={14}/></button>
      <button onClick={() => { autoFit.current = true; fit() }}>{t('graphFit')}</button>
      <button onClick={() => { autoFit.current = false; setView({ x: 20, y: 20, scale: 1 }) }}>{t('graphReset')}</button>
      <button className="axGraphExpand" aria-expanded={expanded} onClick={toggleExpanded}><Icon name={expanded ? 'collapse' : 'expand'} size={14}/>{t(expanded ? 'graphCollapse' : 'graphExpand')}</button>
    </div>
    <div ref={viewport} className="axGraphViewport" data-dragging={dragging} role="region" aria-label={t('graph')} tabIndex={0}
      onPointerDown={event => {
        if (event.button !== 0 || gesture.current) return
        suppressClick.current = false
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
      }}
      onPointerMove={event => {
        const current = gesture.current
        if (!current || current.id !== event.pointerId) return
        const dx = event.clientX - current.x, dy = event.clientY - current.y
        if (!current.moved && Math.hypot(dx, dy) < 4) return
        event.currentTarget.setPointerCapture(event.pointerId)
        current.moved = true; suppressClick.current = true; autoFit.current = false
        current.x = event.clientX; current.y = event.clientY
        setDragging(true)
        setView(value => ({ ...value, x: value.x + dx, y: value.y + dy }))
      }}
      onPointerUp={event => {
        if (gesture.current?.id !== event.pointerId) return
        gesture.current = undefined; setDragging(false)
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onPointerCancel={() => { gesture.current = undefined; suppressClick.current = false; setDragging(false) }}
      onPointerLeave={() => { if (!gesture.current?.moved) gesture.current = undefined }}
      onLostPointerCapture={() => { gesture.current = undefined; setDragging(false) }}
      onClickCapture={event => { if (suppressClick.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation() } }}
      onKeyDown={event => {
        // A focused node keeps its normal Enter/Space activation.
        if (event.target !== event.currentTarget) return
        if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.25) }
        else if (event.key === '-') { event.preventDefault(); zoom(1 / 1.25) }
        else if (event.key === '0') { event.preventDefault(); autoFit.current = true; fit() }
        else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault(); autoFit.current = false
          setView(value => ({ ...value, x: value.x + (event.key === 'ArrowLeft' ? 60 : event.key === 'ArrowRight' ? -60 : 0), y: value.y + (event.key === 'ArrowUp' ? 60 : event.key === 'ArrowDown' ? -60 : 0) }))
        }
      }}>
      <div className="axGraphCanvas" style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>{children}</div>
    </div>
  </div>
}
