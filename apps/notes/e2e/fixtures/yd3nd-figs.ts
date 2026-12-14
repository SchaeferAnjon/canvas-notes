/** 回答里的图右边的字被切（task-yd3nd）：测试和交付页截图共用的几张图 */

/** 用户那张的写法：四步流程，右边各一句「见过：…」，字按半个字宽估、写出了 viewBox */
const FLOW_SVG = (title: string) =>
  [
    `<svg viewBox="0 0 420 330" xmlns="http://www.w3.org/2000/svg" font-size="13"><title>${title}</title>`,
    ...[
      ['① 读信号', '一长串「时间, 读数」', '见过：皮肤电那张图'],
      ['② 切段', '按看视频的时间截出来', '见过：38 段视频的时间点'],
      ['③ 每段变成表里一行', '几列特征 + 最后一列标签', '见过：心率起伏、皮肤电涨幅那两列'],
      ['④ 拿表考试', '留一个人：练 + 考', '见过：留一的那几张图'],
    ].map(
      ([a, b, c], i) =>
        `<rect x="20" y="${10 + i * 80}" width="230" height="62" rx="6" style="fill:var(--cn-fill);stroke:var(--cn-c1)"/>` +
        `<text x="32" y="${34 + i * 80}" style="fill:var(--cn-text)" font-weight="600">${a}</text>` +
        `<text x="32" y="${56 + i * 80}" style="fill:var(--cn-text-2)">${b}</text>` +
        `<text x="262" y="${45 + i * 80}" style="fill:var(--cn-c1)">${c}</text>`,
    ),
    '</svg>',
  ].join('\n')

/** 只写死宽高、没写 viewBox 的 SVG（640 宽，右栏放不下） */
const FIXED_SVG = [
  '<svg width="640" height="160" xmlns="http://www.w3.org/2000/svg" font-size="13"><title>写死宽的流程</title>',
  '<rect x="10" y="20" width="200" height="60" rx="6" style="fill:var(--cn-fill);stroke:var(--cn-c2)"/><text x="22" y="55" style="fill:var(--cn-text)">① 读信号</text>',
  '<rect x="230" y="20" width="200" height="60" rx="6" style="fill:var(--cn-fill);stroke:var(--cn-c2)"/><text x="242" y="55" style="fill:var(--cn-text)">② 切段</text>',
  '<text x="450" y="55" style="fill:var(--cn-c1)">见过：38 段视频的时间点</text>',
  '<text x="22" y="130" style="fill:var(--cn-text-2)">最右边这句也要看得全：每段视频是表里一行</text>',
  '</svg>',
].join('\n')

/** 写死像素宽的 HTML 片段（640 宽三栏） */
const FIXED_HTML = [
  '<div style="width:640px;display:flex;gap:12px;font-size:13px">',
  '<div style="width:200px;padding:8px;border:1px solid var(--cn-c1);border-radius:6px">① 读信号</div>',
  '<div style="width:200px;padding:8px;border:1px solid var(--cn-c1);border-radius:6px">② 切段</div>',
  '<div id="last" style="width:200px;padding:8px;color:var(--cn-c1)">见过：38 段视频的时间点</div>',
  '</div>',
].join('')

/** 很宽的整页 HTML（680 宽，中间放得下）：右栏里缩到字不到 9 像素 */
const WIDE_PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><title>很宽的流程</title><style>body{margin:0;font:13px/1.5 sans-serif;color:var(--cn-text)}.row{width:680px;display:flex;gap:10px}.row div{flex:1;padding:8px;border:1px solid var(--cn-c1);border-radius:6px}</style></head>' +
  '<body><div class="row"><div>① 读信号</div><div>② 切段</div><div>③ 每段变成表里一行</div><div id="last">④ 见过：留一的那几张图</div></div></body></html>'

export const FIGS = {
  flow: { ask: '实验四步画个图', title: '实验四步全流程', answer: '下图画的是整个实验的四步：\n\n```svg\n' + FLOW_SVG('实验四步全流程') + '\n```\n\n最关键的是第 ③ 步那张表。' },
  fixedSvg: { ask: '写死宽的图', title: '写死宽的流程', answer: '下图：\n\n```svg\n' + FIXED_SVG + '\n```\n\n完。' },
  fixedHtml: { ask: '写死宽的网页', title: '写死宽的网页', answer: '下图：\n\n```html\n' + FIXED_HTML + '\n```\n\n完。' },
  wide: { ask: '很宽的图', title: '很宽的流程', answer: '下图：\n\n```html\n' + WIDE_PAGE + '\n```\n\n完。' },
}

/** 库里那张（用户库里「实验四步全流程.html」的写法，造一张）：整页 HTML 里一张字写出画布的 SVG */
export const VAULT_FIG = '计划与调研/实验四步全流程（样例）.html'
export const VAULT_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>实验四步全流程（样例）</title><style>body{margin:0;padding:16px;font:13px/1.5 sans-serif;color:var(--cn-text)}svg{display:block;max-width:100%;height:auto}</style></head><body>${FLOW_SVG('实验四步全流程')}</body></html>`
