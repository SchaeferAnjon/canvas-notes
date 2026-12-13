// 回答里的 SVG 最宽到自己画布的宽（task-9pkxa）：画布宽从 <svg> 的 width 或 viewBox 读，包进小框那一页时写成 max-width
import { describe, expect, it } from 'vitest'
import { figPage, svgWidth } from '../src/shared/ai-fig'

describe('svgWidth：SVG 自己画布的宽', () => {
  it('只写 viewBox 时用 viewBox 的宽（逗号、负数起点也认）', () => {
    expect(svgWidth('<svg viewBox="0 0 360 190" xmlns="http://www.w3.org/2000/svg"><g/></svg>')).toBe(360)
    expect(svgWidth("<svg viewBox='-10,-5,420.5,200'></svg>")).toBe(420.5)
  })
  it('写了数字的 width（不带单位或 px）用它，比 viewBox 优先', () => {
    expect(svgWidth('<svg width="300" height="200" viewBox="0 0 600 400"></svg>')).toBe(300)
    expect(svgWidth('<svg width="280px" viewBox="0 0 600 400"></svg>')).toBe(280)
  })
  it('width 是百分比或别的单位时退回 viewBox；stroke-width 不当成 width', () => {
    expect(svgWidth('<svg width="100%" viewBox="0 0 360 190"></svg>')).toBe(360)
    expect(svgWidth('<svg stroke-width="2" viewBox="0 0 360 190"></svg>')).toBe(360)
    expect(svgWidth('<svg width="10cm"></svg>')).toBeNull()
  })
  it('认第一个 <svg>（外层那张），没有 svg 是 null', () => {
    expect(svgWidth('<?xml version="1.0"?>\n<svg viewBox="0 0 360 190"><svg width="50" viewBox="0 0 50 50"></svg></svg>')).toBe(360)
    expect(svgWidth('<div>没有图</div>')).toBeNull()
  })
})

describe('figPage：SVG 不放大，HTML 片段照旧占满宽', () => {
  it('SVG 包的那一页写上最宽到画布宽', () => {
    expect(figPage('svg', '<svg viewBox="0 0 360 190"></svg>', '图')).toContain('body>svg{max-width:min(100%,360px)}')
  })
  it('读不出画布宽的 SVG 照旧最宽占满栏', () => {
    const page = figPage('svg', '<svg><circle r="4"/></svg>', '图')
    expect(page).toContain('svg{display:block;max-width:100%;height:auto;margin:0 auto}')
    expect(page).not.toContain('body>svg')
  })
  it('HTML 片段、整页 HTML 不加', () => {
    expect(figPage('html', '<div><svg viewBox="0 0 360 190"></svg></div>', '图')).not.toContain('max-width')
    const whole = '<!doctype html><html><body><svg viewBox="0 0 360 190"></svg></body></html>'
    expect(figPage('html', whole, '图')).toBe(whole)
  })
})
