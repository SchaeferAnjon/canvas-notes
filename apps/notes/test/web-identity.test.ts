import { expect, it } from 'vitest'
import { chromiumBrands, identityOf, isSigninUrl } from '../src/main/web/identity'

const FALLBACK = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) CanvasNotes/0.5.15 Chrome/156.0.8078.100 Electron/45.3.2 Safari/537.36'
const V = { chrome: '156.0.8078.100' }

it('一般网站：Chromium 现在的写法，只带大版本，没有 Electron 和软件名', () => {
  expect(identityOf(FALLBACK, V, 'darwin').site).toBe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36')
})

it('Google 登录页：原样用 Electron 自己的 UA（共享 worker 里也是它）', () => {
  expect(identityOf(FALLBACK, V, 'darwin').signin).toBe(FALLBACK)
  // 开发时 Electron 给的 UA 没带软件名
  const dev = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.100 Electron/45.3.2 Safari/537.36'
  expect(identityOf(dev, V, 'darwin')).toEqual({ ...identityOf(FALLBACK, V, 'darwin'), signin: dev })
})

it('Sec-CH-UA：和 Chromium 156 网页里 navigator.userAgentData 读到的一样（2026-11-28 实测）', () => {
  expect(chromiumBrands(156)).toEqual([
    { brand: 'Not:A-Brand', version: '8' },
    { brand: 'Chromium', version: '156' },
  ])
  expect(identityOf(FALLBACK, V, 'darwin').hints).toEqual({
    'sec-ch-ua': '"Not:A-Brand";v="8", "Chromium";v="156"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"macOS"',
  })
  expect(identityOf(FALLBACK.replace('Macintosh; Intel Mac OS X 10_15_7', 'Windows NT 10.0; Win64; x64'), V, 'win32').hints['sec-ch-ua-platform']).toBe('"Windows"')
})

it('品牌表的顺序、凑数的字随大版本变（Chromium 的算法）', () => {
  expect(chromiumBrands(157)).toEqual([
    { brand: 'Chromium', version: '157' },
    { brand: 'Not-A.Brand', version: '99' },
  ])
})

it('只有 https 的 accounts.google.com 算 Google 登录页', () => {
  expect(isSigninUrl('https://accounts.google.com/v3/signin/identifier?hl=zh-CN')).toBe(true)
  expect(isSigninUrl('http://accounts.google.com/')).toBe(false)
  expect(isSigninUrl('https://myaccount.google.com/')).toBe(false)
  expect(isSigninUrl('https://accounts.google.com.evil.example/')).toBe(false)
  expect(isSigninUrl('https://www.youtube.com/')).toBe(false)
  expect(isSigninUrl('不是网址')).toBe(false)
})

it('认不出 Electron 给的 UA 就报错，不悄悄拼一个', () => {
  expect(() => identityOf('奇怪的 UA', V, 'darwin')).toThrow('认不出')
  expect(() => identityOf(FALLBACK.replace(' Electron/45.3.2', ''), V, 'darwin')).toThrow('没有 Electron')
})
