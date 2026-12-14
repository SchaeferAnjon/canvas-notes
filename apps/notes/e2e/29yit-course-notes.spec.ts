// 课程笔记插件（task-29yit，设计页「学习流程」课程笔记插件一节）真点一遍：本机假 Coursera（learn.example，fixtures/fake-coursera.ts）、
// 假 AI（CN_AI_FAKE=1 时课程笔记照字幕写一篇合规范的，Softmax 那一集故意写一句 AI 腔、核对两次都不过 → 待核对）。窗口不上屏。
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import electronPath from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Server } from 'node:http'
import { launch, openNote, pane, rail, type Running } from './app'
import { solidPng } from './fixtures/png'
import { COURSE_NAME, findItem, ORIGIN, routeCoursera, SLUG, startFakeCoursera } from './fixtures/fake-coursera'

let server: Server
let base = ''
let requests: string[] = []
test.beforeAll(async () => {
  const s = await startFakeCoursera()
  server = s.server
  base = s.base
  requests = s.requests
})
test.afterAll(() => server.close())

// 假 AI 写一篇等 0.8 秒：暂停、停止赶得上在做的那一项（不然三项一眨眼就做完了）
const ENV = { CN_COURSERA_TEST_ORIGIN: ORIGIN, CN_AI_FAKE: '1', CN_COURSE_FAKE_MS: '800' }
const WEEK2 = `${ORIGIN}/learn/${SLUG}/home/week/2`

export const web = (page: Page) => page.getByRole('complementary', { name: '网页' })
export const icon = (page: Page) => web(page).getByRole('toolbar', { name: '插件按钮' }).locator('[data-plugin="course-notes"]')
export const pop = (page: Page) => web(page).getByRole('dialog', { name: '课程笔记', exact: true })

/** 点网页栏上课程笔记那一颗：暂排在自带插件最后，380 宽时收在拼图里，从拼图里点（同一个 runOwnAction） */
async function clickIcon(page: Page) {
  if (await icon(page).isVisible()) return icon(page).click()
  await web(page).getByRole('toolbar', { name: '插件按钮' }).getByRole('button', { name: '插件', exact: true }).click()
  await page.getByRole('dialog', { name: '插件' }).getByRole('menuitem', { name: '课程笔记', exact: true }).click()
}
const guest = <T = unknown>(page: Page, code: string): Promise<T> =>
  page.evaluate((c) => (document.querySelector('.right.web webview.on') as unknown as { executeJavaScript(c: string): Promise<unknown> }).executeJavaScript(c).catch(() => null), code) as Promise<T>

export async function go(page: Page, u: string) {
  const addr = web(page).getByRole('textbox', { name: '网址' })
  await addr.fill(u)
  await addr.press('Enter')
  await expect.poll(() => guest(page, 'document.readyState + "|" + location.href'), { timeout: 15_000 }).toBe(`complete|${u}`)
}

async function open(run: Running) {
  await routeCoursera(run.app, base)
  await rail(run.page).getByRole('button', { name: '网页', exact: true }).click()
  await go(run.page, WEEK2)
}

const row = (page: Page, title: string) => pop(page).locator('.cnc-item', { has: page.getByText(title, { exact: true }) })
const box = (page: Page, name: string) => pop(page).getByRole('checkbox', { name, exact: true })

