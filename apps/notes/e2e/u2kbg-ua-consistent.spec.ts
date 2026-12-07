/**
 * 内置浏览器报给网站的身份前后一致（task-u2kbg：Google 登录页输完邮箱就拒「此浏览器或应用可能不安全」）。
 * 本机起一个 https 回显服务器，内置浏览器分区走一个本机代理，accounts.google.com 和一个普通网站（cn-ua.test）都连到它，不上真网。
 * 每一页比三处：服务器收到的 User-Agent、Sec-CH-UA 三个头，网页里的 navigator.userAgent、navigator.userAgentData。
 * - 普通网站：Chromium 的样子（Chrome/<大版本>.0.0.0，没有 Electron、软件名），Sec-CH-UA 和网页里的品牌表一字不差；
 * - Google 登录页：原样是 Electron 自己的 UA（打包后带 CanvasNotes/版本），请求头、网页里、网页开的 worker 里都一样；
 * - 直接打开、普通网站跳转（302）过去、网页里真点链接过去、表单 POST 过去（表单内容不丢）、从登录页回普通网站（换回来），都对。
 */
import { expect, type Page, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttps, type Server as HttpsServer } from 'node:https'
import { connect, createServer as createTcp, type AddressInfo, type Server as TcpServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { tempHome } from './net'

let https: HttpsServer
let proxy: TcpServer
let proxyPort = 0
let certDir = ''
const SITE = 'https://cn-ua.test'
const GOOGLE = 'https://accounts.google.com'

test.beforeAll(async () => {
  // 一次性的自签证书（测试里让内置浏览器认它，不进钥匙串）
  certDir = mkdtempSync(join(tmpdir(), 'cn-ua-cert-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(certDir, 'k.pem'), '-out', join(certDir, 'c.pem'), '-days', '1', '-subj', '/CN=cn-ua.test', '-addext', 'subjectAltName=DNS:cn-ua.test,DNS:accounts.google.com'], { stdio: 'ignore' })
  https = createHttps({ key: readFileSync(join(certDir, 'k.pem')), cert: readFileSync(join(certDir, 'c.pem')) }, (req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', `https://${req.headers.host}`)
      // 跳转的回应里顺带设 cookie（Google 登录完就是这样一路跳回去的）：停下跳转重新开以后 cookie 也要在
      if (url.pathname === '/go-google') {
        res.writeHead(302, { location: `${GOOGLE}/after-redirect`, 'set-cookie': 'from=site; Path=/; Secure' })
        return res.end()
      }
      if (url.pathname === '/go-site') {
        res.writeHead(302, { location: `${SITE}/after-login`, 'set-cookie': 'sid=abc; Path=/; Secure; HttpOnly' })
        return res.end()
      }
      const seen = { host: req.headers.host, path: url.pathname, method: req.method, body, cookie: req.headers.cookie ?? '', order: req.rawHeaders.filter((_, i) => i % 2 === 0).map((k) => k.toLowerCase()), ua: req.headers['user-agent'], ch: req.headers['sec-ch-ua'], mobile: req.headers['sec-ch-ua-mobile'], platform: req.headers['sec-ch-ua-platform'] }
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(
        `<title>${url.pathname}</title><pre id="seen">${JSON.stringify(seen).replace(/</g, '\\u003c')}</pre>` +
          `<p><a id="to-google" href="${GOOGLE}/from-link" style="display:block;width:300px;height:40px;background:#ddd">登录</a></p>` +
          `<form id="f" method="post" action="${GOOGLE}/from-form"><input name="who" value="probe"><button id="send" style="width:200px;height:40px">提交</button></form>`,
      )
    })
  })
  await new Promise<void>((r) => https.listen(0, '127.0.0.1', r))
  const httpsPort = (https.address() as AddressInfo).port
  // 本机代理：只认 CONNECT，两个网站都连到回显服务器
  proxy = createTcp((sock) => {
    sock.once('data', (b) => {
      const first = b.toString('latin1').split('\r\n')[0] ?? ''
      if (!/^CONNECT (cn-ua\.test|accounts\.google\.com):443 /.test(first)) return sock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      const up = connect(httpsPort, '127.0.0.1', () => {
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        sock.pipe(up).pipe(sock)
      })
      up.on('error', () => sock.destroy())
    })
    sock.on('error', () => undefined)
  })
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r))
  proxyPort = (proxy.address() as AddressInfo).port
})
test.afterAll(async () => {
  await new Promise<void>((r) => https.close(() => r()))
  await new Promise<void>((r) => proxy.close(() => r()))
  rmSync(certDir, { recursive: true, force: true })
})

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('webview') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

