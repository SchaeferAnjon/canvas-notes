/**
 * 画好的回答上划问过的那几句（旁支的虚线和小标，marks.ts 的 applyMarks）：AI 对话右栏、读 PDF / 网页的问框、视频问框、笔记里的讲解块共用这一块。
 * applyMarks 直接改 React 画好的 DOM（切文本节点、包 span、插小标），React 再去改这几处会找不到节点（removeChild / insertBefore 报错）。
 * 以前是里面的字可能变（认出来的链接变了）就整块换掉，库里多一篇、少一篇也换，回答里的图跟着重新加载，拖过的滑块复位（task-s7umc）。
 * 现在整块不换：React 改 DOM 之前（getSnapshotBeforeUpdate，这时 DOM 还没动）把划的原样退回去，改完（componentDidUpdate）再划上；
 * 图、公式这些原地留着。只有 watch 里的东西变了才退、再划（字、认链接用的那几样），别的重画不动它，选区也不被打断。
 * watch 要包住里面会自己重画的一切：宿主用和里面同一套订阅（同一次更新里一起重画，React 一次提交）。
 */
import { Component, type CSSProperties, type ReactNode, type Ref } from 'react'
import { applyMarks, type Mark } from './marks'

export interface MarkedProps {
  /** 要划的那几句；空、null（答着的时候）不划 */
  marks: readonly Mark[] | null | undefined
  /** 里面的字跟着变的那几样（回答的字、认链接用的库里文件、设置……）：有一样变了（按 ===）先退再划 */
  watch: readonly unknown[]
  className?: string
  style?: CSSProperties
  /** 这一块的元素（宿主找小标、闪一下用） */
  elRef?: Ref<HTMLDivElement>
  children: ReactNode
}

const marksKey = (m: MarkedProps['marks']) => (m?.length ? JSON.stringify(m) : '')
const sameWatch = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

export class Marked extends Component<MarkedProps> {
  private el: HTMLDivElement | null = null
  private undo: (() => void) | null = null

  private setEl = (el: HTMLDivElement | null) => {
    this.el = el
    const r = this.props.elRef
    if (typeof r === 'function') r(el)
    else if (r) (r as { current: HTMLDivElement | null }).current = el
  }

  private mark() {
    const m = this.props.marks
    if (this.el && m?.length) this.undo = applyMarks(this.el, [...m])
  }

  private clear() {
    this.undo?.()
    this.undo = null
  }

  componentDidMount() {
    this.mark()
  }

  getSnapshotBeforeUpdate(prev: MarkedProps): boolean {
    if (marksKey(prev.marks) === marksKey(this.props.marks) && sameWatch(prev.watch, this.props.watch)) return false
    this.clear()
    return true
  }

  componentDidUpdate(_prev: MarkedProps, _state: unknown, again: boolean) {
    if (again) this.mark()
  }

  componentWillUnmount() {
    this.clear()
  }

  render() {
    return (
      <div ref={this.setEl} className={this.props.className} style={this.props.style}>
        {this.props.children}
      </div>
    )
  }
}
