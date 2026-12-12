/**
 * 扩展程序的界面文字：跟着画布笔记的界面语言（后台敲门时软件报的，记在 chrome.storage.local），没连上过时照 Chrome 的语言；
 * 中文用原句，英文用画布笔记的英文表（shared/i18n，和软件同一张）
 */
import { type Lang, langOfLocale, type Params, tIn } from '../shared/i18n'
import { chrome } from './chrome'

let lang: Lang = langOfLocale(globalThis.navigator?.language)
export const t = (key: string, p?: Params): string => tIn(lang, key, p)
/** 读好记下的语言（小窗等它再画，后台、网页脚本说话前等它） */
export const langReady: Promise<void> = chrome.storage.local.get('lang').then(
  (r) => void (r.lang === 'zh' || r.lang === 'en' ? (lang = r.lang) : undefined),
  () => undefined,
)
// 软件换了界面语言（后台下次敲门时记下的）：这一页跟着换
chrome.storage.onChanged.addListener((ch, area) => {
  const v = area === 'local' ? ch.lang?.newValue : undefined
  if (v === 'zh' || v === 'en') lang = v
})
