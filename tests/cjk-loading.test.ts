import { describe, expect, it, vi } from 'vitest'

describe('per-weight CJK lazy loading', () => {
  it('loads a single weight chunk first and adds others on request', async () => {
    vi.resetModules()
    const brain = await import('../src/brain/index')
    expect(brain.allFonts().map(font => font.id)).toEqual(brain.FONTS.map(font => font.id))
    const bold = await brain.loadCjkFont('noto-sans-sc-bold')
    expect(bold.id).toBe('noto-sans-sc-bold')
    expect(brain.findFont('noto-sans-sc-bold')?.family).toBe('Noto Sans SC')
    expect(brain.findFont('noto-sans-sc-regular')).toBeUndefined()
    expect(brain.findCjkFont(400)?.id).toBe('noto-sans-sc-bold')
    expect(brain.allFonts()).toHaveLength(brain.FONTS.length + 1)

    const one = await brain.loadCjkFonts(['noto-sans-sc-regular'])
    expect(one.map(font => font.id)).toEqual(['noto-sans-sc-regular', 'noto-sans-sc-bold'])
    const all = await brain.loadCjkFonts()
    expect(all.map(font => font.id)).toEqual([
      'noto-sans-sc-regular',
      'noto-sans-sc-medium',
      'noto-sans-sc-bold',
    ])
    expect(brain.findCjkFont(700)?.id).toBe('noto-sans-sc-bold')
    await expect(brain.loadCjkFont('nope')).rejects.toThrow(/unknown CJK font/)
    await expect(brain.loadCjkFonts(['nope'])).rejects.toThrow(/unknown CJK font/)
  })
})
