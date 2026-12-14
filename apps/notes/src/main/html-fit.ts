/**
 * 嵌着的 HTML（回答里的图、笔记里嵌的可视化、梦游对照，地址带 ?fit）和中间打开的 HTML（?nav）末尾加的小段脚本，文件本身不动。
 *
 * WHOLE（?fit、?nav 都加，task-yd3nd）：AI 画的 SVG 字常常写出画布。SVG 的 <text> 不换行，AI 又按半个字宽估中文，
 * 「见过：38 段视频的时间点」写到 viewBox 外面，浏览器照 SVG 的规矩把画布外的裁掉，栏再宽也看不全。
 * 这里在页面画好以后量每张最外层 SVG 里的字（<text>），画布包不住就把 viewBox 往外扩到包住（四边留 4），
 * 写死了 width / height 的跟着同比例加大（字照原尺寸，不缩）；只写了 width / height、没写 viewBox 的补上 viewBox，栏窄时整张跟着缩。
 * 页面脚本后画出来的字（D3 这类）在载完 0.5 秒再量一次。公式（.katex 里的 SVG）、SVG 里套的 SVG 不动。
 * 这一页比框宽（AI 写死了像素宽）：整页按框宽等比缩小（body 的 zoom，字跟着小，完整显示，不出横向滚动条），框变宽再量；
 * 放得下的不动，所以中间栏够宽时是原尺寸，不够宽时铺满不裁字。
 *
 * FIT（?fit 才加，task-m552v 起报高度）：
 * - 报给外面 { cnFit: 高, cnZoom: 缩成原来的几分之几, cnText: 最小的字现在几像素 }：高跟着变（renderer/viz-embed.ts fitFrame），
 *   回答里的图缩到字太小时（renderer/ai-fig.tsx）出「在中间打开」看原尺寸。cnZoom 是整页 zoom 和每张 SVG 实际宽 ÷ 原来宽里最小的那个。
 */

const WHOLE_JS = `(()=>{
const roots=()=>[...document.querySelectorAll('svg')].filter(s=>!s.parentElement.closest('svg')&&!s.closest('.katex'));
const num=v=>{const m=/^\\s*(\\d+(?:\\.\\d+)?)\\s*(px)?\\s*$/.exec(v||'');return m?Number(m[1]):0};
function whole(){for(const s of roots()){
if(!s.hasAttribute('viewBox')){const w=num(s.getAttribute('width')),h=num(s.getAttribute('height'));if(!(w>0&&h>0))continue;s.setAttribute('viewBox','0 0 '+w+' '+h)}
const v=s.viewBox.baseVal;if(!v||!(v.width>0&&v.height>0))continue;
const M=s.getScreenCTM();if(!M)continue;const I=M.inverse();
let l=v.x,t=v.y,r=v.x+v.width,b=v.y+v.height;const l0=l,t0=t,r0=r,b0=b;
for(const x of s.querySelectorAll('text')){if(x.closest('svg')!==s)continue;let bb;try{bb=x.getBBox()}catch(e){continue}if(!bb.width&&!bb.height)continue;
const C=x.getScreenCTM();if(!C)continue;for(const[px,py]of[[bb.x,bb.y],[bb.x+bb.width,bb.y],[bb.x,bb.y+bb.height],[bb.x+bb.width,bb.y+bb.height]]){
const p=new DOMPoint(px,py).matrixTransform(C).matrixTransform(I);l=Math.min(l,p.x-4);t=Math.min(t,p.y-4);r=Math.max(r,p.x+4);b=Math.max(b,p.y+4)}}
if(l>=l0-0.5&&t>=t0-0.5&&r<=r0+0.5&&b<=b0+0.5)continue;
const kw=(r-l)/v.width,kh=(b-t)/v.height;s.setAttribute('viewBox',[l,t,r-l,b-t].map(n=>Math.round(n*10)/10).join(' '));
const w=num(s.getAttribute('width')),h=num(s.getAttribute('height'));if(w)s.setAttribute('width',String(Math.round(w*kw)));if(h)s.setAttribute('height',String(Math.round(h*kh)));
s.dataset.cnWhole='1'}}
const d=document.documentElement;let lw=-1;
function fitWidth(){const b=document.body;if(!b)return;b.style.zoom='';const cw=d.clientWidth,sw=d.scrollWidth;if(cw>0&&sw>cw+1)b.style.zoom=String(cw/sw)}
const width=()=>{if(d.clientWidth!==lw){lw=d.clientWidth;fitWidth()}};
const go=()=>{whole();lw=-1;width();setTimeout(()=>{whole();lw=-1;width()},500)};
if(document.readyState==='complete')go();else addEventListener('load',go);
new ResizeObserver(width).observe(d);
})()`

const FIT_JS = `(()=>{
const d=document.documentElement;let lh='';
const roots=()=>[...document.querySelectorAll('svg')].filter(s=>!s.parentElement.closest('svg')&&!s.closest('.katex'));
const num=v=>{const m=/^\\s*(\\d+(?:\\.\\d+)?)\\s*(px)?\\s*$/.exec(v||'');return m?Number(m[1]):0};
function look(){const zoom=document.body&&parseFloat(document.body.style.zoom)||1;let z=zoom,txt=1/0,n=0;
for(const s of roots()){const v=s.viewBox&&s.viewBox.baseVal;const nat=num(s.getAttribute('width'))||(v&&v.width)||0;const w=s.getBoundingClientRect().width;if(nat>0&&w>0)z=Math.min(z,w*zoom/nat);
for(const x of s.querySelectorAll('text')){if(++n>400)break;const C=x.getScreenCTM();const f=parseFloat(getComputedStyle(x).fontSize);if(C&&f>0)txt=Math.min(txt,f*Math.hypot(C.a,C.b)*zoom)}}
const w=document.createTreeWalker(document.body||d,NodeFilter.SHOW_TEXT);let k=0;
while(w.nextNode()&&k<400){const e=w.currentNode.parentElement;if(!e||!w.currentNode.data.trim()||e.closest('svg,script,style'))continue;k++;const f=parseFloat(getComputedStyle(e).fontSize);if(f>0)txt=Math.min(txt,f*zoom)}
return{z:Math.round(z*1000)/1000,t:txt===1/0?0:Math.round(txt*10)/10}}
const r=()=>{const h=Math.ceil(d.getBoundingClientRect().height);const L=look();const key=h+'|'+L.z+'|'+L.t;if(h&&key!==lh){lh=key;parent.postMessage({cnFit:h,cnZoom:L.z,cnText:L.t},'*')}};
addEventListener('load',()=>{r();setTimeout(r,600)});new ResizeObserver(r).observe(d)})()`

export const WHOLE = Buffer.from(`<script>${WHOLE_JS}</script>`)
export const FIT = Buffer.from(`<script>${FIT_JS}</script>`)
