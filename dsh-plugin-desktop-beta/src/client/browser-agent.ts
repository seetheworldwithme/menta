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
      const views = new Map<Element, () => void>()
      const publish = () => {
        for (const [element, dispose] of views)
          if (!element.isConnected) {
            dispose()
            views.delete(element)
          }
        const inventory = sidebar.openTabs.getSnapshot()
        const tabs = [...document.querySelectorAll('webview[name]')].flatMap((element) => {
          if (!views.has(element)) {
            const ready = () => publish()
            element.addEventListener('dom-ready', ready)
            views.set(element, () => element.removeEventListener('dom-ready', ready))
          }
          const tabId = element.closest<HTMLElement>('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
          const owner = element.closest<HTMLElement>('[data-sidebar-right-session]')?.dataset.sidebarRightSession
          const record = inventory.find(
            (row) => row.sessionId === owner && row.tabId === tabId && row.kind === 'browser'
          )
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
        attributeFilter: [
          'name',
          'data-sidebar-right-tab',
          'data-sidebar-right-session',
          'hidden',
          'data-dockkit-pane-active',
          'data-dockkit-float-active'
        ]
      })
      const unsubscribe = sidebar.openTabs.subscribe(publish)
      const stop = bridge.onBrowserOpen!((request) => {
        if (request.action === 'open')
          sidebar.openTabIn(request.owner as SessionId, 'browser', { params: { url: request.url } })
        else if (request.action === 'focus' && request.tabId && sidebar.mounted.getSnapshot() === request.owner)
          sidebar.focus(request.tabId as TabId)
        else if (request.action === 'close' && request.tabId)
          sidebar.closeIn(request.owner as SessionId, request.tabId as TabId)
        publish()
      })
      publish()
      return () => {
        for (const dispose of views.values()) dispose()
        observer.disconnect()
        unsubscribe()
        stop()
        void bridge.syncBrowserTabs!([]).catch(() => {})
      }
    })
  )
}
