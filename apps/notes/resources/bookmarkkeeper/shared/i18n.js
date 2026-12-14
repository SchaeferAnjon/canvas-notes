// 书签管家几页（新标签页、整理书签、设置）的字跟画布笔记的界面语言（Canvas Notes 加的，task-99etn）：chrome.i18n.getUILanguage() 由画布笔记给
// （网页预加载 preload/ext-page.ts 照设置 › 一般 › 语言），英文界面是 en。每页在自己的脚本之前载入：
// L(中文, 英文) 挑一句，N(数, 单数, 复数) 写英文的个数；页面里写死的字带 data-en（data-en-placeholder 是提示字），这里一次换掉。
// 换语言以后要重新打开这一页才换（和 macOS 自带的几处一样）。
(() => {
  const lang = String((window.chrome && chrome.i18n && chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) || '').toLowerCase();
  const en = lang.startsWith('en');
  window.NT_EN = en;
  window.L = (zh, enText) => (en ? enText : zh);
  window.N = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  if (!en) return;
  document.documentElement.lang = 'en';
  for (const el of document.querySelectorAll('[data-en]')) {
    if (el.tagName === 'TITLE') document.title = el.dataset.en;
    else el.innerHTML = el.dataset.en;
  }
  for (const el of document.querySelectorAll('[data-en-placeholder]')) el.placeholder = el.dataset.enPlaceholder;
})();