async function start(): Promise<Running> {
  const run = await launch({ 'a.md': 'a\n' }, tempHome())
  await run.app.evaluate(async ({ session }, port) => {
    const ses = session.fromPartition('persist:web')
    await ses.setProxy({ proxyRules: `https=127.0.0.1:${port}`, proxyBypassRules: '<local>' })
    ses.setCertificateVerifyProc((r, cb) => cb(r.hostname === 'cn-ua.test' || r.hostname === 'accounts.google.com' ? 0 : -3))
  }, proxyPort)
  await rail(run.page).getByRole('button', { name: '网页' }).click()
  return run
}

/** 地址栏打开一个网址，等到停在 path（跳转了就是跳转后的） */
async function open(page: Page, url: string, path = new URL(url).pathname) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
  await expect(web(page).locator('webview')).toBeVisible()
  await settled(page, path)
}

async function settled(page: Page, path: string) {
  await expect.poll(() => guest(page, 'document.readyState + location.pathname').catch(() => ''), { timeout: 15_000 }).toBe(`complete${path}`)
}

interface Seen {
  host: string
  path: string
  method: string
  body: string
  cookie: string
  /** 请求头的先后（小写） */
  order: string[]
  ua: string
  ch?: string
  mobile?: string
  platform?: string
}
interface Js {
  ua: string
  brands: { brand: string; version: string }[]
  mobile: boolean
  platform: string
  full: { brand: string; version: string }[]
}

/** 这一页的三处：服务器收到的头、网页里的 UA、userAgentData */
async function look(page: Page): Promise<{ seen: Seen; js: Js }> {
  return (await guest(
    page,
    `(async () => {
      const d = navigator.userAgentData
      const hi = await d.getHighEntropyValues(['fullVersionList'])
      return { seen: JSON.parse(document.getElementById('seen').textContent), js: { ua: navigator.userAgent, brands: d.brands, mobile: d.mobile, platform: d.platform, full: hi.fullVersionList } }
    })()`,
  )) as { seen: Seen; js: Js }
}

/** 三处一致：请求头的 UA = 网页里的；Sec-CH-UA = 网页里的品牌表；平台、手机与否一样；UA 里的 Chrome 大版本 = Chromium 品牌的版本 */
function consistent({ seen, js }: { seen: Seen; js: Js }) {
  expect(seen.ua).toBe(js.ua)
  // 头的先后照 Chromium：Sec-CH-UA 三个在前，UA 在 Accept 前（UA 挪到最后时 Google 每次都先要输验证码，2026-11-28 实测）
  const at = (k: string) => seen.order.indexOf(k)
  expect(at('sec-ch-ua')).toBeGreaterThanOrEqual(0)
  expect([at('sec-ch-ua'), at('sec-ch-ua-mobile'), at('sec-ch-ua-platform'), at('user-agent'), at('accept')]).toEqual([...[at('sec-ch-ua'), at('sec-ch-ua-mobile'), at('sec-ch-ua-platform'), at('user-agent'), at('accept')]].sort((a, b) => a - b))
  expect(seen.ch).toBe(js.brands.map((b) => `"${b.brand}";v="${b.version}"`).join(', '))
  expect(seen.mobile).toBe(js.mobile ? '?1' : '?0')
  expect(seen.platform).toBe(`"${js.platform}"`)
  const chromium = js.brands.find((b) => b.brand === 'Chromium')!
  expect(seen.ua).toContain(`Chrome/${chromium.version}.`)
  // 没有冒充别的浏览器：品牌表里只有 Chromium 和凑数的那个
  expect(js.brands.map((b) => b.brand).filter((b) => b !== 'Chromium')).toEqual([expect.stringMatching(/^Not.A.Brand$/)])
}

async function plainChromium(run: Running, l: { seen: Seen; js: Js }) {
  const major = l.js.brands.find((b) => b.brand === 'Chromium')!.version
  expect(l.seen.ua).toMatch(new RegExp(`^Mozilla/5\\.0 \\([^)]+\\) AppleWebKit/537\\.36 \\(KHTML, like Gecko\\) Chrome/${major}\\.0\\.0\\.0 Safari/537\\.36$`))
  expect((await workers(run.page)).dedicated).toBe(l.js.ua)
}

