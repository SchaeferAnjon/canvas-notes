// 公开导出顺着 import 找文件（scripts/public-export.mjs 的 importsOf，画布笔记、画布今日、画布订阅三个导出脚本共用）
import { describe, expect, it } from 'vitest'
// @ts-expect-error 导出脚本是 .mjs，没有类型
import { importsOf } from '../public-export.mjs'

describe('importsOf', () => {
  it('认 import、export … from、import()、只为副作用的 import', () => {
    const code = ["import a from './a'", "import type { B } from '@cn/format'", "export * from './c'", "import './side.css'", "const d = await import('./d')"].join('\n')
    expect(importsOf(code)).toEqual(['./a', '@cn/format', './c', './side.css', './d'])
  })

  it("注释里举例写的不算：文档注释里的「import '…'」、整行注释里的 import（2026-12-11 画布今日导出把「…」当成包停住）", () => {
    const code = ["/** import / export … from '…'、import '…'、importScripts('…') */", "// import 'x'", '  /*', "   * import 'y'", '   */', "import b from 'pkg'"].join('\n')
    expect(importsOf(code)).toEqual(['pkg'])
  })

  it('字符串里的 /* 不吃掉后面的 import', () => {
    expect(importsOf(["const glob = 'packages/*/test'", "import c from './c'", "const end = '*/'"].join('\n'))).toEqual(['./c'])
  })

  it("别的东西的 .import('…') 不算：系统脚本里的 ObjC.import('Vision')（0.3.17 画布今日导出把 Vision 当成包停住）", () => {
    expect(importsOf(["const SCRIPT = `ObjC.import('Vision')`", "const d = await import('./d')"].join('\n'))).toEqual(['./d'])
  })
})
