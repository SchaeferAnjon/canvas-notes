// 点顶栏图标弹出的小窗：读中间这一篇，数有多少字（不算空白）
const note = chrome.canvasNotes ? await chrome.canvasNotes.notes.getActive() : null
document.querySelector('#title').textContent = note ? note.title : '没有打开的笔记'
document.querySelector('#n').textContent = note ? note.text.replace(/\s/g, '').length : 0
