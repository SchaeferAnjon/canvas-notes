import { expect, it } from 'vitest'
import { toastParts } from '../src/renderer/video/toast-parts'

it('CN-85：底部提示拆成状态词、文档名、时间、附带说明，拼回去和原话一样', () => {
  const text = '已记录到《未命名 3》 · 00:01 · 含此帧和前后 4 行'
  const p = toastParts(text)!
  expect(p).toEqual({ verb: '已记录到', doc: '未命名 3', rest: ['00:01', '含此帧和前后 4 行'] })
  expect(`${p.verb}《${p.doc}》${p.rest.map((x) => ' · ' + x).join('')}`).toBe(text)
  expect(toastParts('已记录到《Linear transformations and matrices》 · 00:10')).toEqual({ verb: '已记录到', doc: 'Linear transformations and matrices', rest: ['00:10'] })
  expect(toastParts('撤回了')).toBeNull()
})
