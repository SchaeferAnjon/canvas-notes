// 测试从主进程里调：window.probe('notes.read', ['a.md']) → { ok, value } 或 { ok: false, error }
window.probe = async (name, args) => {
  const [g, m] = name.split('.')
  try {
    return { ok: true, value: await chrome.canvasNotes[g][m](...args) }
  } catch (e) {
    return { ok: false, error: String(e.message || e) }
  }
}
document.querySelector('#s').textContent = chrome.canvasNotes ? '有 chrome.canvasNotes ' + chrome.canvasNotes.version : '没有 chrome.canvasNotes'
