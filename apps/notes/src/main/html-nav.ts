/**
 * 库里 HTML 的「到那一段」（task-rl73y）：地址带 ?nav 时，主进程在页面末尾加这一小段脚本（同 ?fit 报高度那段，文件本身不动）。
 * HTML 在没有来源的沙箱 iframe 里，外面碰不到里面的字；外面 postMessage({ cnNav }) 进来，这段在页面里找、滚、闪：
 * - 找：先按 id（链接 # 后面那截，也认 name），再按字（# 后面那截、链接文字；去掉空白和 - _，AI 常把「第 3 步」写成 #第-3-步；不分大小写）：
 *   找包着这几个字的最小的那几个元素，字正好一样的、标题优先，再按先后；页面是脚本画出来的，找不到每 100 毫秒再找，最多 1.5 秒。
 * - 那一段：从找到的往外扩到 section / article / li 这类块，或扩到再大就超过大半屏（至少按 1000 高算：浮窗里只有 400 来高，卡比它高也算一段）为止（「第 3 步」小牌 → 整张卡）；
 *   扩不出去的标题带上它下面那些兄弟元素，到下一个同级标题前。
 * - 滚：place 'third' 那一段的顶停在可视区上方三分之一（中间栏，同读 PDF 跳到段），'top' 停在顶上留 12（悬停浮窗），'none' 不滚（只闪）。
 * - 闪：一块淡底 + 左边 2px 强调色竖线（颜色外面给，同文档里跳过去闪的那道）；flash 'blink' 1.6 秒后 0.4 秒淡出，'hold' 一直亮着（浮窗里）。
 * ifShown：那一段不在页面可视区里就不闪、不滚，报「hidden」（悬停时不在屏上的改弹浮窗，task-rl73y 第 1 件）。带 id0 的回一句 { cnNavReply: id0, r: 'shown' | 'hidden' | 'miss' }。
 * 找到的那块在 window.__cnNav 里记一笔（e2e 读）。Esc 报给外面（焦点在页面里时软件收不到按键，悬停浮窗靠它收）。
 */
const NAV_JS = `(()=>{
const N=s=>(s||'').replace(/[\\s_-]+/g,'').toLowerCase();
const SKIP=/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/;
const BLOCK=/^(SECTION|ARTICLE|LI|DETAILS|FIGURE|TR|ASIDE|BLOCKQUOTE)$/;
const H=/^H([1-6])$/;
let mark=null,els=[],timers=[];
function minimal(el,w,out){let any=false;for(const c of el.children){if(SKIP.test(c.tagName))continue;if(N(c.textContent).includes(w)){any=true;minimal(c,w,out)}}if(!any)out.push(el)}
function byText(t){const w=N(t);const b=document.body;if(!w||!b||!N(b.textContent).includes(w))return null;const out=[];minimal(b,w,out);
const ok=out.filter(e=>e!==b&&e.getClientRects().length);const sc=e=>(N(e.textContent)===w?0:2)+(H.test(e.tagName)?0:1);ok.sort((a,c)=>sc(a)-sc(c));return ok[0]||null}
function find(q){if(q.id){const e=document.getElementById(q.id)||document.getElementsByName(q.id)[0];if(e)return e}for(const t of q.texts||[]){const e=byText(t);if(e)return e}return null}
function block(m){const lim=Math.max(innerHeight*0.9,1000);let b=m;while(!BLOCK.test(b.tagName)){const p=b.parentElement;if(!p||p===document.body||p===document.documentElement||p.getBoundingClientRect().height>lim)break;b=p}
const h=H.exec(b.tagName);if(!h)return[b];const list=[b];let top=b.getBoundingClientRect().top;for(let s=b.nextElementSibling;s;s=s.nextElementSibling){const k=H.exec(s.tagName);if(k&&Number(k[1])<=Number(h[1]))break;if(s.getBoundingClientRect().bottom-top>lim)break;list.push(s)}return list}
function box(){let l=1/0,t=1/0,r=-1/0,b=-1/0;for(const e of els){const x=e.getBoundingClientRect();if(!x.width&&!x.height)continue;l=Math.min(l,x.left);t=Math.min(t,x.top);r=Math.max(r,x.right);b=Math.max(b,x.bottom)}return l===1/0?null:{l,t,r,b}}
function place(){if(!mark)return;const x=box();if(!x)return;const L=Math.max(0,x.l-8+scrollX);mark.style.left=L+'px';mark.style.top=(x.t-4+scrollY)+'px';mark.style.width=(x.r+8+scrollX-L)+'px';mark.style.height=(x.b-x.t+8)+'px'}
function clear(){for(const t of timers)clearTimeout(t);timers=[];if(mark)mark.remove();mark=null;els=[]}
function scroller(e){for(let p=e.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){const o=getComputedStyle(p).overflowY;if((o==='auto'||o==='scroll')&&p.scrollHeight>p.clientHeight+1)return p}return null}
function go(q,m){const nx=block(m);if(q.ifShown){const o=els;els=nx;const y=box();els=o;if(!y||y.t>innerHeight-8||y.b<8)return false}clear();els=nx;const x=box();if(q.place&&q.place!=='none'&&x){const s=scroller(els[0]);const top=s?s.getBoundingClientRect().top:0;const vh=s?s.clientHeight:innerHeight;
const off=q.place==='third'?vh/3:12;const d=x.t-top-off;const how=q.place==='third'?'smooth':'instant';if(s)s.scrollBy({top:d,behavior:how});else scrollBy({top:d,behavior:how})}
mark=document.createElement('div');mark.id='cn-nav-mark';mark.setAttribute('aria-hidden','true');
mark.style.cssText='position:absolute;pointer-events:none;z-index:2147483647;box-sizing:border-box;border-left:2px solid '+q.acc+';border-radius:0 4px 4px 0;background:'+q.tint+';transition:opacity .4s';
document.documentElement.appendChild(mark);place();
window.__cnNav={text:N(m.textContent).slice(0,80),tag:m.tagName,block:els.length,hold:q.flash==='hold'};
if(q.flash!=='hold'){const k=mark;timers.push(setTimeout(()=>{k.style.opacity='0'},1600),setTimeout(()=>{if(mark===k)clear()},2000))}return true}
addEventListener('scroll',place,true);addEventListener('resize',place);
addEventListener('message',e=>{if(e.source!==parent)return;const q=e.data&&e.data.cnNav;if(!q)return;const reply=r=>q.id0!==undefined&&parent.postMessage({cnNavReply:q.id0,r},'*');let n=0;const t=()=>{const m=find(q);if(m)return reply(go(q,m)?'shown':'hidden');if(++n<15)setTimeout(t,100);else{clear();window.__cnNav={miss:true};reply('miss')}};t()});
addEventListener('keydown',e=>{if(e.key==='Escape')parent.postMessage({cnEsc:1},'*')});
})()`

export const NAV = Buffer.from(`<script>${NAV_JS}</script>`)
