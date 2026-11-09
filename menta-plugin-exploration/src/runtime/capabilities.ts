/** Reuse Host implementations; never expose task administration, delegation or permission-changing tools to Workers. */
export const workerNativeTools = [
  'bash', 'pwsh', 'read', 'write', 'edit', 'apply_patch', 'glob', 'grep', 'read_image',
  'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_dialog', 'browser_fill', 'browser_press',
  'browser_scroll', 'browser_back', 'browser_forward', 'browser_wait', 'browser_tabs', 'browser_switch_tab',
  'browser_open_tab', 'browser_close_tab', 'browser_screenshot', 'browser_evaluate', 'browser_console_messages',
] as const
export function selectWorkerTools(available: readonly string[], requested: readonly string[] = workerNativeTools): string[] {
  return available.filter(name => workerNativeTools.includes(name as typeof workerNativeTools[number]) && requested.includes(name))
}
