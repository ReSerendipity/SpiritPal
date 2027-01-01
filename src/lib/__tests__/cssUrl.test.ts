// cssUrl 单测 — 回归 2026-09-13「切换宠物后角色不可见」根因
// 无引号 CSS url-token 含空白会被 CSSOM 判非法并整条丢弃，故所有拼进 CSS 的资源路径必须经 cssUrl
import { describe, it, expect } from 'vitest'
import { assetUrl, cssUrl } from '../render/cssUrl'

describe('cssUrl', () => {
  it('should quote and percent-encode paths containing spaces', () => {
    expect(cssUrl('/pets/shimeji/Hu Tao.png')).toBe('url("/pets/shimeji/Hu%20Tao.png")')
  })

  it('should keep space-free asset paths intact inside quotes', () => {
    expect(cssUrl('/pets/doro/spritesheet.webp')).toBe('url("/pets/doro/spritesheet.webp")')
  })

  it('should not double-encode already percent-encoded paths', () => {
    expect(cssUrl('/pets/shimeji/The%20Chosen%20One.png')).toBe('url("/pets/shimeji/The%20Chosen%20One.png")')
  })

  it('should encode non-ASCII characters', () => {
    expect(cssUrl('/pets/多罗/a.png')).toBe('url("/pets/%E5%A4%9A%E7%BD%97/a.png")')
  })

  it('should escape double quotes in pre-encoded paths', () => {
    expect(cssUrl('/pets/a"b%20c.png')).toBe('url("/pets/a\\"b%20c.png")')
  })

  it('should escape backslashes in pre-encoded paths', () => {
    expect(cssUrl('C:\\pets\\a%20b.png')).toBe('url("C:\\\\pets\\\\a%20b.png")')
  })

  it('should return none for empty or blank paths', () => {
    expect(cssUrl('')).toBe('none')
    expect(cssUrl('   ')).toBe('none')
    expect(cssUrl(undefined)).toBe('none')
    expect(cssUrl(null)).toBe('none')
  })

  it('should never emit a bare url token that can carry whitespace', () => {
    const risky = ['/pets/shimeji/Blooky Shimeji.png', '/pets/shimeji/Puro the Latex Wolf Shimeji.png']
    for (const p of risky) {
      expect(cssUrl(p)).toMatch(/^url\("/)
      expect(cssUrl(p)).not.toMatch(/^url\([^"']/)
    }
  })

  it('should survive CSSOM assignment (jsdom round-trip keeps the declaration)', () => {
    const el = document.createElement('div')
    el.style.backgroundImage = cssUrl('/pets/shimeji/Gengar Shimeji.png')
    expect(el.style.backgroundImage).toContain('Gengar%20Shimeji.png')
  })
})

// assetUrl 单测 — <img src> 等 URL 属性的百分号编码净化（CodeQL js/xss-through-dom #217）
describe('assetUrl', () => {
  it('should percent-encode spaces and non-ASCII characters', () => {
    expect(assetUrl('/pets/shimeji/Hu Tao.png')).toBe('/pets/shimeji/Hu%20Tao.png')
    expect(assetUrl('/pets/多罗/a.png')).toBe('/pets/%E5%A4%9A%E7%BD%97/a.png')
  })

  it('should keep already percent-encoded paths without double-encoding', () => {
    expect(assetUrl('/pets/shimeji/The%20Chosen%20One.png')).toBe('/pets/shimeji/The%20Chosen%20One.png')
  })

  it('should encode metacharacters so they cannot break out of the URL context', () => {
    const out = assetUrl('/pets/a"b<c>d e.png')
    expect(out).toBe('/pets/a%22b%3Cc%3Ed%20e.png')
    expect(out).not.toMatch(/["<>\s]/)
  })

  it('should encode a literal percent sign that is not an escape sequence', () => {
    expect(assetUrl('/pets/100%.png')).toBe('/pets/100%25.png')
  })

  it('should keep plain paths intact', () => {
    expect(assetUrl('/pets/doro/spritesheet.webp')).toBe('/pets/doro/spritesheet.webp')
  })
})
