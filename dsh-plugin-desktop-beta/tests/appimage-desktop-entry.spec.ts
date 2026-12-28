import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { registerAppImageDesktopEntry } from '../src/appimage-desktop-entry.ts'

it('registers the embedded display name for AppImage launches and preserves a user launcher', () => {
  const home = mkdtempSync(join(tmpdir(), 'menta-appimage-desktop-'))
  try {
    const appDir = join(home, 'mount')
    mkdirSync(appDir)
    const executable = join(appDir, 'menta-beta')
    const image = join(home, 'AI 智能体平台 100%.AppImage')
    writeFileSync(image, '')
    const template = '[Desktop Entry]\nName=ai_agent\nExec=AppRun %U\nIcon=menta-beta\nStartupWMClass=menta-beta\n'
    writeFileSync(join(appDir, 'menta-beta.desktop'), template)
    writeFileSync(join(appDir, 'menta-beta.png'), 'icon')
    const data = join(home, 'xdg-data')
    const entry = join(data, 'applications', 'menta-beta.desktop')
    registerAppImageDesktopEntry(executable, home, { XDG_DATA_HOME: data })
    expect(existsSync(entry)).toBe(false)
    registerAppImageDesktopEntry(executable, home, { XDG_DATA_HOME: data, APPIMAGE: image })
    expect(readFileSync(entry, 'utf8')).toContain(`Name=ai_agent\nExec=/usr/bin/env -- "${image.replace('%', '%%')}" %U\nIcon=menta-beta-appimage\nStartupWMClass=menta-beta\n`)
    const moved = join(home, 'new.AppImage')
    writeFileSync(moved, '')
    registerAppImageDesktopEntry(executable, home, { XDG_DATA_HOME: data, APPIMAGE: moved })
    expect(readFileSync(entry, 'utf8')).toContain(`Exec=/usr/bin/env -- "${moved}" %U`)
    writeFileSync(entry, template)
    registerAppImageDesktopEntry(executable, home, { XDG_DATA_HOME: data, APPIMAGE: moved })
    expect(readFileSync(entry, 'utf8')).toBe(template)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
