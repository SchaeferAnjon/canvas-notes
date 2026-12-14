/** window.cnReading：读 PDF 边读边问（见 shared/reading.ts） */
import { ipcRenderer } from 'electron'
import type { AskEvent, CardEvent, CnReadingApi } from '../shared/reading'

export const readingApi: CnReadingApi = {
  noteSwitches: () => ipcRenderer.invoke('ainote:switches'),
  setNoteSwitch: (kind, s) => ipcRenderer.invoke('ainote:switch:set', kind, s),
  noteAppend: (req) => ipcRenderer.invoke('ainote:append', req),
  noteAsk: (req) => ipcRenderer.invoke('reading:note:ask', req),
  noteRemove: (req) => ipcRenderer.invoke('ainote:remove', req),
  noteHas: (note, key) => ipcRenderer.invoke('ainote:has', note, key),
  hlKinds: () => ipcRenderer.invoke('reading:hl:kinds'),
  saveHlKinds: (kinds) => ipcRenderer.invoke('reading:hl:kinds:save', kinds),
  hlAdd: (req) => ipcRenderer.invoke('reading:hl:add', req),
  hlSet: (pdf, id, key) => ipcRenderer.invoke('reading:hl:set', pdf, id, key),
  hlNote: (pdf, id, body) => ipcRenderer.invoke('reading:hl:note', pdf, id, body),
  hlRemove: (pdf, id) => ipcRenderer.invoke('reading:hl:remove', pdf, id),
  hlCount: (key) => ipcRenderer.invoke('reading:hl:count', key),
  hlRename: (key, name) => ipcRenderer.invoke('reading:hl:rename', key, name),
  readAt: (pdf) => ipcRenderer.invoke('reading:readAt:get', pdf),
  putReadAt: (pdf, o) => ipcRenderer.invoke('reading:readAt:put', pdf, o),
  readAtProps: (pdf) => ipcRenderer.invoke('reading:readAt:props', pdf),
  folderReads: (folder) => ipcRenderer.invoke('reading:pr:folder', folder),
  listPdfs: () => ipcRenderer.invoke('reading:listPdfs'),
  pdfData: (path) => ipcRenderer.invoke('reading:pdf', path),
  state: (pdf) => ipcRenderer.invoke('reading:state', pdf),
  saveState: (state) => ipcRenderer.invoke('reading:state:save', state),
  saveCrop: (pdf, page, png) => ipcRenderer.invoke('reading:crop', pdf, page, png),
  cropGaps: (pdf) => ipcRenderer.invoke('reading:crop-gaps', pdf),
  cropFill: (pdf, items) => ipcRenderer.invoke('reading:crop-fill', pdf, items),
  cropRetake: (pdf, to, png) => ipcRenderer.invoke('reading:crop-retake', pdf, to, png),
  ocr: (name) => ipcRenderer.invoke('reading:ocr', name),
  newThread: (pdf, page) => ipcRenderer.invoke('reading:thread', pdf, page),
  setText: (hash, pdf, pages, sizes) => ipcRenderer.invoke('reading:text:set', hash, pdf, pages, sizes),
  getText: (hash) => ipcRenderer.invoke('reading:text:get', hash),
  ask: (req) => ipcRenderer.invoke('reading:ask', req),
  stop: (id) => ipcRenderer.invoke('reading:stop', id),
  onAsk(cb) {
    const h = (_e: unknown, id: number, ev: AskEvent) => cb(id, ev)
    ipcRenderer.on('reading:event', h)
    return () => ipcRenderer.removeListener('reading:event', h)
  },
  onLater(cb) {
    const h = (_e: unknown, e: Parameters<typeof cb>[0]) => cb(e)
    ipcRenderer.on('reading:later', h)
    return () => ipcRenderer.removeListener('reading:later', h)
  },
  readNote: (pdf) => ipcRenderer.invoke('reading:note', pdf),
  reveal: (pdf) => ipcRenderer.invoke('reading:reveal', pdf),
  htmlMeta: (path) => ipcRenderer.invoke('reading:htmlMeta', path),
  onOpenAt(cb) {
    const h = (_e: unknown, a: Parameters<typeof cb>[0]) => cb(a)
    ipcRenderer.on('reading:openAt', h)
    return () => ipcRenderer.removeListener('reading:openAt', h)
  },
  cards: (scope) => ipcRenderer.invoke('reading:cards', scope),
  draftCards: (job, scope, ids) => ipcRenderer.invoke('reading:cards:draft', job, scope, ids),
  stopCards: (job) => ipcRenderer.invoke('reading:cards:stop', job),
  onCards(cb) {
    const h = (_e: unknown, ev: CardEvent) => cb(ev)
    ipcRenderer.on('reading:cards:event', h)
    return () => ipcRenderer.removeListener('reading:cards:event', h)
  },
  keepCard: (id, patch) => ipcRenderer.invoke('reading:cards:keep', id, patch),
  sendCards: (scope, cards) => ipcRenderer.invoke('reading:cards:send', scope, cards),
  undoCards: (scope, ids) => ipcRenderer.invoke('reading:cards:undo', scope, ids),
  ankiStatus: () => ipcRenderer.invoke('reading:anki:status'),
  openAnki: (browse) => ipcRenderer.invoke('reading:anki:open', browse),
  ankiReview: (folder) => ipcRenderer.invoke('reading:anki:review', folder),
  ankiDownload: () => ipcRenderer.invoke('reading:anki:download'),
  viz: (req) => ipcRenderer.invoke('reading:viz', req),
  forget: (pdf) => ipcRenderer.invoke('reading:forget', pdf),
  saveBilingual: (req) => ipcRenderer.invoke('reading:bilingual:save', req),
  capture: (wcId, rect) => ipcRenderer.invoke('reading:capture', wcId, rect),
  commit: (paths, message) => ipcRenderer.invoke('reading:commit', paths, message),
}
