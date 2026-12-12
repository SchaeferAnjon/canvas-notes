/** 悬停预览 HTML 的样本（task-rl73y）：两份编的可视化页面，rl73y-peek-html 的测试和交付图共用 */
const filler = (n: number) => Array.from({ length: n }, (_, i) => `<p>填充第 ${i + 1} 段：先把分数想成一条坡，路边就是坡爬到高度 1 的地方。</p>`).join('\n')
const card = (n: number, title: string, extra = '') => `<div class="card"><span class="badge">第 ${n} 步</span><h2>${title}</h2>${extra}${filler(6)}</div>`
/** 中间开着的那篇：六张步骤卡，第 1 张正文里顺口提到「第 3 步」（按字找时要挑小牌那张卡，不挑这句）；脚本在页面里写一行字 */
export const SVM_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>SVM 大白话讲解</title>
<style>body{font:16px/1.7 sans-serif;margin:0;padding:24px;background:#f6f6f6}.card{background:#fff;border-radius:16px;padding:20px 28px;margin:0 0 24px}.badge{background:#222;color:#fff;border-radius:12px;padding:2px 10px}</style></head>
<body><h1>SVM 大白话讲解</h1><p id="ran">脚本没跑</p>
${card(1, '分数是什么', '<p>下面第 3 步会讲为什么要分数 ≥ 1。</p>')}
${card(2, '路边在哪')}
${card(3, '为什么要分数 ≥ 1，而不是 > 0 就够了？')}
${card(4, '罚款规则')}
${card(5, '倍数和路宽')}
${card(6, '多个特征时')}
<script>document.getElementById('ran').textContent='脚本跑了'</script></body></html>`
/** 别的那篇：#slider 那一节有一个滑块，拖了旁边的数跟着变；再有几张步骤卡 */
export const GD_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>梯度下降</title>
<style>body{font:16px/1.7 sans-serif;margin:0;padding:24px}.card{border:1px solid #ddd;border-radius:12px;padding:16px 24px;margin:0 0 20px}.badge{background:#0a7;color:#fff;border-radius:10px;padding:2px 8px}input{width:300px}</style></head>
<body><h1>梯度下降</h1>${filler(10)}
${card(1, '先站在坡上')}
${card(2, '看哪边往下')}
<section id="slider"><h2>学习率滑块</h2><input type="range" min="0" max="100" value="10" aria-label="学习率"><output>10</output>${filler(4)}</section>
${card(3, '走一步')}
${card(4, '走到底')}
<script>const r=document.querySelector('input[type=range]');r.addEventListener('input',()=>{document.querySelector('output').textContent=r.value})</script></body></html>`

