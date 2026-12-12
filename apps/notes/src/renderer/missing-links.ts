/**
 * AI 这一轮写进笔记、库里找不到的链接：回答下面那一行提示的字（task-r79us）。AI 对话（AiPanel）、读 PDF 的 AI（reading/store）同一句，
 * 用的是底栏「库中未找到「…」」那一句，几条连着写「库中未找到「a」「b」」
 */
import { t } from '../shared/i18n'

export function missingAlert(missing: readonly { label: string }[] | undefined): string | undefined {
  if (!missing?.length) return undefined
  return t('库中未找到「{label}」', { label: [...new Set(missing.map((x) => x.label))].join('」「') })
}
