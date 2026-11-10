import React from 'react'

export function MotionControl({ paused, onToggle }: { paused: boolean; onToggle(): void }) {
  return <button className="motion-toggle" type="button" onClick={onToggle} aria-pressed={paused} aria-label={paused ? '开启动效' : '暂停动效'} title={paused ? '开启动效' : '暂停动效'}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paused ? <path d="m9 5 11 7-11 7z"/> : <path d="M9 5v14M15 5v14"/>}</svg>
    <span>{paused ? '动效已暂停' : '暂停动效'}</span>
  </button>
}

// A schematic of existing team capabilities, not a live traffic indicator.
export function TeamFlow() {
  const routes = ['M132 140H230', 'M330 140H370Q390 140 390 120V44Q390 32 402 32H432', 'M330 140H370Q390 140 390 120V116Q390 104 402 104H432', 'M330 140H370Q390 140 390 160V164Q390 176 402 176H432', 'M330 140H370Q390 140 390 160V236Q390 248 402 248H432']
  return <figure className="team-flow">
    <svg viewBox="0 0 580 280" role="img" aria-label="团队成员通过 Menta 的权限管理，连接团队模型、插件、Skills 与 MCP 服务">
      <g className="flow-routes" fill="none" strokeWidth="1.5">{routes.map((d, i) => <path key={i} d={d}/>)}</g>
      <g className="flow-signals" fill="none" strokeWidth="2">{routes.map((d, i) => <path key={i} d={d} className={'flow-signal signal-' + i}/>)}</g>
      <g className="flow-source"><rect x="0.75" y="112" width="131" height="56" rx="10"/><circle cx="24" cy="135" r="4"/><path d="M17 151v-3a7 7 0 0 1 14 0v3" fill="none"/><text x="44" y="145">团队成员</text></g>
      <g className="flow-core"><rect x="230" y="90" width="100" height="100" rx="16"/><path d="M265 127v-16l15 17 15-17v16" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/><text x="280" y="153" textAnchor="middle">Menta</text><text className="flow-core-caption" x="280" y="172" textAnchor="middle">权限与分发</text></g>
      {([['model', '团队模型', 4], ['plugin', '团队插件', 76], ['skill', 'Skills', 148], ['mcp', 'MCP 服务', 220]] as const).map(([kind, label, y]) => <g className={'flow-target kind-' + kind} key={kind}><rect x="432" y={y} width="147" height="56" rx="10"/><circle cx="452" cy={y + 28} r="3"/><text x="468" y={y + 33}>{label}</text></g>)}
    </svg>
    <figcaption><span className="diagram-key"/>团队资源分发示意<span>按授权连接</span></figcaption>
  </figure>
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
