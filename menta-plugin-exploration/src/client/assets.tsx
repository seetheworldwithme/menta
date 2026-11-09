import { useMemo, useState } from 'react'
import type { Task } from '../domain/model.ts'
import type { SectionProps } from './sections.tsx'
import { EvidenceReferences } from './evidence.tsx'
import { Icon } from './ui.tsx'

export function AssetGroups({ task, t, call }: Pick<SectionProps, 'task' | 't' | 'call'>) {
  const [query, setQuery] = useState(''), [selected, setSelected] = useState<string>()
  const groups = useMemo(() => {
    const map = new Map<string, { origin: string; assets: { asset: Task['assets'][number]; path: string; ids: string[] }[] }>()
    const evidenceByAsset = new Map<string, Set<string>>()
    for (const node of task.nodes) for (const id of node.assetIds) {
      const ids = evidenceByAsset.get(id) ?? new Set<string>()
      for (const evidenceId of node.evidenceIds) ids.add(evidenceId)
      evidenceByAsset.set(id, ids)
    }
    for (const asset of task.assets) {
      if (!`${asset.url} ${asset.title}`.toLowerCase().includes(query.toLowerCase())) continue
      const url = new URL(asset.url), group = map.get(url.origin) ?? { origin: url.origin, assets: [] }
      group.assets.push({ asset, path: url.pathname + url.search + url.hash, ids: [...evidenceByAsset.get(asset.id) ?? []] })
      map.set(url.origin, group)
    }
    return [...map.values()]
  }, [task.assets, task.nodes, query])
  return <div className="axAssets"><div className="axSearch axAssetSearch"><Icon name="search" size={14}/><input aria-label={t('searchAssets')} placeholder={t('searchAssets')} value={query} onChange={event => setQuery(event.target.value)}/></div>
    {!groups.length && <p className="axMuted">{t('noMatches')}</p>}
    {groups.map(group => <details key={group.origin} className="axAssetGroup" open={query ? true : undefined}><summary><Icon name="folder" size={15}/><strong>{group.origin}</strong><span className="axCount">{group.assets.length}</span><span className="axQuiet">{t('assets')}</span></summary><div className="axAssetRows">{group.assets.map(({ asset, path, ids }) => <div key={asset.id}>
      <div className="axAssetRow"><code title={asset.url}>{path}</code>{asset.title && asset.title !== new URL(asset.url).hostname && asset.title !== new URL(asset.url).host && <span className="axAssetDescription" title={asset.title}>{asset.title}</span>}<button className="axGhost" disabled={!ids.length} aria-expanded={selected === asset.id} aria-label={`${t('viewEvidence')} · ${path}`} onClick={() => setSelected(selected === asset.id ? undefined : asset.id)}><Icon name="file" size={12}/>{ids.length}</button></div>
      {selected === asset.id && <div className="axAssetEvidence"><EvidenceReferences {...{ task, t, call }} ids={ids}/></div>}
    </div>)}</div></details>)}
  </div>
}
