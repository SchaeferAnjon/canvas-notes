// B站 AI 字幕（task-lvq7a）：用户在 B站合集里点右边列表换到一个有 AI 字幕的视频（已登录），网页上 AI 字幕在放，视频工具却说「没有字幕」。
// 本机假 B站（e2e/fixtures/fake-sites.ts，播放器接口照 bili-player.ts 的回放样本回答；「登录」是在假网站上种一个 SESSDATA cookie，不登录任何真网站）：
// 合集里换视频字幕照样出来；菜单里「中文 · B站 AI 字幕」「English · B站 AI 字幕」能换；没登录时说「登录 B站后可用 B站 AI 字幕」并给「生成字幕」；
// 登录了真没字幕照旧「没有字幕」；有 AI 字幕没取到时说原因、能再试一次。YouTube 的自动生成字幕（asr）一条。
// 截图：CN_SHOTS=<文件夹>（交付页用，CN_THEME=dark 截深色）
import { expect, test, type Page } from '@playwright/test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { launch, rail, type Running } from './app'
import { AI_EN, AI_ZH, HUMAN_ZH } from './fixtures/bili-player'
import { BILI_AI, startFakeSites } from './fixtures/fake-sites'
import { FAKE_VIDEO_ID, startFakeVideoSite } from './fixtures/fake-video'

let server: Server
let base: string

test.beforeAll(async () => {
  ;({ server, base } = await startFakeSites())
})
test.afterAll(() => server.close())

const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
const strip = (page: Page) => web(page).getByRole('region', { name: '视频条' })
const subBtn = (page: Page) => strip(page).getByRole('button', { name: '字幕' })
const menu = (page: Page) => web(page).getByRole('dialog', { name: '字幕' })
const guest = (page: Page, code: string) => page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c), code)

/** 画面上的字幕：译文|原文 */
const subsText = (page: Page) =>
  guest(page, `(() => { const r = document.getElementById('cn-video-host')?.shadowRoot; const b = r && (r.querySelector('.subs:not(:empty)') || r.querySelector('.below:not(:empty)')); return b ? [...b.children].map((x) => x.textContent).join('|') : '' })()`) as Promise<string>

const env = (o: Record<string, string> = {}) => ({ CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: base, ...(process.env.CN_THEME ? { CN_THEME: process.env.CN_THEME } : {}), ...o })

async function shot(run: Running, name: string) {
  const dir = process.env.CN_SHOTS
  if (!dir) return
  await run.page.waitForTimeout(400)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(dir, `${name}.png`), Buffer.from(b64, 'base64'))
}

/** 地址栏打开一个网址（像用户那样：点左边「网页」、地址栏里打字回车） */
async function go(page: Page, url: string) {
  if (!(await web(page).isVisible())) await rail(page).getByRole('button', { name: '网页' }).click()
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(url)
  await addr.press('Enter')
}

/** 在假 B站上「登录」：种一个 SESSDATA cookie（真网站登录后也是它） */
async function signIn(page: Page) {
  await go(page, `${base}/article`)
  await expect.poll(() => guest(page, 'location.pathname')).toBe('/article')
  await guest(page, `document.cookie = 'SESSDATA=fake-session; path=/'`)
}

async function openBili(page: Page, bvid: string) {
  await go(page, `${base}/video/${bvid}`)
  await expect(strip(page)).toBeVisible({ timeout: 15_000 })
}

/** 让视频停在第 sec 秒 */
async function seek(page: Page, sec: number) {
  await guest(page, `(() => { const v = document.querySelector('video'); v.currentTime = ${sec}; v.pause(); return true })()`)
  await expect.poll(async () => Math.round(Number(await guest(page, 'document.querySelector("video").currentTime')))).toBe(sec)
}

