/**
 * 外面（同步盘、另一台机器、AI）改了正在改的这篇时底栏说的话。文档里打字、真白板改卡、文档白板改字弹层都用这两句
 * （第 5 轮：三处三种说法，「外部 / 外面」「另一版 / 外面那版」、「」/《》混着用）。笔记名一律用《》。
 */
import { titleOf } from '../shared/layout'
import { t } from '../shared/i18n'

/** 改的不是同一处，合在一起了 */
export const sayMerged = (path: string) => t('《{name}》在外部被修改，已合并，正在输入的内容均已保留', { name: titleOf(path) })

/** 改了同一处：留你的版本，外面那版存成冲突副本（copy 是副本路径；存不成给 error；还在存给 null） */
export function saySameSpot(path: string, others: boolean, copy: { path: string } | { error: string } | null): string {
  // 几种情况各是一整句（英文语序不一样，不拼）
  const name = titleOf(path)
  if (!copy) return others ? t('《{name}》的同一段在外部被修改：已保留本地版本，并合并外部其他改动', { name }) : t('《{name}》的同一段在外部被修改：已保留本地版本', { name })
  if ('path' in copy) {
    const copyName = titleOf(copy.path)
    return others
      ? t('《{name}》的同一段在外部被修改：已保留本地版本，并合并外部其他改动，外部版本已存为《{copy}》', { name, copy: copyName })
      : t('《{name}》的同一段在外部被修改：已保留本地版本，外部版本已存为《{copy}》', { name, copy: copyName })
  }
  return others
    ? t('《{name}》的同一段在外部被修改：已保留本地版本，并合并外部其他改动，外部版本存为副本失败（{error}）', { name, error: copy.error })
    : t('《{name}》的同一段在外部被修改：已保留本地版本，外部版本存为副本失败（{error}）', { name, error: copy.error })
}

/** 真白板上正改着的卡被外面删了：卡连同打的字放回去，外面那版存成冲突副本（第 6 轮：以前框当场消失、字哪儿都没有） */
export function sayCardBack(copy: { path: string } | { error: string }): string {
  // 正看着的就是这块白板，不再写它的名字；底栏放得下（第 6 轮设计复审）
  return 'path' in copy ? t('正在编辑的卡在外部被删除：已恢复，外部版本已存为《{copy}》', { copy: titleOf(copy.path) }) : t('正在编辑的卡在外部被删除：已恢复，外部版本存为副本失败（{error}）', { error: copy.error })
}
