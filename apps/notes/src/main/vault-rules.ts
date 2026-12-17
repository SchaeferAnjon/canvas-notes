/**
 * 库规则文件（shared/vault-rules.ts）在库里的读写（task-yt3kj）：
 * - 库里没有：建它，单独提交一次；
 * - 有、没被改过的旧版：换成软件这一版，单独提交一次；
 * - 有、用户改过：一个字不动（设置 › 个性化那一行标「已修改」，比软件这一版旧时再标「默认有更新」）。
 * 跟着这台电脑走时（agent/follow.ts）才建：测试实例用真家目录时照旧不碰库
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as git from '@cn/git'
import { atomicWrite } from '@cn/atomic'
import { VAULT_RULES_PATH, vaultRulesFile, vaultRulesStale, vaultRulesState, type VaultRulesState, vaultRulesText } from '../shared/vault-rules'

const read = (root: string): Promise<string | null> =>
  readFile(join(root, VAULT_RULES_PATH), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })

/** 同一个库同时只做一次（打开库、AI 第一问可能一起来） */
const busy = new Map<string, Promise<void>>()

/** 建或升级（见文件头）；用户改过的不动 */
export function ensureVaultRules(root: string): Promise<void> {
  let p = busy.get(root)
  if (!p) {
    p = (async () => {
      const cur = await read(root)
      const state = vaultRulesState(cur)
      if (state !== 'missing' && state !== 'old') return
      await atomicWrite(join(root, VAULT_RULES_PATH), vaultRulesFile(), { mkdir: true })
      // 不翻：提交说明
      await git.commitPaths(root, [VAULT_RULES_PATH], state === 'missing' ? '库规则：新建' : '库规则：更新')
    })().finally(() => busy.delete(root))
    busy.set(root, p)
  }
  return p
}

/** 设置 › 个性化那一行要的：在哪、全文（不带头一行版本注释，那是软件自己认版本用的）、状态 */
export async function vaultRulesView(root: string): Promise<{ path: string; text: string; state: VaultRulesState; stale: boolean }> {
  const cur = await read(root)
  const state = vaultRulesState(cur)
  return { path: VAULT_RULES_PATH, text: vaultRulesText(cur ?? vaultRulesFile()), state, stale: cur !== null && state === 'modified' && vaultRulesStale(cur) }
}

/** 库里那份的正文（给读不到 .claude/rules 的引擎）；没有就是软件这一版 */
export async function vaultRulesNow(root: string): Promise<string> {
  return (await read(root)) ?? vaultRulesFile()
}
