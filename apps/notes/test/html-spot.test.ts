// 悬停预览、指着中间开着的 HTML（task-rl73y）：链接指的是页面里哪一段，按什么找
import { describe, expect, it } from 'vitest'
import { htmlSpot } from '../src/renderer/reading/html-frame'

const P = '可视化/SVM 大白话讲解.html'

describe('htmlSpot', () => {
  it('# 后面那截当 id 也当字找，再按链接文字找', () => {
    expect(htmlSpot(P, 'slider', '滑块那段')).toEqual({ id: 'slider', texts: ['slider', '滑块那段'] })
  })
  it('没写 #：按链接文字找', () => {
    expect(htmlSpot(P, undefined, '第 3 步')).toEqual({ texts: ['第 3 步'] })
  })
  it('网页那种 #:~:text=：取出那句话找，不当 id', () => {
    expect(htmlSpot(P, ':~:text=为什么要分数%20≥%201，而不是', '第 3 步')).toEqual({ texts: ['为什么要分数 ≥ 1，而不是', '第 3 步'] })
  })
  it('链接文字就是文件名、又没写 #：没有可找的', () => {
    expect(htmlSpot(P, undefined, 'SVM 大白话讲解.html')).toBeNull()
    expect(htmlSpot(P, undefined, 'SVM 大白话讲解')).toBeNull()
    expect(htmlSpot(P, undefined, '  ')).toBeNull()
  })
})
