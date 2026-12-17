/**
 * 真的自动更新一次（打好的发布包，同一张 Developer ID 签的两个版本）：旧版查本机的更新服务器、差量下好新版、底栏出「重启更新」，
 * 退出时 Squirrel 把 .app 换成新版，签名照样过，新版起得来。窗口一直不上屏（测试模式）。没给下面两个就跳过：
 *   CN_UPDATE_OLD=<旧版的 release/<版本>/mac>   要里面的 Canvas Notes.app、zip 和 zip.blockmap（上一版发布的那份）
 *   CN_UPDATE_DIR=<新版的 release/<版本>/mac>   要里面的 latest-mac.yml、zip 和 zip.blockmap
 * 不点「重启更新」：那样是系统重新打开新版，不带测试开关，会上屏、用用户真的设置；退出时装上走的是同一段 Squirrel。
 * 旧版先拷到临时文件夹再开，原来那份不动。更新缓存（electron-updater 的和 Squirrel 的）跟着 HOME、CFFIXED_USER_HOME 放临时家目录，
 * 不碰用户 ~/Library（用户自己装的画布笔记也用那两个文件夹）。缓存里先放好旧版的 zip，和上次也是自动更新上来的一样，这样才走差量。
 */
import { _electron as electron, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const OLD = process.env.CN_UPDATE_OLD
const DIR = process.env.CN_UPDATE_DIR
test.skip(!OLD || !DIR, '只在测真更新时跑（CN_UPDATE_OLD、CN_UPDATE_DIR）')

const versionOf = (app: string) => readFileSync(join(app, 'Contents/Info.plist'), 'utf8').match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)![1]!
/** 用户 ~/Library 里那两个更新文件夹现在的样子：测试前后要一样 */
const real = () =>
  ['@cnnotes-updater', 'com.jiazonghan.canvasnotes.ShipIt'].map((d) => {
    const p = join(homedir(), 'Library/Caches', d)
    return existsSync(p) ? [statSync(p).mtimeMs, ...readdirSync(p).map((f) => `${f}:${statSync(join(p, f)).mtimeMs}`)].join(' ') : '没有'
  })

test('旧版查到新版、差量下好、退出时换成新版，签名照样过', async () => {
  test.setTimeout(300_000)
  const want = readFileSync(join(DIR!, 'latest-mac.yml'), 'utf8').match(/^version: (.+)$/m)![1]!.trim()
  const root = mkdtempSync(join(tmpdir(), 'cn-upd-'))
  const app = join(root, 'Canvas Notes.app')
  execFileSync('ditto', [join(OLD!, 'mac-arm64/Canvas Notes.app'), app])
  const from = versionOf(app)
  expect(from).not.toBe(want)
  const before = real()

  // 本机的更新服务器：照 GitHub 的样子认几段一起要的 Range（回 206 multipart/byteranges，不认就会整包重下）；旧版的 blockmap 也给
  let sent = 0
  const asked: string[] = []
  const server = createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url!, 'http://x').pathname).slice(1)
    const f = [join(DIR!, name), join(OLD!, name)].find((p) => existsSync(p) && statSync(p).isFile())
    asked.push(`${req.method} ${name}${req.headers.range ? ` ${req.headers.range.split(',').length} 段` : ''}`)
    if (!f || name.includes('..')) return void res.writeHead(404).end()
    const size = statSync(f).size
    const ranges = req.headers.range?.replace('bytes=', '').split(',').map((r) => r.trim().split('-').map(Number) as [number, number])
    const count = (n: number) => void (name.endsWith('.zip') && (sent += n))
    if (!ranges) {
      count(size)
      res.writeHead(200, { 'content-length': size })
      return void createReadStream(f).pipe(res)
    }
    const raw = readFileSync(f)
    const parts = ranges.map(([a, b]) => ({ a, b: b || size - 1, body: raw.subarray(a, (b || size - 1) + 1) }))
    count(parts.reduce((n, p) => n + p.body.length, 0))
    if (parts.length === 1) {
      const p = parts[0]!
      res.writeHead(206, { 'content-length': p.body.length, 'content-range': `bytes ${p.a}-${p.b}/${size}` })
      return void res.end(p.body)
    }
    const mark = 'cn-update-part'
    const out = Buffer.concat([...parts.flatMap((p) => [Buffer.from(`\r\n--${mark}\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${p.a}-${p.b}/${size}\r\n\r\n`), p.body]), Buffer.from(`\r\n--${mark}--\r\n`)])
    res.writeHead(206, { 'content-type': `multipart/byteranges; boundary=${mark}`, 'content-length': out.length })
    res.end(out)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))

  const vault = join(root, '测试库')
  execFileSync('git', ['init', '-q', '-b', 'main', vault])
  writeFileSync(join(vault, '随手.md'), '# 随手\n\n第一段。\n')
  execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=t@example.com', 'add', '-A'])
  execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', '样本'])
  const home = join(root, 'home')
  const cache = join(home, 'Library/Caches/@cnnotes-updater')
  mkdirSync(cache, { recursive: true })
  copyFileSync(join(OLD!, `CanvasNotes-${from}-mac-arm64.zip`), join(cache, 'update.zip'))
  const env = {
    ...process.env,
    HOME: home,
    CFFIXED_USER_HOME: home,
    CN_E2E: '1',
    CN_NO_AX: '1',
    CN_QUICK_KEY: 'Alt+Command+Shift+F19',
    CN_VAULT: vault,
    CN_USER_DATA: join(root, 'user-data'),
    CN_TRASH_DIR: join(root, 'trash'),
    CN_ICLOUD_CONTAINER: join(root, 'icloud'),
  }
  const exe = join(app, 'Contents/MacOS/Canvas Notes')
  try {
    const old = await electron.launch({ executablePath: exe, env: { ...env, CN_UPDATE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` } })
    const page = await old.firstWindow()
    await expect(page.locator('.vault b')).toHaveText('测试库')
    expect(await old.evaluate(({ app }) => app.getVersion())).toBe(from)
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '一般', exact: true }).click()
    await page.locator('[data-row="checkNow"]').getByRole('button', { name: '立即检查' }).click()
    // 下好、Squirrel 验过签才出「重启更新」
    const bar = page.getByTestId('update-bar')
    await expect(bar).toContainText(want, { timeout: 180_000 })
    await page.keyboard.press('Escape')
    console.log(`UPDATE ${from} → ${want}：zip 传了 ${(sent / 1e6).toFixed(1)} MB（整包 ${(statSync(join(DIR!, `CanvasNotes-${want}-mac-arm64.zip`)).size / 1e6).toFixed(1)} MB）；${asked.join('；')}`)
    expect(sent).toBeLessThan(statSync(join(DIR!, `CanvasNotes-${want}-mac-arm64.zip`)).size * 0.7)
    await old.close()
    // 退出后 ShipIt 换掉 .app
    await expect.poll(() => versionOf(app), { timeout: 90_000, intervals: [1000] }).toBe(want)
    execFileSync('codesign', ['--verify', '--deep', '--strict', app])

    const neu = await electron.launch({ executablePath: exe, env })
    try {
      await expect((await neu.firstWindow()).locator('.vault b')).toHaveText('测试库')
      expect(await neu.evaluate(({ app }) => app.getVersion())).toBe(want)
    } finally {
      await neu.close()
    }
    expect(real()).toEqual(before)
  } finally {
    server.close()
  }
})
