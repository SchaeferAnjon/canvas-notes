/// <reference types="vite/client" />
/**
 * 图里排公式用软件自带的 KaTeX（task-5rk3i，用户「按照推荐」：设计页「AI 回答排版和出图」里「小框只放行软件自带的 KaTeX」）。
 * 软件里画公式本来就是这一份 KaTeX（package.json 的 katex，界面那边打进包里）；这里把它的脚本和样式原样打进主进程，
 * 字体换成 data: 写进样式（小框的规则本来就许 data: 字体），交给页面的时候整段写进 <head>（attachments.ts 的 htmlRes）。
 * 这样小框的规则一个字不用改：页面还是只能用写在它自己里面的脚本、样式、字体，连不了网、读不到库里别的文件，也不用另开一个能读的地址。
 * 只给提到 katex 的页面（AI 照系统提示调用全局的 katex，FIG_RULE），别的页面不多这六百多 KB
 */
import js from 'katex/dist/katex.min.js?raw'
import css from 'katex/dist/katex.min.css?raw'

const FONTS = import.meta.glob<string>('../../node_modules/katex/dist/fonts/*.woff2', { query: '?inline', import: 'default', eager: true })

/** KaTeX 的 @font-face 每个写着 woff2、woff、ttf 三份地址：换成那一份 woff2 的 data:（浏览器都认 woff2，另两份用不着） */
const fontCss = css.replace(/src:url\(fonts\/([\w-]+)\.woff2\) format\("woff2"\)(?:,url\([^)]*\) format\("[^"]*"\))*/g, (m, name: string) => {
  const data = FONTS[`../../node_modules/katex/dist/fonts/${name}.woff2`]
  if (!data) throw new Error(`KaTeX 少了字体 ${name}.woff2`)
  return `src:url(${data}) format("woff2")`
})

/** 公式里的汉字（\text{路宽}）用正文那套无衬线，和软件里画的公式一样（DESIGN.md「AI 回答的排版」）；KaTeX 自己的字体里没有汉字，不然落到宋体上 */
const CJK = '.katex .cjk_fallback{font-family:-apple-system,"PingFang SC",sans-serif}'

/** 写进页面 <head> 的那一段：样式（字体在里面）+ 脚本（全局 katex） */
export const KATEX_HEAD = Buffer.from(`<style>${fontCss}${CJK}</style><script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
