import { useState } from 'react'
import { useDesktopState } from './desktop-state.ts'
import type { NextSettingsAdapter } from './settings-adapter.ts'
import './activation.css'

export function ActivationSettings({ adapter, language }: { adapter: NextSettingsAdapter; language: string }) {
  const state = useDesktopState(adapter)
  const license = state?.license
  const zh = language.startsWith('zh'), t = (cn: string, en: string) => zh ? cn : en
  const [token, setToken] = useState(''), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [failure, setFailure] = useState('')
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    setFailure(''); setCopied(false)
    try { await adapter.command({ type: 'copy-activation-device' }); setCopied(true) }
    catch { setFailure(t('复制失败，请选中文本手动复制。', 'Could not copy. Select the text and copy it manually.')) }
  }
  const errors: Record<string, string> = {
    'invalid-license': t('激活码无效或已被修改。', 'The license is invalid or has been modified.'),
    'device-mismatch': t('设备不匹配，请使用为当前设备签发的激活码，并检查绑定网卡是否启用。', 'The device does not match. Use a license for this device and enable its bound network adapter.'),
    'expired-license': t('此激活码已过期。', 'This license has expired.'),
    'not-started': t('此激活码尚未到生效时间。', 'This license is not valid yet.'),
    'shorter-license': t('此激活码的到期时间未超过当前授权，无需重复激活。', 'This license does not extend your current access.'),
    'clock-error': t('系统时间异常，请校准时间后重启应用。', 'Correct the system clock and restart the app.'),
    'storage-error': t('无法读取或保存激活信息。请检查系统密钥存储和目录权限，或重新输入有效激活码。', 'Activation storage is unavailable. Check system key storage and directory permissions, or enter a valid license.'),
    'no-device': t('未检测到可绑定的网卡，请启用物理网卡后重启。', 'Enable a network adapter and restart the app.'),
  }
  const submit = async () => {
    setBusy(true); setFailure(''); setMessage('')
    try {
      await adapter.command({ type: 'activate-license', license: token.trim() })
      setToken(''); setMessage(t('激活成功。', 'Activation successful.'))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      const code = Object.keys(errors).find(code => detail.includes(code))
      setFailure(code ? errors[code]! : t('激活失败，请检查激活码后重试。', 'Activation failed. Check the license and try again.'))
    } finally { setBusy(false) }
  }
  return <section className="localbuddyActivation" data-desktop-activation="">
    <h2>{t('激活', 'Activation')}</h2>
    <p>{t('首次启动可免费试用 30 天。试用或授权到期后，需要激活才能继续使用。', 'Your first launch starts a 30-day free trial. Activate after your trial or license expires to continue using the app.')}</p>
    {!license ? <p role="status">{t('正在读取激活状态…', 'Loading activation status…')}</p> : <>
      <p role="status">{license.status === 'trial' ? t('免费试用中', 'Free trial') : license.status === 'active' ? t('已激活', 'Activated') : license.status === 'expired' ? t('已到期，请激活后继续使用', 'Access expired. Activate to continue.') : errors[license.status]}</p>
      {license.expiresAt !== null && <p>{t('到期时间：', 'Expires: ')}{new Date(license.expiresAt).toLocaleString(zh ? 'zh-CN' : 'en-US')}{license.allowed && ` · ${t('剩余', 'Remaining')} ${license.remainingDays} ${t('天', 'days')}`}</p>}
      <label htmlFor="activation-device">{t('设备码（发送给管理员以获取激活码）', 'Device code (send to the license issuer)')}</label>
      <div className="localbuddyActivationCopyRow">
        <input id="activation-device" value={license.device} readOnly onFocus={event => event.target.select()} />
        <button type="button" disabled={!license.device} onClick={() => { void copy() }}>{t('复制设备码', 'Copy device code')}</button>
      </div>
      {copied && <p role="status">{t('设备码已复制。', 'Device code copied.')}</p>}
    </>}
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <label htmlFor="activation-license">License</label>
      <textarea id="activation-license" value={token} onChange={event => setToken(event.target.value)} maxLength={4096} rows={4} placeholder={t('请输入激活码', 'Enter your license')} disabled={busy} autoComplete="off" spellCheck={false} />
      <button type="submit" className="dshDesktopSettingsButton" disabled={busy || !token.trim() || !license?.device}>{busy ? t('正在激活…', 'Activating…') : t('激活', 'Activate')}</button>
    </form>
    {failure && <p role="alert">{failure}</p>}
    {message && <p role="status">{message}</p>}
  </section>
}
