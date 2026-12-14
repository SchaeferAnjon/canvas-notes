/**
 * 回到当时卡住的那份 PDF、那篇读 PDF 笔记时，顶上一行细条（task-o45xb）：「✦ 梦游可视化 · 标题 · 第 5 页　打开　×」。
 * 一份 PDF、一篇笔记对着整页，没有哪一段能挂小图标（PDF 的页面是画出来的；收下前笔记里也还没有那张图），所以统一用细条；
 * 收下以后那张图就嵌在笔记那一段末尾，细条不再出。打开 = 整页开那张图；× = 这张看过了（几处提示一起消失，报告里那一条照旧在）。
 */
import { Codicon } from '@cn/design'
import { t } from '../../shared/i18n'
import { markVizSeen, openViz, useViz } from './viz-new'
import './viz-cards.css'

export function VizBar(props: { path: string }) {
  const { fresh, report } = useViz()
  const here = fresh.filter((v) => v.item.vizSrc?.path === props.path || v.note === props.path)
  const v = here[0]
  if (!v) return null
  return (
    <div className="vz-bar" role="status" data-testid="dream-viz-bar">
      <Codicon name="wand" size={14} className="ic" />
      <span className="k">{t('梦游可视化')}</span>
      <span className="t">{v.item.title}</span>
      {v.item.vizSrc && <span className="s num">{t('第 {n} 页', { n: v.item.vizSrc.page })}</span>}
      {here.length > 1 && <span className="s num">{t('共 {n} 张', { n: here.length })}</span>}
      <span className="sp" />
      <button className="btn btn-sm" onClick={() => openViz(report, v)}>
        {t('打开')}
      </button>
      <button className="iconbtn" aria-label={t('关闭')} data-tip={t('关闭')} data-side="below" onClick={() => markVizSeen(report, v.item.id)}>
        <Codicon name="close" size={14} />
      </button>
    </div>
  )
}
