/** Native requests use the existing Sidebar controller and its stable ownership markers. */
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import type { Context } from '@deepseek-ai/cordis'
import type { TabId } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '../desktop-contract.ts'
export function registerAgentBrowser(ctx: Context): void {
  const bridge = window.desktopNext
  if (!bridge?.onBrowserOpen || !bridge.syncBrowserTabs) return
  ctx.inject(['sidebarRight'], (inner) =>
    inner.effect(() => {
      const sidebar = inner.sidebarRight
      const publish = () => {
        const inventory = sidebar.openTabs.getSnapshot()
        const tabs = [...document.querySelectorAll('webview[name]')].flatMap((element) => {
          const tabId = element.closest<HTMLElement>('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
          const record = inventory.find((row) => row.tabId === tabId && row.kind === 'browser')
          const lease = element.getAttribute('name')
          return record && lease
            ? [
                {
                  lease,
                  owner: record.sessionId,
                  tabId: record.tabId,
                  active:
                    !element.closest('[hidden]') &&
                    !!element
                      .closest('[data-dockkit-content]')
                      ?.matches('[data-dockkit-pane-active], [data-dockkit-float-active]')
                }
              ]
            : []
        })
        void bridge.syncBrowserTabs!(tabs).catch(() => {})
      }
      const observer = new MutationObserver(publish)
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'data-dockkit-pane-active', 'data-dockkit-float-active']
      })
      const unsubscribe = sidebar.openTabs.subscribe(publish)
      const stop = bridge.onBrowserOpen!((request) => {
        if (request.action === 'open')
          sidebar.openTabIn(request.owner as SessionId, 'browser', { params: { url: request.url } })
        else if (request.action === 'focus' && request.tabId) sidebar.focus(request.tabId as TabId)
        else if (request.action === 'close' && request.tabId)
          sidebar.closeIn(request.owner as SessionId, request.tabId as TabId)
        publish()
      })
      publish()
      return () => {
        observer.disconnect()
        unsubscribe()
        stop()
        void bridge.syncBrowserTabs!([]).catch(() => {})
      }
    })
  )
}
