/** 主世界里的 MathJax（预加载在隔离世界，读不到 window.MathJax）：单独一个文件，剪藏对照样例的测试不打包它 */
import { webFrame } from 'electron'
import { tagMathJaxInPage } from './mathjax-tag'

/**
 * MathJax 3 的公式在网页里只剩画出来的样子：到网页自己的世界里（MathJax 在那儿）把每个公式的原文写到容器的 data-cn-tex 上，
 * 隔离世界里的预加载、整页剪藏的克隆都读得到（做法在 mathjax-tag.ts，Chrome 扩展程序也用它）
 */
export function tagMathJax(): Promise<unknown> {
  return webFrame.executeJavaScript(`(${tagMathJaxInPage.toString()})()`).catch(() => 0)
}
