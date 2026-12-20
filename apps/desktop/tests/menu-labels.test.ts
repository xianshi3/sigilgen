import { describe, expect, it } from 'vitest'
import { menuLabels, PROJECT_URL } from '../src/main/menu-labels'

/**
 * The menu is the one piece of chrome that follows the operating system's language rather than the
 * studio's own language switch. These cases pin the tag matching, including the regional variants.
 */

describe('menuLabels', () => {
  it('uses Chinese for Chinese locales, including regional tags', () => {
    expect(menuLabels('zh-CN').file).toBe('文件')
    expect(menuLabels('zh-CN').newScene).toBe('新建场景')
    expect(menuLabels('zh-CN').open).toBe('打开场景…')
    expect(menuLabels('zh-TW').save).toBe('保存…')
  })

  it('uses English for everything else', () => {
    expect(menuLabels('en-US').file).toBe('File')
    expect(menuLabels('en-US').newScene).toBe('New Scene')
    expect(menuLabels('en-US').open).toBe('Open Scene…')
    expect(menuLabels('fr-FR').file).toBe('File')
    expect(menuLabels('').file).toBe('File')
  })

  it('points Learn More at the repository', () => {
    expect(PROJECT_URL).toBe('https://github.com/xianshi3/sigilgen')
  })
})
