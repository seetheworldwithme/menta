/** Built-in Desktop languages and the native-menu copy. */
const en = { application: 'Application', edit: 'Edit', menuBar: 'Application menu',
  undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', delete: 'Delete', selectAll: 'Select All',
  view: 'View', reload: 'Reload', forceReload: 'Force Reload', toggleDevTools: 'Toggle Developer Tools',
  actualSize: 'Actual Size', zoomIn: 'Zoom In', zoomOut: 'Zoom Out', toggleFullScreen: 'Toggle Full Screen',
  window: 'Window', minimize: 'Minimize', close: 'Close' }
const zh: typeof en = { application: '应用', edit: '编辑', menuBar: '应用菜单',
  undo: '撤销', redo: '重做', cut: '剪切', copy: '复制', paste: '粘贴', delete: '删除', selectAll: '全选',
  view: '视图', reload: '重新载入', forceReload: '强制重新载入', toggleDevTools: '切换开发者工具',
  actualSize: '实际大小', zoomIn: '放大', zoomOut: '缩小', toggleFullScreen: '切换全屏',
  window: '窗口', minimize: '最小化', close: '关闭' }

/** 原生菜单文案；`preload-menu` 的 Windows 自绘菜单栏与 Linux 菜单栏共用。 */
export type MenuMessages = typeof en

/** Follow the OS preference order, using the same primary-language match as the official frontend. */
export function preferredDesktopLocale(languages: readonly string[]): 'zh' | 'en' {
  for (const language of languages) {
    const primary = language.toLowerCase().replaceAll('_', '-').split('-')[0]
    if (primary === 'zh' || primary === 'en') return primary
  }
  return 'en'
}

export function resolveDesktopLocale(language: string) {
  return { messages: language.toLowerCase().startsWith('zh') ? zh : en }
}