test('小窗：认出这门课，按周列出；勾掉勾上 Notebook；换模型；生成 → 暂停 → 继续 → 关小窗底栏还在走 → 底栏停止 → 再开是「继续生成」；做完的点名字打开那一篇；待核对', async () => {
  test.setTimeout(240_000)
  const run = await launch({ 'a.md': '# a\n' }, ENV)
  const { page } = run
  try {
    await open(run)
    // 点图标开小窗：名字、认出的课、三类、按周
    // 课程笔记那一颗在网页栏那一排里（暂排在自带插件最后，380 宽时收在拼图里）
    await expect(icon(page)).toHaveCount(1)
    await clickIcon(page)
    await expect(pop(page)).toBeVisible()
    await expect(pop(page).getByTestId('course-info')).toContainText(COURSE_NAME)
    await expect(pop(page).getByTestId('course-info')).toContainText('learn.example')
    await expect(pop(page).locator('.cnc-week')).toHaveCount(4)
    // 这一页是第 2 周：展开第 2 周，这一周没生成的都勾着（21 项：视频 15、Notebook 6；测验 4 个不列）
    await expect(pop(page).locator('.cnc-week[data-week="2"] .cnc-item')).toHaveCount(21)
    await expect(pop(page).locator('.cnc-week[data-week="2"] .cnc-quiz')).toHaveText('另有 4 个测验')
    await expect(pop(page).getByTestId('course-count')).toHaveText('已选 21 项')
    await expect(pop(page).getByTestId('course-folder')).toContainText(`课程/${COURSE_NAME}`)
    await expect(pop(page).getByTestId('course-est')).toContainText('视频 2 小时 18 分')
    // 勾掉 Jupyter Notebook：那 6 行不列、不勾；再勾上回来
    await box(page, 'Jupyter Notebook').click()
    await expect(pop(page).locator('.cnc-week[data-week="2"] .cnc-item')).toHaveCount(15)
    await expect(pop(page).getByTestId('course-count')).toHaveText('已选 15 项')
    await box(page, 'Jupyter Notebook').click()
    await expect(pop(page).getByTestId('course-count')).toHaveText('已选 21 项')
    // 全选：四周都勾上（63 个视频 + 16 个 Notebook + 3 篇阅读 = 82）；再点一下全去掉；只勾三项（一集普通的、Softmax 那一集、一个 Notebook）
    await box(page, '全选').click()
    await expect(pop(page).getByTestId('course-count')).toHaveText('已选 82 项')
    await box(page, '全选').click()
    await expect(pop(page).getByTestId('course-empty')).toHaveText('未选择任何项')
    for (const t of ['Why do we need activation functions?', 'ReLU activation', 'Softmax']) await row(page, t).first().getByRole('checkbox').click()
    await expect(pop(page).getByTestId('course-count')).toHaveText('已选 3 项')
    // 换写笔记的模型：点开那一行，选 Claude Code · Sonnet（假 AI 时命令行都当能用）
    await pop(page).getByTestId('course-model').click()
    const models = pop(page).getByRole('radiogroup', { name: '写笔记的模型' })
    await expect(models.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true')
    await models.getByRole('radio', { name: /Sonnet/ }).click()
    await expect(pop(page).getByTestId('course-model')).toContainText('Sonnet')

    // 生成
    await pop(page).getByRole('button', { name: '生成 3 项' }).click()
    await expect(pop(page).getByTestId('course-run')).toBeVisible()
    await expect(pop(page).getByRole('status')).toContainText(/正在生成 \d \/ 3/)
    // 暂停：在做的做完就停
    await pop(page).getByRole('button', { name: '暂停' }).click()
    await expect(pop(page).getByTestId('course-run')).toContainText(/已暂停|完成这一项后暂停/, { timeout: 60_000 })
    await expect(pop(page).getByTestId('course-run')).toContainText('已暂停', { timeout: 60_000 })
    // 继续，关小窗：底栏那一件还在走
    await pop(page).getByRole('button', { name: '继续' }).click()
    await page.keyboard.press('Escape')
    await expect(pop(page)).toHaveCount(0)
    const job = page.locator('.status').getByText(/^课程笔记 \d \/ 3/)
    await expect(job).toBeVisible()
    // 点底栏那一项：每一项一行，停止
    await job.click()
    const detail = page.getByTestId('course-job-detail')
    await expect(detail.locator('.cnc-jobr')).toHaveCount(3)
    await detail.getByRole('button', { name: '停止' }).click()
    await expect(job).toHaveCount(0)
    // 再开小窗：右上「已停止」，按钮是「继续生成 N 项」（N 是还没做的）
    await page.keyboard.press('Escape')
    await clickIcon(page)
    await expect(pop(page).getByRole('status')).toContainText('已停止')
    await expect(pop(page).getByRole('button', { name: /^继续生成 \d 项$/ })).toBeVisible()
    await pop(page).getByRole('button', { name: /^继续生成 \d 项$/ }).click()
    await expect(pop(page).getByRole('status')).toContainText('已生成', { timeout: 120_000 })
    // 做完：三项都打勾，Softmax 那一集「待核对」
    await expect(row(page, 'Why do we need activation functions?').locator('.st')).toHaveText('已生成')
    await expect(pop(page).locator('.cnc-item .st.warn')).toHaveText(['待核对'])
    // 点名字打开那一篇
    await row(page, 'Why do we need activation functions?').getByRole('button', { name: 'Why do we need activation functions?' }).click()
    await expect(pop(page)).toHaveCount(0)
    await expect(page.getByTestId('tab-on')).toContainText('Why do we need activation functions')
  } finally {
    await run.close()
  }
})

test('生成出来的笔记：按时间分段、时间点回视频那一秒、画面在库里的附件、术语原样；Notebook 那篇代码块和「未运行」', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, ENV)
  const { page, vault } = run
  try {
    await open(run)
    await clickIcon(page)
    await box(page, '全选').click()
    await box(page, '全选').click()
    for (const t of ['Why do we need activation functions?', 'ReLU activation']) await row(page, t).first().getByRole('checkbox').click()
    await pop(page).getByRole('button', { name: '生成 2 项' }).click()
    await expect(pop(page).getByRole('status')).toContainText('已生成 2 项', { timeout: 120_000 })
    const dir = join(vault, '课程', COURSE_NAME, 'Week 2')
    expect(readdirSync(dir).sort()).toEqual(['05 Why do we need activation functions.md', '06 ReLU activation.md'])
    const item = findItem('Why do we need activation functions?')
    const md = readFileSync(join(dir, '05 Why do we need activation functions.md'), 'utf8')
    // 属性认是哪一项；顶上视频卡（点了开这一集）；开头一句；按时间分段：标题最前面是时间，链接是这一集网页 #t=秒
    expect(md).toContain(`course-item: coursera:${SLUG}:${item.id}`)
    expect(md).toContain(`<!-- video video=`)
    expect(md).toMatch(/^这一集讲：/m)
    const heads = [...md.matchAll(/^## \[(\d\d:\d\d)\]\(([^)]+)\) (.+)$/gm)]
    expect(heads.map((h) => h[1])).toEqual(['00:01', '00:29', '00:50'])
    for (const h of heads) expect(h[2]).toBe(`${item.url}#t=${Number(h[1]!.slice(3))}`)
    // 每段一张画面，都在库里的附件里（不是软件数据目录里的缓存）
    const imgs = [...md.matchAll(/^!\[\d\d:\d\d\]\(([^)]+)\)$/gm)].map((m) => decodeURIComponent(m[1]!))
    expect(imgs).toHaveLength(3)
    for (const i of imgs) {
      const abs = join(dir, i)
      expect(abs.startsWith(join(vault, '附件', '视频'))).toBe(true)
      expect(existsSync(abs)).toBe(true)
    }
    // 术语原样：英文原词（中文），公式照抄
    expect(md).toContain('- linear regression（线性回归）')
    expect(md).toContain('- ReLU（修正线性单元）')
    expect(md).toContain('- $a = g(z)$')
    // Notebook：按自己的小节分；代码照原样放在代码块里；没运行过的标「未运行」，运行过的图存进附件；最后「我的改动」
    const nb = readFileSync(join(dir, '06 ReLU activation.md'), 'utf8')
    expect(nb).toContain('## 第 2 节 · 1 - Packages\n\n这一节讲 1 - Packages。\n\n```python\nimport numpy as np\nimport tensorflow as tf\n```\n\n*未运行*')
    expect(nb).toContain("```python\nmodel = tf.keras.Sequential([\n    Dense(3, activation='relu'),\n```\n\n![](")
    expect(nb.match(/\*未运行\*/g)).toHaveLength(2)
    const png = /!\[\]\(([^)]+\.png)\)/.exec(nb)![1]!
    expect(existsSync(join(dir, decodeURIComponent(png)))).toBe(true)
    expect(nb.trimEnd().endsWith('## 我的改动')).toBe(true)

    // 打开那一篇，点 00:29：右栏开这一集，视频跳到那一秒
    await page.keyboard.press('Escape')
    await go(page, WEEK2)
    await clickIcon(page)
    await row(page, 'Why do we need activation functions?').getByRole('button').last().click()
    await expect(page.getByTestId('tab-on')).toContainText('Why do we need activation functions')
    await page.locator('.pane:not([hidden]) .cm-link', { hasText: '00:29' }).first().click()
    await expect.poll(() => guest(page, 'location.href'), { timeout: 15_000 }).toBe(item.url)
    // 跳到 00:29 接着放（放着的视频读到的是 29 往后几秒）
    await expect.poll(() => guest<number>(page, 'Math.floor(document.querySelector("video")?.currentTime ?? -1)'), { timeout: 15_000 }).toBeGreaterThanOrEqual(29)
    expect(await guest<number>(page, 'document.querySelector("video").currentTime')).toBeLessThan(29 + 15)
  } finally {
    await run.close()
  }
})

