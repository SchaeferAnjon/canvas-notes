// 嵌着的 HTML 末尾加的两段脚本（task-yd3nd，main/html-fit.ts）：写在模板字符串里，转义写错了页面里只会静静地不跑，这里先保证它们是能跑的 JS
import { describe, expect, it } from 'vitest'
import { FIT, WHOLE } from '../src/main/html-fit'

const js = (b: Buffer) => /^<script>([\s\S]*)<\/script>$/.exec(b.toString('utf8'))![1]!

describe('html-fit 的两段脚本', () => {
  it('包在一个 <script> 里、是能解析的 JS', () => {
    for (const b of [WHOLE, FIT]) expect(() => new Function(js(b))).not.toThrow()
  })
  it('数字的正则照原样写进页面（反斜杠没被吃掉）', () => {
    expect(js(WHOLE)).toContain('/^\\s*(\\d+(?:\\.\\d+)?)\\s*(px)?\\s*$/')
    expect(js(FIT)).toContain('cnFit:h,cnZoom:L.z,cnText:L.t')
  })
})
