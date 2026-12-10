/**
 * 撤回的共用两步：
 * - revertRetry：撤回时撞上别处正在用 Git（占着 index.lock）：等一下再试，最多 6 次。视频这些在后台自己撤回的地方用。别的错照常抛出去。
 *   提交（commitPaths、commitAll）在 @cn/git 里自己就会等锁，不用这里。
 * - recheckCommit：撤回（git revert、revertPaths）是 git 直接改工作区，开着的编辑器只能等文件监听才知道，
 *   macOS 机器忙时监听晚到 6 到 12 秒。撤回完马上照那次提交改到的文件对一下账（Vault.recheck，和 AI 一轮写完、提交前同一套），
 *   开着的那篇当场换成撤回后的字。以前不这样：撤销以后紧接着跑 / 命令，命令读的还是编辑器里撤销前的字，又写回了文件（task-x532g）
 */
import * as git from '@cn/git'
import type { Vault } from './vault'

export async function revertRetry(root: string, hash: string): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      return await git.revert(root, hash)
    } catch (e) {
      if (!git.isLocked(e) || i >= 5) throw e
      await new Promise((r) => setTimeout(r, 120 * (i + 1)))
    }
  }
}

/** 提交 head（撤回的那一次）改到的笔记：不等监听，马上告诉开着的编辑器 */
export async function recheckCommit(v: Vault, head: string): Promise<void> {
  const c = (await git.log(v.root, 1, head))[0]
  if (c) await v.recheck(c.files.map((f) => f.path))
}