test('共享的视频资料：同一集先在网页栏里放过、视频插件取过字幕，课程笔记生成时不再取字幕（数请求次数）', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, ENV)
  const { page, userData } = run
  try {
    await open(run)
    const item = findItem('Choosing activation functions')
    // 先在网页栏里打开这一集：视频插件读网页里 <video> 挂的字幕，存进共享的视频资料
    await go(page, item.url)
    const cache = join(userData, 'video-cache')
    await expect.poll(() => (existsSync(cache) ? readdirSync(cache).filter((d) => d !== 'index.json').flatMap((d) => (existsSync(join(cache, d, 'cues')) ? readdirSync(join(cache, d, 'cues')) : [])) : []), { timeout: 20_000 }).toHaveLength(1)
    expect(requests.filter((r) => r.startsWith(`/track/${item.id}.vtt`)).length).toBeGreaterThan(0)
    const before = requests.length
    // 回到目录页生成这一集
    await go(page, WEEK2)
    await clickIcon(page)
    await box(page, '全选').click()
    await box(page, '全选').click()
    await row(page, 'Choosing activation functions').getByRole('checkbox').click()
    await pop(page).getByRole('button', { name: '生成 1 项' }).click()
    await expect(pop(page).getByRole('status')).toContainText('已生成 1 项', { timeout: 120_000 })
    // 生成这一次：没问字幕接口、没取接口给的字幕文件（后台窗口打开这一集时网页自己挂的 <track> 照样会加载，那不是我们取的）
    const during = requests.slice(before)
    expect(during.filter((r) => r.includes(`~${item.id}`) || r.startsWith(`/vtt/${item.id}`))).toEqual([])
    expect(during.some((r) => r.startsWith(`/learn/${SLUG}/lecture/${item.id}`))).toBe(true)
    // 笔记照样写出来了（字幕是共享的那一份）
    const md = readFileSync(join(run.vault, '课程', COURSE_NAME, 'Week 2', '04 Choosing activation functions.md'), 'utf8')
    expect(md).toContain('老师讲：In this video we look at Choosing')
  } finally {
    await run.close()
  }
})