test('合集里点右边列表换到有 AI 字幕的视频（已登录）：用上 B站 AI 字幕，画面上出字幕；以前说「没有字幕」', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page, vault } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.first.bvid)
    await expect(subBtn(page)).not.toContainText('读取中', { timeout: 20_000 })
    // 用户那样：点右边合集列表里的第二个（网页不整页打开，先问播放器接口、再改地址）
    await guest(page, `document.querySelectorAll('.video-pod__item')[1].click(), true`)
    await expect.poll(() => guest(page, 'location.pathname')).toBe(`/video/${BILI_AI.ai.bvid}`)
    await expect(subBtn(page)).not.toContainText(/读取中|没有字幕/, { timeout: 20_000 })
    await seek(page, 4)
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toContain(AI_ZH[1])
    await subBtn(page).click()
    const list = menu(page).getByRole('radiogroup', { name: '原文用哪条字幕' })
    await expect(list.getByRole('radio')).toHaveText(['中文 · B站 AI 字幕', 'English · B站 AI 字幕'])
    await expect(list.getByRole('radio', { name: '中文 · B站 AI 字幕' })).toHaveAttribute('aria-checked', 'true')
    await shot(run, 'after-collection')
    // 字幕全文那篇标着来源，标题是现在放的这个视频
    await expect.poll(() => readdirSync(join(vault, '剪藏/视频')).join(','), { timeout: 15_000 }).toContain('数之道25')
    const doc = readFileSync(join(vault, '剪藏/视频', readdirSync(join(vault, '剪藏/视频')).find((f) => f.includes('数之道25'))!), 'utf8')
    expect(doc).toContain('\nsubtitles: ai-zh · B站 AI 字幕\n')
    expect(doc).toContain(AI_ZH[0])
  } finally {
    await run.close()
  }
})

test('只有 B站 AI 字幕：中文、English 两种都能选，换了画面上跟着换', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.ai.bvid)
    await seek(page, 7)
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toContain(AI_ZH[2])
    await subBtn(page).click()
    await menu(page).getByRole('radio', { name: '只看原文' }).click()
    await menu(page).getByRole('radio', { name: 'English · B站 AI 字幕' }).click()
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toBe(AI_EN[2])
    await expect(menu(page).getByRole('radio', { name: 'English · B站 AI 字幕' })).toHaveAttribute('aria-checked', 'true')
    await shot(run, 'after-switch-en')
    await menu(page).getByRole('radio', { name: '中文 · B站 AI 字幕' }).click()
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toBe(AI_ZH[2])
    await menu(page).getByRole('radio', { name: '双语' }).click()
  } finally {
    await run.close()
  }
})

test('AI 字幕网页自己那次没给地址（subtitle_url 是空串）：在网页里带着登录再问一次，字幕照样出来', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.aiNoUrl.bvid)
    await seek(page, 4)
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toContain(AI_ZH[1])
    await subBtn(page).click()
    await menu(page).getByRole('radio', { name: 'English · B站 AI 字幕' }).click()
    await menu(page).getByRole('radio', { name: '只看原文' }).click()
    await expect.poll(() => subsText(page), { timeout: 15_000 }).toBe(AI_EN[1])
    await menu(page).getByRole('radio', { name: '双语' }).click()
  } finally {
    await run.close()
  }
})

test('人工字幕加 B站 AI 字幕：人工的排第一、默认用它', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.humanAi.bvid)
    await seek(page, 4)
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toContain(HUMAN_ZH[1])
    await subBtn(page).click()
    const list = menu(page).getByRole('radiogroup', { name: '原文用哪条字幕' })
    await expect(list.getByRole('radio')).toHaveText(['中文（简体）', '中文 · B站 AI 字幕', 'English · B站 AI 字幕'])
    await expect(list.getByRole('radio', { name: '中文（简体）' })).toHaveAttribute('aria-checked', 'true')
  } finally {
    await run.close()
  }
})

