// task-yt3kj 交付截图（只在给了 CN_SHOTS 时跑；CN_SHOT_TONE=dark 截深色；CN_E2E_MAIN=<开发版 out/main/index.js> 截修前）：
// 同一个假家目录（假规矩 @ 引用假 GLOBAL.md、技能、子 Agent、MCP）、同一组问题，修前修后各走一遍
import { expect, test, type Page } from '@playwright/test'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { launch, openAi, openNote, sendButton } from './app'

const DIR = process.env.CN_SHOTS
const DARK = process.env.CN_SHOT_TONE === 'dark'
const BEFORE = !!process.env.CN_E2E_MAIN
test.skip(!DIR, '只在截交付图时跑（CN_SHOTS=目录）')
const FAKE = join(__dirname, '../../../packages/ai-engines/test/fixtures/fake-cli.mjs')

const chat = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })
const box = (page: Page) => chat(page).getByRole('textbox', { name: '问 AI' })
async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
  await expect(sendButton(chat(page))).toBeVisible({ timeout: 30_000 })
}

test('截图', async () => {
  test.setTimeout(180_000)
  mkdirSync(DIR!, { recursive: true })
  const home = mkdtempSync(join(tmpdir(), 'cn-e2e-home-'))
  const state = join(home, 'fake-state')
  mkdirSync(state)
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(home, rel)), { recursive: true })
    writeFileSync(join(home, rel), text)
  }
  put('.local/bin/claude', `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" claude "$@"\n`)
  chmodSync(join(home, '.local/bin/claude'), 0o755)
  writeFileSync(join(state, 'claude.json'), JSON.stringify({ version: '2.1.346' }))
  put('.claude/CLAUDE.md', '# 我的规矩\n\n@~/.agents/rules/GLOBAL.md\n')
  put('.agents/rules/GLOBAL.md', '规矩：先出方案再动手\n')
  put('.claude/skills/lab-courseware/SKILL.md', '---\nname: lab-courseware\n---\n')
  put('.claude/skills/teaching-master/SKILL.md', '---\nname: teaching-master\n---\n')
  put('.claude/agents/teaching-master.md', '---\nname: teaching-master\n---\n')
  put('.claude/agents/animation-director.md', '---\nname: animation-director\n---\n')
  put('.claude.json', JSON.stringify({ mcpServers: { dispatch: { command: 'true' } } }))
  const shotsTaken: string[] = []
  const run = await launch(
    { '课程/第 1 课 实验.md': '# 第 1 课 实验\n\n## 目标\n\n读一份皮肤电数据，画出整条曲线，标出视频段。\n', '随手记.md': '# 随手记\n' },
    { HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), ZDOTDIR: home, SHELL: '/bin/zsh', PATH: '/usr/bin:/bin', CN_REAL_FIND: '1', CN_CLI_HOME_ONLY: '1', FAKE_CLI_STATE: state, CN_AI_FAKE: '', CN_ENGINE_WATCH: '1' },
    (vault) => {
      const ud = join(dirname(vault), 'user-data')
      mkdirSync(ud, { recursive: true })
      writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: DARK ? 'pine' : 'mint', frame: 'b', winBg: 'aurora' } }))
    },
  )
  const { page, app } = run
  const boxes: Record<string, Record<string, unknown>> = {}
  const mark = async (name: string, n: number, sel: string, what: string) => {
    const b = await page.locator(sel).last().boundingBox().catch(() => null)
    if (b) (boxes[name] ??= {})[n] = { box: [b.x * 2, b.y * 2, b.width * 2, b.height * 2].map(Math.round), what }
  }
  const shot = async (name: string) => {
    await page.waitForTimeout(450)
    const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    writeFileSync(join(DIR!, `${BEFORE ? 'before' : 'after'}-${name}-${DARK ? 'dark' : 'light'}.png`), Buffer.from(b64, 'base64'))
    shotsTaken.push(name)
  }
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await openNote(page, '第 1 课 实验')
    await openAi(page)
    await mark('1-composer', 1, '[data-testid="ai-effort"]', '推理强度')
    await shot('1-composer')
    await ask(page, '派子 Agent：讲解大师复审｜课程/复审.md｜120000')
    await ask(page, '你能用哪些技能？')
    await mark('2-skills', 1, '[data-testid="ai-msg"] .txt', '右栏 AI 报它能用的技能、子 Agent、MCP、规矩')
    await shot('2-skills')
    // 改一行假 GLOBAL.md：修后问框上方出提示
    appendFileSync(join(home, '.agents/rules/GLOBAL.md'), '规矩：真用一遍再交\n')
    const t = new Date(Date.now() + 2000)
    utimesSync(join(home, '.agents/rules/GLOBAL.md'), t, t)
    await ask(page, '你能用哪些技能？')
    if (!BEFORE) await expect(chat(page).getByTestId('ai-cfg-changed')).toBeVisible({ timeout: 20_000 })
    await mark('3-cfg', 1, BEFORE ? '[data-testid="subagents"]' : '[data-testid="ai-cfg-changed"]', '问框上方一行：配置已更改 · 新对话起生效')
    await shot('3-cfg')
    await ask(page, '课件做好以后推送到课程仓库')
    await mark('4-perm', 1, '[data-testid="ai-msg"] [data-testid="ai-step"]', '要点头的那一步')
    await mark('4-perm', 2, BEFORE ? '[data-testid="ai-msg"] .txt' : '[data-testid="ai-ask-bar"]', '拒绝 · 允许')
    await shot('4-perm')
    await ask(page, '问我选一个格数')
    await mark('5-question', 1, BEFORE ? '[data-testid="ai-msg"] .txt' : '[data-testid="ai-ask-choices"]', '选择题的选项')
    await shot('5-question')
    await page.keyboard.press('Meta+,')
    await page.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '个性化', exact: true }).click()
    const fmt = page.getByTestId('pz-fmt')
    await fmt.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    if (!BEFORE) {
      await page.getByTestId('pz-rules').click()
      await page.waitForTimeout(300)
      await page.getByTestId('pz-rules').evaluate((e) => e.scrollIntoView({ block: 'start' }))
    }
    await mark('6-personal', 1, BEFORE ? '[data-testid="pz-fmt"]' : '[data-testid="pz-rules"]', '库规则')
    await shot('6-personal')
    writeFileSync(join(DIR!, `${BEFORE ? 'before' : 'after'}-boxes-${DARK ? 'dark' : 'light'}.json`), JSON.stringify(boxes))
  } finally {
    await run.close()
    rmSync(home, { recursive: true, force: true })
  }
})