test('不是课程网页只说原因；设置整页五页各打开一次、改一项（写作规范改了再恢复默认）；重开软件设置还在', async () => {
  test.setTimeout(180_000)
  const run = await launch({ 'a.md': '# a\n' }, ENV)
  const { page } = run
  let again: Awaited<ReturnType<typeof electron.launch>> | null = null
  try {
    await open(run)
    // 不是课程的网页：只说原因，不放点不动的按钮
    await go(page, `${ORIGIN}/blog/not-a-course`)
    await clickIcon(page)
    await expect(pop(page).getByTestId('course-none')).toContainText('此页面不是课程')
    await expect(pop(page).getByTestId('course-none')).toContainText('打开课程的目录页或其中一集后可用')
    await expect(pop(page).locator('.ps-big')).toHaveCount(0)
    // 小窗底下「设置」进设置整页（和软件设置同一个框架）
    await pop(page).getByRole('button', { name: '课程笔记 设置' }).click()
    const set = page.getByRole('dialog', { name: '课程笔记', exact: true })
    const nav = set.getByRole('navigation')
    await expect(nav.locator('.si')).toHaveText(['常规', '笔记', '写作规范', '估计', '关于'])
    const state = () => JSON.parse(readFileSync(join(run.userData, 'plugins', 'state.json'), 'utf8')).settings['course-notes']
    // 常规：保存到、默认不要阅读、同时生成 1 项
    await expect(set.getByTestId('settings-head').locator('h2')).toHaveText('常规')
    const folder = set.getByRole('textbox', { name: '保存到' })
    await folder.fill('学习/课程')
    await folder.press('Enter')
    await set.getByRole('switch', { name: '阅读' }).click()
    await set.getByRole('combobox', { name: '同时生成' }).selectOption({ label: '1 项' })
    await expect.poll(state).toMatchObject({ folder: '学习/课程', kinds: { reading: false }, parallel: 1 })
    // 笔记：写笔记的模型换成 Claude Code 的另一个；写完核对关掉
    await nav.getByRole('button', { name: '笔记' }).click()
    const model = set.getByRole('combobox', { name: '写笔记的模型' })
    const opts = await model.locator('option:not([disabled])').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))
    await model.selectOption(opts.find((v) => v.startsWith('claude:'))!)
    await set.getByRole('switch', { name: '写完后核对字幕' }).click()
    await expect.poll(state).toMatchObject({ model: opts.find((v) => v.startsWith('claude:')), check: false })
    // 写作规范：和设置 › 个性化「课程笔记写作规范」同一张表、同一个文件（task-9pkxa，存在库里 .canvas-notes/AI/提示词/）；默认那一份；改一句存下；恢复默认回去
    await nav.getByRole('button', { name: '写作规范' }).click()
    const spec = set.getByRole('textbox', { name: '课程笔记写作规范' })
    await expect(spec).toHaveValue(/^课程笔记是快速查阅和复习用的索引/)
    await expect(set.getByRole('button', { name: '恢复默认' })).toBeDisabled()
    await spec.click()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('\n5. 每段最多三个术语。')
    await nav.getByRole('button', { name: '估计' }).click()
    const specFile = join(run.vault, '.canvas-notes', 'AI', '提示词', '课程笔记写作规范.md')
    await expect.poll(() => (existsSync(specFile) ? readFileSync(specFile, 'utf8') : '')).toContain('5. 每段最多三个术语。')
    // 估计：怎么算写着
    await expect(set.getByRole('group', { name: '估计怎么算' })).toContainText('时间和用量各加三成')
    await nav.getByRole('button', { name: '写作规范' }).click()
    await expect(set.getByRole('textbox', { name: '课程笔记写作规范' })).toHaveValue(/5\. 每段最多三个术语。/)
    await set.getByRole('button', { name: '恢复默认' }).click()
    await expect(set.getByRole('textbox', { name: '课程笔记写作规范' })).not.toHaveValue(/每段最多三个术语/)
    await expect.poll(() => existsSync(specFile)).toBe(false)
    // 再改一次留着，看重开以后还在
    await set.getByRole('textbox', { name: '课程笔记写作规范' }).click()
    await page.keyboard.press('Meta+ArrowDown')
    await page.keyboard.type('\n6. 重开以后还在。')
    // 关于：版本、Chrome 扩展程序那一行（链接到 设置 › Chrome 扩展程序，点了跳过去在 chrome-ext.spec.ts 里真点）、权限四条
    await nav.getByRole('button', { name: '关于' }).click()
    await expect(set.getByRole('button', { name: '打开 设置 › Chrome 扩展程序' })).toBeVisible()
    await expect(set.getByRole('group', { name: '权限' }).locator('.sa-row')).toHaveCount(4)
    await expect.poll(() => (existsSync(specFile) ? readFileSync(specFile, 'utf8') : '')).toContain('6. 重开以后还在。')

    // 重开软件：设置都还在，小窗「保存到」跟着变、阅读默认没勾
    await run.close({ keep: true })
    again = await electron.launch({
      executablePath: electronPath as unknown as string,
      args: [join(__dirname, '../out/main/index.js')],
      env: { ...process.env, ...ENV, CN_VAULT: run.vault, CN_USER_DATA: run.userData, CN_E2E: '1', CN_NO_AX: '1', CN_QUICK_KEY: 'Alt+Command+Shift+F19', CN_TRASH_DIR: run.trash, CN_ICLOUD_CONTAINER: join(dirname(run.vault), 'icloud') },
    })
    const p2 = await again.firstWindow()
    await expect(p2.locator('.vault b')).toHaveText('测试库')
    await routeCoursera(again, base)
    // 右栏网页上次开着，重开照旧开着
    if (!(await web(p2).isVisible())) await rail(p2).getByRole('button', { name: '网页', exact: true }).click()
    await go(p2, WEEK2)
    await clickIcon(p2)
    await expect(pop(p2).getByTestId('course-folder')).toContainText(`学习/课程/${COURSE_NAME}`)
    await expect(pop(p2).getByRole('checkbox', { name: '阅读', exact: true })).toHaveAttribute('aria-checked', 'false')
    await pop(p2).getByRole('button', { name: '课程笔记 设置' }).click()
    const set2 = p2.getByRole('dialog', { name: '课程笔记', exact: true })
    await set2.getByRole('navigation').getByRole('button', { name: '写作规范' }).click()
    await expect(set2.getByRole('textbox', { name: '课程笔记写作规范' })).toHaveValue(/6\. 重开以后还在。/)
    await set2.getByRole('navigation').getByRole('button', { name: '常规' }).click()
    await expect(set2.getByRole('combobox', { name: '同时生成' })).toHaveValue('1')
  } finally {
    if (again) {
      await again.close()
      rmSync(dirname(run.vault), { recursive: true, force: true, maxRetries: 10 })
    } else await run.close()
  }
})

