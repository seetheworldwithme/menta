/** 厦门经侦AI资金分析系统 project creation over the public Workspace Controller and native directory flow. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { DirectoryFlowOwnerProps } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { createNamedProject, ExistingProjectError, type ProjectActions } from './project-create-actions.ts'
import { DIRECTORY_FLOW_HOLES, type DesktopDirectoryPicker } from './directory-picker.ts'

interface ProjectFlowInjected {
  picker: DesktopDirectoryPicker
  create(path: string, title: string): Promise<void>
}

function ProjectIcon({ kind, size = 20 }: { kind: 'computer' | 'folder' | 'close' | 'chevron'; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'computer' ? <><rect x="3" y="3" width="18" height="13" rx="2"/><path d="M12 16v5M8 21h8"/></>
      : kind === 'folder' ? <><path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 10v7M8.5 13.5h7"/></>
        : kind === 'close' ? <path d="m6 6 12 12M6 18 18 6"/> : <path d="m6 9 6 6 6-6"/>}
  </svg>
}

export function ProjectDirectoryFlow(props: DirectoryFlowOwnerProps & ProjectFlowInjected & PropsLocale<'openmemfit'>) {
  const zh = props.t('language') === 'zh'
  const t = (cn: string, en: string) => zh ? cn : en
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [pending, setPending] = useState<'pick' | 'create' | null>(null)
  const [error, setError] = useState('')
  const owner = useRef(props); owner.current = props
  const alive = useRef(true), generation = useRef(0), locked = useRef(false), settled = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++ } }, [])
  useEffect(() => {
    generation.current++
    if (props.open) { setName(''); setPath(''); setError(''); setPending(null); locked.current = false; settled.current = false }
  }, [props.open])
  const busy = props.busy || pending !== null
  const close = () => { if (!locked.current && !owner.current.busy) owner.current.onCancel() }
  const pick = async () => {
    if (locked.current || owner.current.busy) return
    locked.current = true; setPending('pick'); setError('')
    const revision = generation.current
    try {
      const selected = await props.picker.pick()
      if (!alive.current || revision !== generation.current || !owner.current.open) return
      if (selected !== null) {
        setPath(selected)
        setName(current => current.trim() ? current : selected.replace(/[\\/]+$/u, '').split(/[\\/]/u).at(-1) || t('新项目', 'New project'))
      }
    } catch (failure) {
      if (alive.current && revision === generation.current) setError(t('无法选择文件夹：', 'Could not choose a folder: ') + String(failure instanceof Error ? failure.message : failure))
    } finally {
      if (alive.current && revision === generation.current) { locked.current = false; setPending(null) }
    }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (locked.current || settled.current || owner.current.busy) return
    if (!name.trim()) { setError(t('请输入项目名称。', 'Enter a project name.')); input.current?.focus(); return }
    if (!path) { setError(t('请选择源文件夹。', 'Choose a source folder.')); return }
    locked.current = true; setPending('create'); setError('')
    const revision = generation.current
    try {
      await props.create(path, name.trim())
      if (!alive.current || revision !== generation.current || !owner.current.open) return
      settled.current = true
      owner.current.onPicked(path)
    } catch (failure) {
      if (alive.current && revision === generation.current) setError(failure instanceof ExistingProjectError
        ? t(`此文件夹已属于项目“${failure.title}”，请选择其他文件夹。`, `This folder already belongs to “${failure.title}”. Choose another folder.`)
        : failure instanceof AggregateError ? t('项目名称保存失败，项目已保留在侧栏，请检查连接后重试。', 'The name could not be saved. The project remains in the sidebar; check the connection and retry.')
          : t('创建项目失败：', 'Could not create the project: ') + String(failure instanceof Error ? failure.message : failure))
    } finally {
      if (alive.current && revision === generation.current) { locked.current = false; setPending(null) }
    }
  }
  return <Modal open={props.open} onClose={close} title={t('创建项目', 'Create project')} headless className="openmemfitProjectDialog">
    <form className="openmemfitProjectForm" onSubmit={event => { void submit(event) }} noValidate aria-busy={busy}>
      <header><h2>{t('创建项目', 'Create project')}</h2><button type="button" className="openmemfitProjectClose" aria-label={t('关闭', 'Close')} disabled={busy} onClick={close}><ProjectIcon kind="close" size={18}/></button></header>
      <div className="openmemfitProjectField"><label htmlFor="openmemfit-project-name">{t('项目名称', 'Project name')}</label>
        <input ref={input} id="openmemfit-project-name" data-modal-autofocus placeholder={t('新项目', 'New project')} value={name} disabled={busy} autoComplete="off" onChange={event => { setName(event.target.value); setError('') }}/></div>
      <div className="openmemfitProjectField"><label htmlFor="openmemfit-project-device">{t('设备', 'Device')}</label>
        <div className="openmemfitProjectDevice"><ProjectIcon kind="computer"/><select id="openmemfit-project-device" value="local" disabled={busy} onChange={() => {}}><option value="local">{t('此电脑', 'This computer')}</option></select><ProjectIcon kind="chevron" size={16}/></div></div>
      <div className="openmemfitProjectField"><label>{t('源文件夹', 'Source folder')}</label>
        <button type="button" className="openmemfitProjectFolder" disabled={busy} onClick={() => { void pick() }} aria-label={path ? t('更换文件夹', 'Change folder') : t('选择文件夹', 'Choose folder')}>
          <span className="openmemfitProjectFolderIcon"><ProjectIcon kind="folder" size={24}/></span>
          <strong>{pending === 'pick' ? t('正在选择…', 'Choosing…') : path ? t('更换文件夹', 'Change folder') : t('选择文件夹', 'Choose folder')}</strong>
          {path && <span className="openmemfitProjectPath" title={path}>{path}</span>}
          <span className="openmemfitProjectHint">{t('厦门经侦AI资金分析系统 可读取和编辑此文件夹', '厦门经侦AI资金分析系统 can read and edit this folder')}</span>
        </button></div>
      {error && <p className="openmemfitProjectError" role="alert">{error}</p>}
      <footer><button type="button" className="openmemfitProjectCancel" disabled={busy} onClick={close}>{t('取消', 'Cancel')}</button>
        <button type="submit" className="openmemfitProjectCreate" disabled={busy || !path || !name.trim()}>{pending === 'create' || props.busy ? t('正在创建…', 'Creating…') : t('创建项目', 'Create project')}</button></footer>
    </form>
  </Modal>
}

/** Override only the two project-adoption flows; picking the source folder still uses the native bridge. */
export function registerProjectCreation(ctx: Context, picker: DesktopDirectoryPicker): void {
  ctx.inject(['remote', 'remote.workspace', 'workspaces', 'locale'], inner => {
    const actions: ProjectActions = {
      create: async path => { const result = await inner.remote.workspace.create({ path }); if (!result.ok) throw new Error(result.error.message); return result.value },
      rename: (id, title) => inner.workspaces.rename(id, title),
      discard: id => inner.workspaces.delete(id),
    }
    for (const name of DIRECTORY_FLOW_HOLES) inner.slots.inject(name, () => inner.slots.register({ name, priority: -2, locale: 'openmemfit',
      inject: () => ({ picker, create: (path: string, title: string) => createNamedProject(actions, path, title) }),
    }, ProjectDirectoryFlow))
  })
}

