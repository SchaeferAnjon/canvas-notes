/**
 * 导出 PDF 印出来的正文（文档「⋯」「导出 PDF…」，renderer/export-doc.tsx）：去掉属性、白板位置行、行尾块编号；没有「# 标题」就在最前面补一行。
 * 单拿出来是纯函数，iPad 那份（apps/apple/CanvasCore/Format/ExportMd.swift 的 printBody）照它移植、对照样例测（task-l708p）。
 */
export function printBody(text: string, title: string): string {
  const body = text
    .replace(/\r\n/g, '\n')
    .replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '')
    .split('\n')
    .filter((l) => !/^\s*<!--\s*(card|column)\b.*-->\s*$/.test(l))
    .map((l) => l.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, ''))
    .join('\n')
  return /^\s*# /.test(body) ? body : `# ${title}\n\n${body}`
}
