// 后台：⌘K 里点「显示字数」时，在底栏说一句这一篇有多少字。监听要写在最上面一层（后台随时会被停掉、有事再叫醒）
chrome.canvasNotes?.commands.onRun(async (id) => {
  if (id !== 'count') return
  const note = await chrome.canvasNotes.notes.getActive()
  await chrome.canvasNotes.workspace.notice(note ? `《${note.title}》${note.text.replace(/\s/g, '').length} 字` : '没有打开的笔记')
})
