// 端到端测试用：点了右键菜单、选中工具条、快捷键，底栏说一句；「探针试接口」把几样新接口的结果说出来
const say = (t) => chrome.canvasNotes.workspace.notice(t)

chrome.canvasNotes.menus.onClicked((info) => say(`探针 ${info.id} · ${info.selection ?? ''} · ${info.url ?? ''}`))

// 一个 1×1 的 PNG
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

chrome.canvasNotes.commands.onRun(async (id) => {
  if (id === 'hello') return say('探针 你好')
  if (id === 'video') {
    // 视频资料：右栏放着的视频取字幕、截第 3 秒的画面（后台开一页截）
    try {
      const page = await chrome.canvasNotes.web.activePage()
      const cues = await chrome.canvasNotes.video.cues(page.url)
      const frame = await chrome.canvasNotes.video.frame(page.url, 3)
      const jpeg = frame ? atob(frame.jpeg) : ''
      return say(`探针视频 字幕 ${cues ? cues.cues.length : 'null'} · 第一句 ${cues ? cues.cues[0].text : ''} · 画面 ${jpeg.charCodeAt(0) === 0xff && jpeg.charCodeAt(1) === 0xd8 ? 'jpeg' : 'null'}`)
    } catch (e) {
      return say(`探针视频 出错 ${e.message}`)
    }
  }
  if (id !== 'api') return
  const out = []
  try {
    const page = await chrome.canvasNotes.web.activePage()
    const models = await chrome.canvasNotes.ai.models()
    out.push(`模型 ${Array.isArray(models) ? 'ok' : 'bad'}`)
    const r = await chrome.canvasNotes.pairing.pair(page.url, '探针笔记.md')
    out.push(`配上 ${r.note.title}`)
    const notes = await chrome.canvasNotes.pairing.notes(page.url)
    out.push(`配对 ${notes.map((n) => n.title).join('、')}`)
    out.push(`字幕 ${JSON.stringify(await chrome.canvasNotes.video.cues(page.url))}`)
    const answer = await chrome.canvasNotes.ai.ask({ prompt: '这张图是什么', images: [{ type: 'image/png', data: DOT }] })
    out.push(`带图 ${answer ? 'ok' : 'empty'}`)
    const un = await chrome.canvasNotes.pairing.unpair(page.url)
    out.push(`拆开 ${un ? un.path : 'null'}`)
  } catch (e) {
    out.push(`出错 ${e.message}`)
  }
  say(`探针接口 ${out.join(' | ')}`)
})