/** Google 登录页：原样是 Electron 自己的 UA（完整的 Chrome 版本 + Electron），和共享 worker 里读到的也一样 */
async function honest(run: Running, l: { seen: Seen; js: Js }) {
  const full = l.js.full.find((b) => b.brand === 'Chromium')!.version
  expect(l.seen.ua).toBe(await run.app.evaluate(({ app }) => app.userAgentFallback))
  expect(l.seen.ua).toMatch(new RegExp(` Chrome/${full.replace(/\./g, '\\.')} Electron/[\\d.]+ Safari/537\\.36$`))
  expect(await workers(run.page)).toEqual({ dedicated: l.js.ua, shared: l.js.ua })
}

/** 网页开的 worker 里读到的 UA（专用 worker 跟网页走；共享 worker 用的是 Electron 自己的） */
async function workers(page: Page): Promise<{ dedicated: string; shared: string }> {
  return guest(
    page,
    `(async () => {
      const url = URL.createObjectURL(new Blob(['onmessage = () => postMessage(navigator.userAgent); onconnect = (e) => e.ports[0].postMessage(navigator.userAgent)'], { type: 'text/javascript' }))
      const dedicated = await new Promise((ok) => { const w = new Worker(url); w.onmessage = (e) => ok(e.data); w.postMessage(1) })
      const shared = await new Promise((ok) => { const w = new SharedWorker(url); w.port.onmessage = (e) => ok(e.data); w.port.start() })
      return { dedicated, shared }
    })()`,
  ) as Promise<{ dedicated: string; shared: string }>
}

/** 网页里真点一个元素（原生鼠标事件发给网页） */
async function click(run: Running, sel: string) {
  const r = (await guest(run.page, `(() => { const b = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`)) as { x: number; y: number }
  await run.app.evaluate(({ webContents }, r) => {
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
    wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y })
    wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 })
  }, r)
}

test('普通网站是 Chromium、Google 登录页如实说是 Electron，每一页 UA、Sec-CH-UA、userAgentData 三处一致', async () => {
  const run = await start()
  try {
    // 普通网站
    await open(run.page, `${SITE}/plain`)
    let l = await look(run.page)
    expect(l.seen.host).toBe('cn-ua.test')
    consistent(l)
    await plainChromium(run, l)

    // 直接打开 Google 登录页
    await open(run.page, `${GOOGLE}/direct`)
    l = await look(run.page)
    expect(l.seen.host).toBe('accounts.google.com')
    consistent(l)
    await honest(run, l)

    // 回普通网站：换回 Chromium 的样子
    await open(run.page, `${SITE}/back`)
    l = await look(run.page)
    consistent(l)
    await plainChromium(run, l)

    // 普通网站 302 跳到登录页
    await open(run.page, `${SITE}/go-google`, '/after-redirect')
    l = await look(run.page)
    expect(l.seen.host).toBe('accounts.google.com')
    consistent(l)
    await honest(run, l)

    // 登录页 302 跳回普通网站：换回 Chromium 的样子，跳转回应里设的 cookie 留着
    await open(run.page, `${GOOGLE}/go-site`, '/after-login')
    l = await look(run.page)
    expect(l.seen.host).toBe('cn-ua.test')
    expect(l.seen.cookie).toBe('from=site')
    consistent(l)
    await plainChromium(run, l)
    await open(run.page, `${GOOGLE}/check`)
    l = await look(run.page)
    expect(l.seen.cookie).toBe('sid=abc')
    consistent(l)
    await honest(run, l)

    // 普通网站上真点「登录」链接
    await open(run.page, `${SITE}/with-link`)
    await click(run, '#to-google')
    await settled(run.page, '/from-link')
    l = await look(run.page)
    consistent(l)
    await honest(run, l)

    // 普通网站上的表单 POST 到登录页：导航不被打断，表单内容送到
    await open(run.page, `${SITE}/with-form`)
    await click(run, '#send')
    await settled(run.page, '/from-form')
    l = await look(run.page)
    expect(l.seen.method).toBe('POST')
    expect(l.seen.body).toBe('who=probe')
    consistent(l)
    await honest(run, l)

    // 登录页上点链接再回普通网站（后退）：换回来
    await run.page.evaluate(() => (document.querySelector('webview') as unknown as { goBack(): void }).goBack())
    await settled(run.page, '/with-form')
    l = await look(run.page)
    consistent(l)
    await plainChromium(run, l)
  } finally {
    await run.close()
  }
})
