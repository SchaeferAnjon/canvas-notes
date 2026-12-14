// 回答头只显示用户自己的（task-5qtcl）：0.5.25 以前存下的回答，单子里还有没改过的「讲解的写法」「出图」和「另有格式规则 6 段」。
// 升级以后再打开那段对话：回答头不出「指令 2」那颗按钮（界面过一遍 shared/personal.ts 的 ownUsed）；单子里有自己的（自定义指令）时只列那一条。
// 真走一遍：假 AI 问一句 → 退出软件 → 把存下的那条回答的单子换成旧版的样子 → 同一个库、同一个设置目录重开 → 看回答头、点开。
import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, openAi, openNote, type Running, sendButton } from './app'

const NOTE = { '第 3 周 支持向量机.md': '# 第 3 周 支持向量机\n\n间隔最大化、支持向量、软间隔。\n' }
const chat = (run: Running) => run.page.getByRole('complementary', { name: 'AI 对话' })

/** 设置目录里存这段对话的那个文件（ai/chats/<库>/<地方>.json，index.json 不算）里有两条回答；还没存（存盘晚 300 毫秒）是 null */
function chatFile(userData: string): string | null {
  const base = join(userData, 'ai', 'chats')
  if (!existsSync(base)) return null
  for (const lib of readdirSync(base))
    for (const f of readdirSync(join(base, lib))) {
      if (f === 'index.json' || !f.endsWith('.json')) continue
      const p = join(base, lib, f)
      if ((readFileSync(p, 'utf8').match(/"role":"ai"/g) ?? []).length === 2) return p
    }
  return null
}

const OLD_ROWS = [
  { kind: 'prompt', key: 'prompt:explain', name: '讲解的写法', mod: false, lines: ['讲一个概念、一道推导时分步讲'] },
  { kind: 'prompt', key: 'prompt:fig', name: '出图', mod: false, lines: ['讲几何关系、流程、前后对比'] },
]

test('0.5.25 以前存下的回答：单子里只有内置的不出按钮；有自定义指令的只列它（重开软件看存下的对话）', async () => {
  let run = await launch(NOTE, { CN_AI_FAKE: '1', CN_FAKE_SAY_MS: '0' })
  const { vault, userData } = run
  try {
    await openNote(run.page, '第 3 周 支持向量机')
    await openAi(run.page)
    for (const q of ['讲讲间隔最大化', '再讲一遍']) {
      const n = await chat(run).getByTestId('ai-msg').count()
      const input = chat(run).getByRole('textbox', { name: '问 AI' })
      await input.fill(q)
      await input.press('Enter')
      await expect(chat(run).getByTestId('ai-msg')).toHaveCount(n + 1)
      await expect(sendButton(chat(run))).toBeVisible({ timeout: 30_000 })
    }
    // 现在问的：库里没有自己的指令和记忆，没有按钮
    await expect(chat(run).getByTestId('ai-used')).toHaveCount(0)
    await expect.poll(() => chatFile(userData)).not.toBeNull()
    await run.close({ keep: true })

    // 存下的两条回答换成旧版的单子：第一条只有内置的两段，第二条另有自定义指令
    const file = chatFile(userData)!
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { msgs: { role: string; used?: unknown }[] }
    const ais = saved.msgs.filter((m) => m.role === 'ai')
    expect(ais).toHaveLength(2)
    ais[0]!.used = { rules: 2, memories: 0, formats: 6, rows: OLD_ROWS }
    ais[1]!.used = { rules: 3, memories: 0, formats: 6, rows: [{ kind: 'custom', key: 'custom', lines: ['用中文回答，先说结论。'] }, ...OLD_ROWS] }
    writeFileSync(file, JSON.stringify(saved, null, 2))

    // 重开：同一个库、同一个设置目录（launch 另建的那个空库不用，放一篇只为能提交）
    run = await launch({ '空.md': '' }, { CN_AI_FAKE: '1', CN_VAULT: vault, CN_USER_DATA: userData })
    await openNote(run.page, '第 3 周 支持向量机')
    await openAi(run.page)
    const msgs = chat(run).getByTestId('ai-msg')
    await expect(msgs).toHaveCount(2)
    await expect(msgs.nth(0).locator('.read .by')).toBeVisible()
    await expect(msgs.nth(0).getByTestId('ai-used')).toHaveCount(0)
    await expect(msgs.nth(1).getByTestId('ai-used')).toHaveText('指令 1')
    await msgs.nth(1).getByTestId('ai-used').click()
    await expect(msgs.nth(1).getByTestId('ai-used-row').locator('b')).toHaveText(['自定义指令'])
    await expect(msgs.nth(1).getByTestId('ai-used-pop')).not.toContainText('格式规则')
    // 「在设置中打开」：到 设置 › 个性化，内置提示词那组写着默认每次附带
    await msgs.nth(1).getByTestId('ai-used-pop').getByRole('button', { name: '在设置中打开' }).click()
    const dlg = run.page.getByRole('dialog', { name: '设置' })
    await expect(dlg.getByTestId('personal-page')).toBeVisible()
    await expect(dlg.getByTestId('pz-prompts-note')).toHaveText('默认开启，每次发给 AI 时附带；可查看、修改、关闭')
  } finally {
    await run.close()
  }
})
