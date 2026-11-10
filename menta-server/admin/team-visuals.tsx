import React from 'react'

export function MotionControl({ paused, onToggle }: { paused: boolean; onToggle(): void }) {
  return <button className="motion-toggle" type="button" onClick={onToggle} aria-pressed={paused} aria-label={paused ? '开启动效' : '暂停动效'} title={paused ? '开启动效' : '暂停动效'}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paused ? <path d="m9 5 11 7-11 7z"/> : <path d="M9 5v14M15 5v14"/>}</svg>
    <span>{paused ? '动效已暂停' : '暂停动效'}</span>
  </button>
}

// Decorative brand motion, kept separate from data and status indicators.
export function BrandWave() {
  return <div className="login-wave" aria-hidden="true"><svg viewBox="0 0 1200 420" preserveAspectRatio="none" fill="none"><g className="wave-lines">{Array.from({ length: 18 }, (_, i) => <path key={i} d={`M-100 ${116 + i * 6} C160 ${90 + i * 2} 260 ${98 + i * 3} 440 ${194 + i * 4} S720 ${320 + i * 4} 936 ${166 + i * 2} S1140 ${94 + i * 2} 1300 ${118 + i * 3}`} strokeOpacity={0.045 + i * 0.018} strokeWidth="1.2"/>)}</g></svg></div>
}

const resourceKinds = [
  ['model', '团队模型'], ['plugin', '团队插件'], ['skill', '团队 Skills'], ['mcp', '团队 MCP'],
] as const

export function ResourceDistribution({ kinds }: { kinds: Record<string, number> }) {
  const total = resourceKinds.reduce((n, [kind]) => n + (kinds[kind] ?? 0), 0)
  const circumference = 2 * Math.PI * 68
  let offset = 0
  return <div className="resource-distribution">
    <div className="resource-ring">
      <svg viewBox="0 0 176 176" role="img" aria-label={total ? resourceKinds.map(([kind, label]) => label + ' ' + (kinds[kind] ?? 0) + ' 项').join('，') : '暂无已启用资源'}>
        <circle className="ring-track" cx="88" cy="88" r="68" fill="none" strokeWidth="12"/>
        {resourceKinds.map(([kind]) => {
          const length = total ? (kinds[kind] ?? 0) / total * circumference : 0
          const start = offset; offset += length
          return length > 0 && <circle key={kind} className={'ring-segment kind-' + kind} cx="88" cy="88" r="68" fill="none" strokeWidth="12" strokeDasharray={`${Math.max(0, length - 4)} ${circumference - Math.max(0, length - 4)}`} strokeDashoffset={-start} transform="rotate(-90 88 88)"/>
        })}
      </svg>
      <div className="ring-value"><strong>{total.toLocaleString('zh-CN')}</strong><span>已启用资源</span></div>
    </div>
    <div className="resource-legend">{resourceKinds.map(([kind, label]) => <div className={'resource-legend-row kind-' + kind} key={kind}><span className="resource-key"/><span>{label}</span><strong>{(kinds[kind] ?? 0).toLocaleString('zh-CN')}<small>项</small></strong></div>)}</div>
  </div>
}