export const OPENMEMFIT_PROJECT_STYLES = `
.openmemfitProjectDialog{padding:0;gap:0;width:512px;max-width:calc(100vw - 40px);max-height:calc(100dvh - 64px);border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);overflow:hidden}
.openmemfitProjectForm{display:flex;flex-direction:column;gap:20px;padding:16px;max-height:inherit;overflow-y:auto;font:inherit}
.openmemfitProjectForm header{display:flex;align-items:center;justify-content:space-between;gap:16px}
.openmemfitProjectForm h2{margin:0;font-size:18px;line-height:28px;font-weight:600}
.openmemfitProjectClose{display:grid;place-items:center;width:28px;height:28px;flex:none;background:transparent;border:0;border-radius:6px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.openmemfitProjectClose:hover,.openmemfitProjectCancel:hover{background:var(--dsw-alias-interactive-bg-hover)}
.openmemfitProjectField{display:flex;flex-direction:column;gap:8px;min-width:0}
.openmemfitProjectField>label{font-size:14px;line-height:20px;font-weight:600}
.openmemfitProjectField input,.openmemfitProjectDevice{box-sizing:border-box;width:100%;height:36px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:inherit;font:inherit}
.openmemfitProjectField input{padding:7px 9px;min-width:0}
.openmemfitProjectField input::placeholder{color:var(--dsw-alias-label-tertiary)}
.openmemfitProjectDevice{position:relative;display:flex;align-items:center;padding:0 10px;gap:8px}
.openmemfitProjectDevice>svg{flex:none;color:var(--dsw-alias-label-secondary);pointer-events:none}
.openmemfitProjectDevice>svg:last-child{position:absolute;right:10px}
.openmemfitProjectDevice select{appearance:none;position:absolute;inset:0;width:100%;padding:0 32px 0 34px;border:0;border-radius:8px;color:inherit;background:transparent;font:inherit;cursor:pointer}
.openmemfitProjectDevice option{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.openmemfitProjectFolder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;min-height:136px;box-sizing:border-box;padding:20px 16px;border:1px dashed var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.openmemfitProjectFolder:hover{background:var(--dsw-alias-interactive-bg-hover)}
.openmemfitProjectFolderIcon{width:40px;height:40px;display:grid;place-items:center;border-radius:50%;background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-secondary)}
.openmemfitProjectFolder strong{font-size:16px;font-weight:600;line-height:22px}
.openmemfitProjectHint{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.openmemfitProjectPath{max-width:100%;overflow-wrap:anywhere;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.openmemfitProjectForm footer{display:flex;justify-content:flex-end;gap:8px}
.openmemfitProjectForm footer button{min-height:32px;padding:5px 10px;border:0;border-radius:6px;font:inherit;font-weight:500;cursor:pointer}
.openmemfitProjectCancel{background:transparent;color:var(--dsw-alias-label-secondary)}
.openmemfitProjectCreate{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}
.openmemfitProjectForm button:disabled,.openmemfitProjectForm select:disabled{opacity:.45;cursor:default}
.openmemfitProjectForm :is(button,input,select):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.openmemfitProjectError{margin:0;color:var(--dsw-alias-state-error-label,#dc5454);font-size:13px;line-height:20px;overflow-wrap:anywhere}
@media(max-height:540px){.openmemfitProjectDialog{max-height:calc(100dvh - 32px)}.openmemfitProjectForm{gap:16px}.openmemfitProjectFolder{min-height:112px}}
`