test('没登录：说「登录 B站后可用 B站 AI 字幕」、给「生成字幕」；登录后重新载入就用上 AI 字幕', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await openBili(page, BILI_AI.ai.bvid)
    await expect(subBtn(page)).toContainText('字幕需要登录 B站', { timeout: 20_000 })
    await subBtn(page).click()
    await expect(menu(page).getByText('登录 B站后可用 B站 AI 字幕')).toBeVisible()
    await expect(menu(page).getByTestId('stt-box').getByRole('button', { name: '生成字幕' })).toBeVisible()
    // 要登录不是「没带字幕」
    await expect(menu(page).getByText('这个视频没带字幕')).toHaveCount(0)
    await shot(run, 'login-needed')
    await page.keyboard.press('Escape')
    // 在网页里登录（种 cookie），点重新载入
    await guest(page, `document.cookie = 'SESSDATA=fake-session; path=/'`)
    await web(page).getByRole('button', { name: '重新载入' }).click()
    await seek(page, 4)
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toContain(AI_ZH[1])
  } finally {
    await run.close()
  }
})

test('登录了、视频真没字幕：照旧「没有字幕」和「这个视频没带字幕」', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.none.bvid)
    await expect(subBtn(page)).toContainText('没有字幕', { timeout: 20_000 })
    await subBtn(page).click()
    await expect(menu(page).getByText('这个视频没带字幕')).toBeVisible()
    await expect(menu(page).getByText('登录 B站后可用 B站 AI 字幕')).toHaveCount(0)
    await shot(run, 'none')
  } finally {
    await run.close()
  }
})

test('登录了、有 AI 字幕但字幕服务器出错：说没取到和原因，「再试一次」「生成字幕」都在', async () => {
  const run = await launch({ 'a.md': '# a\n' }, env())
  const { page } = run
  try {
    await signIn(page)
    await openBili(page, BILI_AI.broken.bvid)
    await expect(subBtn(page)).toContainText('字幕没拿到', { timeout: 20_000 })
    await subBtn(page).click()
    const err = menu(page).getByTestId('sub-error')
    await expect(err).toContainText('B站 AI 字幕没取到：字幕服务器返回 500')
    await expect(menu(page).getByRole('radio', { name: '中文 · B站 AI 字幕' })).toBeVisible()
    await expect(menu(page).getByTestId('stt-box').getByRole('button', { name: '生成字幕' })).toBeVisible()
    await shot(run, 'broken')
    await err.getByRole('button', { name: '再试一次' }).click()
    await expect(err).toContainText('字幕服务器返回 500')
  } finally {
    await run.close()
  }
})

test('YouTube 自动生成字幕（asr）：列表里是「English (auto-generated) · 自动生成」，选了画面上出的是自动生成那条的字', async () => {
  const yt = await startFakeVideoSite()
  const run = await launch({ 'a.md': '# a\n' }, { CN_AI_FAKE: '1', CN_AI_FAKE_DELAY_MS: '50', CN_VIDEO_TEST_ORIGIN: yt.base })
  const { page } = run
  try {
    await go(page, `${yt.base}/watch?v=${FAKE_VIDEO_ID}`)
    await expect(strip(page)).toBeVisible({ timeout: 15_000 })
    await expect(subBtn(page)).not.toContainText('读取中', { timeout: 20_000 })
    await subBtn(page).click()
    await menu(page).getByRole('radio', { name: '只看原文' }).click()
    await menu(page).getByRole('radio', { name: 'English (auto-generated) · 自动生成' }).click()
    await expect(menu(page).getByRole('radio', { name: 'English (auto-generated) · 自动生成' })).toHaveAttribute('aria-checked', 'true')
    await seek(page, 4)
    // 自动生成的那条是一个词一个时间、没标点（假网站给的和人工的不一样），合成句子后出来
    await expect.poll(() => subsText(page), { timeout: 20_000 }).toBe('a matrix moves every vector')
    await menu(page).getByRole('radio', { name: '双语' }).click()
  } finally {
    await run.close()
    yt.server.close()
  }
})
