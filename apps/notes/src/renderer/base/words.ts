/**
 * 数据库界面上要翻的那几样（英文界面，task-zojmg 的规矩）：@cn/format 里的表（列的类型、看法、条件、计算、加一列的几组）
 * 写的是中文原句，画的时候 t(原句, { ctx: '数据库' })；筛选小标签、日期的「7天后」由 format 按界面语言写，组名「没填」在这里换成界面语言。
 * 只管给人看的字：写进文件的（视图名、列名、筛选写法）不经过这里。
 */
import { type BaseFilter, colLabel, dayLabel, type FieldType, filterText, type RowGroup } from '@cn/format'
import { t, uiLang } from '../../shared/i18n'

/** format 表里的一个名字（COL_TYPES、VIEW_TYPES、ADD_COLUMN、FILTER_OPS、DAY_CHOICES、SUMMARIES、ROLLUP_CALCS 的 label） */
export const fmt = (label: string) => t(label, { ctx: '数据库' })

/** 列名给人看：名字列写界面语言的「名字」，公式列去掉 formula.（format 的 colLabel） */
export const colText = (c: string) => colLabel(c, uiLang())

/**
 * 相对今天的日期、一条筛选、整个筛选给人看：都是 format 的 dayLabel / condText / filterText 传界面语言（task-99etn 合成一套：
 * 以前这里照 format 另拼了一份，自动化整句用 format 那份，英文界面两处不一样）
 */
export const dayWords = (v: string) => dayLabel(v, uiLang())
export const filterWords = (f: BaseFilter, typeOf: (col: string) => FieldType) => filterText(f, typeOf, uiLang())

/** 组名给人看：没填的那一组、勾选列的「是 / 否」照界面语言，别的是笔记里写的值 */
export function groupWords(g: RowGroup, type: FieldType): string {
  if (g.key === '') return t('未填写')
  if (g.period) {
    const { by, year: y, num } = g.period
    if (by === 'month') return g.period.thisYear ? t('{m}月', { m: num }) : t('{y}年{m}月', { y, m: num })
    return g.period.thisYear ? t('第 {w} 周', { w: num }) : t('{y}年第 {w} 周', { y, w: num })
  }
  if (type === 'check') return g.key === 'true' ? t('是', { ctx: '勾选' }) : t('否', { ctx: '勾选' })
  return g.label
}
