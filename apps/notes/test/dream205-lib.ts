/** dream205 样本库（e2e/fixtures/dream205.ts）的单元测试用法：建库、假 AI、设置、梦游的「现在」（dream205.test.ts、k0v8u-noise.test.ts 共用） */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Ask } from '../src/main/dream'
import { fakeDreamAsk } from '../src/main/dream-fake'
import { normalizeDream } from '../src/shared/dream-settings'
import { DREAM205_LAST, prepareDream205 } from '../e2e/fixtures/dream205'

export const dream205Ask: Ask = async (_s, prompt) => {
  const out = fakeDreamAsk(prompt)
  if (out !== null) return out
  if (prompt.startsWith('命令：本周小结')) return '这周在读城市热岛综述。'
  throw new Error(`没想到的提问：${prompt.slice(0, 40)}`)
}

/** 建 dream205 样本库（和 e2e 同一份）：返回库的根目录 */
export function makeDream205(base: string): string {
  const root = join(base, '库')
  execFileSync('git', ['init', '-q', '-b', 'main', root])
  for (const [p, x] of Object.entries(DREAM205_LAST)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), x)
  }
  prepareDream205(root)
  execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'add', '-A'])
  execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', '最后一篇'], {
    env: { ...process.env, GIT_AUTHOR_DATE: '2026-11-25 23:00:00 +0100', GIT_COMMITTER_DATE: '2026-11-25 23:00:00 +0100' },
  })
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Test'])
  execFileSync('git', ['-C', root, 'config', 'user.email', 'test@example.com'])
  return root
}

export const DREAM205_SETTINGS = normalizeDream({ folders: ['收件箱', '阅读', '剪藏', '周记', '项目', '生活', '写作'] })
export const DREAM205_NOW = new Date('2026-11-26T01:30:00+01:00')