test('课程笔记的关键画面整张显示、不限高；同一篇里别的图、别的笔记里说明是时间的图照普通图（原比例、最高 400）；文件不改', async () => {
  const note = '课程/C/Week 1/01 Welcome.md'
  const course = ['---', 'type: course-note', 'course: "C"', 'course-item: coursera:c:a', '---', '# Welcome', '', '## [00:05](https://x/a) Start', '', '![00:05](../../../附件/视频/a/00-05.png)', '', '一句话。', '', '![](../../../附件/视频/a/other.png)', ''].join('\n')
  const plain = ['# 别的笔记', '', '![00:05](附件/视频/a/00-05.png)', ''].join('\n')
  const run = await launch({ [note]: course, '别的笔记.md': plain }, {}, (vault) => {
    mkdirSync(join(vault, '附件/视频/a'), { recursive: true })
    // 16:9 的画面，栏宽下整张有 300 多高
    writeFileSync(join(vault, '附件/视频/a/00-05.png'), solidPng(1280, 720, [40, 90, 160]))
    writeFileSync(join(vault, '附件/视频/a/other.png'), solidPng(1280, 720, [160, 90, 40]))
  })
  const { page, vault } = run
  try {
    const ratio = (img: ReturnType<Page['locator']>) => img.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.round((r.height / r.width) * 100) / 100 })
    await openNote(page, '01 Welcome')
    const key = pane(page).locator('.cm-image img[alt="00:05"]')
    await expect(key).toHaveClass(/\bkeyframe\b/)
    await expect.poll(() => key.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBe(1280)
    // 整张：显示的高宽比就是原图的 720 / 1280
    expect(await ratio(key)).toBe(0.56)
    expect((await key.boundingBox())!.height).toBeGreaterThan(220)
    // 关键画面不受普通图的最高 400 管
    expect(await key.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('none')
    // 同一篇里说明不是时间的那张：普通图，原比例、最高 400
    const other = pane(page).locator('.cm-image img[src*="other.png"]')
    await expect(other).not.toHaveClass(/\bkeyframe\b/)
    expect(await other.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('400px')
    expect(await ratio(other)).toBe(0.56)
    // 不是课程笔记，说明也是时间：普通图
    await openNote(page, '别的笔记')
    const notCourse = pane(page).locator('.cm-image img[alt="00:05"]')
    await expect(notCourse).toBeVisible()
    await expect(notCourse).not.toHaveClass(/\bkeyframe\b/)
    expect(await notCourse.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('400px')
    // 只是显示：文件一字不改
    expect(readFileSync(join(vault, note), 'utf8')).toBe(course)
  } finally {
    await run.close()
  }
})
