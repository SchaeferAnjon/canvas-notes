/**
 * 画面上露着的中文（在页面里跑：page.evaluate(visibleHan)）：看得见的字、输入框的提示字、悬停提示和无障碍名字（title、aria-label、data-tip）。
 * 编辑器、可编辑的块里是用户的字，不算。界面文字对照表的截图（ui-text-audit-shots）拿它找中文的位置，
 * 英文界面不露中文那条（en-no-han.spec.ts）拿它找漏翻的字。只能用页面里有的东西（整个函数被序列化进页面跑）
 */
export function visibleHan(): { items: { text: string; box: number[]; kind: 'text' | 'placeholder' }[]; tips: string[] } {
  const HAN = /\p{Script=Han}/u
  const items: { text: string; box: number[]; kind: 'text' | 'placeholder' }[] = []
  const vis = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
  const box = (r: DOMRect) => [r.x, r.y, r.width, r.height].map((v) => Math.round(v))
  const mine = '.cm-content, .ProseMirror, [contenteditable="true"]'
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!t || !HAN.test(t)) continue
    const el = n.parentElement!
    if (el.closest(mine)) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
    const rg = document.createRange()
    rg.selectNodeContents(n)
    const r = rg.getBoundingClientRect()
    if (!vis(r)) continue
    items.push({ text: t, box: box(r), kind: 'text' })
  }
  for (const el of document.querySelectorAll<HTMLInputElement>('[placeholder]')) {
    const r = el.getBoundingClientRect()
    if (vis(r) && HAN.test(el.placeholder) && !el.closest(mine)) items.push({ text: el.placeholder, box: box(r), kind: 'placeholder' })
  }
  const tips = new Set<string>()
  for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label], [data-tip]')) {
    const r = el.getBoundingClientRect()
    if (!vis(r) || el.closest(mine)) continue
    for (const v of [el.getAttribute('title'), el.getAttribute('aria-label'), el.getAttribute('data-tip')]) if (v && HAN.test(v)) tips.add(v)
  }
  return { items, tips: [...tips] }
}
