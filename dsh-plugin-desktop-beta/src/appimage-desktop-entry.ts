import { constants, copyFileSync, existsSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { atomicText, privateDirectory, readPrivateFile } from './private-files.ts'

const DESKTOP_FILENAME = 'menta-beta.desktop'
const MANAGED_ENTRY = 'X-Menta-AppImage=true'

/** 双击 AppImage 时，让桌面环境能按窗口类找到中文应用名和图标。 */
export function registerAppImageDesktopEntry(executable: string, userHome: string, env: NodeJS.ProcessEnv): void {
  const image = env.APPIMAGE
  if (image === undefined || !isAbsolute(image) || !/\.appimage$/iu.test(image) || /[=\t\r\n\0]/u.test(image) || !existsSync(image)) return
  const appDir = dirname(executable)
  const template = readPrivateFile(join(appDir, DESKTOP_FILENAME))
  if (template === undefined || !/^Exec=AppRun %U$/mu.test(template)) return

  const dataHome = env.XDG_DATA_HOME && isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : join(userHome, '.local', 'share')
  const entryPath = join(dataHome, 'applications', DESKTOP_FILENAME)
  const current = readPrivateFile(entryPath)
  if (current !== undefined && !current.split('\n').includes(MANAGED_ENTRY)) return

  const iconDirectory = join(dataHome, 'icons', 'hicolor', '512x512', 'apps')
  const iconName = 'menta-beta-appimage'
  const iconPath = join(iconDirectory, `${iconName}.png`)
  if (!existsSync(iconPath)) {
    privateDirectory(iconDirectory)
    try { copyFileSync(join(appDir, 'menta-beta.png'), iconPath, constants.COPYFILE_EXCL) }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause }
  }
  // 桌面入口先解码字符串反斜杠，再解析 Exec 引号和百分号字段。
  const quoted = image.replace(/[\\"$`%]/gu, character => character === '%' ? '%%' : `\\${character}`).replaceAll('\\', '\\\\')
  // GLib 会在展开 %% 前检查第一个可执行文件，用 env 转交 AppImage 路径。
  const entry = template.replace(/^Exec=AppRun %U$/mu, () => `Exec=/usr/bin/env -- "${quoted}" %U`)
    .replace(/^Icon=.*$/mu, `Icon=${iconName}`)
  const updated = `${entry.trimEnd()}\n${MANAGED_ENTRY}\n`
  if (updated !== current) atomicText(entryPath, updated)
}
