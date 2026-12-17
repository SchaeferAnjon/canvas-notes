/**
 * 设置 › 梦游（2026-11-20 用户「梦游每样能开关」）：什么时候梦游、能做哪些事（每样一个开关，标清它会动什么）、
 * 能动哪些文件夹、改完怎么收、用哪家 AI（只写一行，点了去 AI 页那一行）。存在 settings.json 的 dream（shared/dream-settings.ts）。
 */
import { Codicon, type CodiconName } from '@cn/design'
import { withKeys } from './keys'
import { useEffect, useState } from 'react'
import type { AppSettings } from '../shared/appearance'
import { ENGINE_LABEL } from '@cn/ai-engines/shared'
import type { EngineId } from '../shared/agent'
import { CATEGORIES, CATEGORY_IDS, type CatId, catName } from '../shared/categories'
import { CAP_CHOICES, CLASH_CHOICES, CLASH_STEP, DUP_CHOICES, dreamDoes, type DreamPatch, type DreamSettings, type DreamStep, GAP_CHOICES, IDLE_CHOICES, judgeOnFamily, LINK_CHOICES, linkFolders, VIZ_CHOICES } from '../shared/dream-settings'
import type { AiPrefsView, DreamReport } from '../shared/api'
import { AiPicker, engineFamily } from '@cn/ai-chat/ai-picker'
import { nextPick, valueOf } from './settings-ai'
import { EmbedModelRow } from './embed-model'
import { CODEX_PICK } from '../shared/dream-judge'
import { FOLDER_COLORS } from '../shared/left'
import { AiIcon, EngineLogo } from './engine-logo'
import { dreamWhen, errText, useDream } from './dream/useDream'
import { Toggle } from './Settings'
import type { Params } from '../shared/i18n'
import { useT } from './i18n'
import { RolesSection, useRoles } from './settings-dream-roles'
import { nativeVault, ROLE_CAT } from '../shared/vault-roles'
import { ipcOn } from './crash/ipc'

type T = (key: string, p?: Params) => string

/** 它会动什么：一眼看出是挪文件、改字、新建，还是只提醒 */
type Effect = 'move' | 'edit' | 'new' | 'remind'
const EFFECT_ICON: Record<Effect, CodiconName> = { move: 'arrow-right', edit: 'edit', new: 'new-file', remind: 'bell' }
const effectName = (t: T, e: Effect) => ({ move: t('移动'), edit: t('改正文'), new: t('新建文件'), remind: t('仅提示') })[e]

interface StepRow {
  step: DreamStep
  name: string
  desc: string
  icon: CodiconName
  effects: Effect[]
  /** 一晚最多几处：哪个设置、选项、单位 */
  /** 一晚最多几处：哪个设置、选项、一档怎么写（3处、3个、3对）、下拉的名字 */
  max?: { key: 'linkMax' | 'vizMax' | 'dupMax' | 'clashMax'; choices: readonly number[]; fmt(n: number): string; label: string }
}

/** 九样（说的那一刻的界面语言） */
const steps = (t: T): StepRow[] => [
  { step: 'file', name: t('归类收件箱笔记'), desc: t('移到课程、项目、生活、写作、阅读、剪藏，笔记中图片和附件的相对链接随之更新；无法确定的留在收件箱'), icon: 'inbox', effects: ['move', 'edit'] },
  { step: 'rename', name: t('重命名'), desc: t('收件箱里的临时名改成一看就懂的；开头的标题、别的笔记里指向它的 [[旧名]] 跟着换'), icon: 'whole-word', effects: ['move', 'edit'] },
  { step: 'link', name: t('补双链'), desc: t('两篇讲同一件事时，在这篇正文末尾加一行「相关：[[那篇]]」'), icon: 'link', effects: ['edit'], max: { key: 'linkMax', choices: LINK_CHOICES, fmt: (n) => t('{n} 处', { n }), label: t('一晚最多补几处双链') } },
  { step: 'week', name: t('写本周小结'), desc: t('按这周的提交写一段，新建在「周记」里'), icon: 'calendar', effects: ['new'] },
  { step: 'viz', name: t('生成 HTML 可视化'), desc: t('为当天阅读 PDF 时停留最久的几处各生成一个可交互网页，保存到课程文件夹，并链接在笔记对应段落末尾'), icon: 'preview', effects: ['new', 'edit'], max: { key: 'vizMax', choices: VIZ_CHOICES, fmt: (n) => t('{n} 个', { n, ctx: '可视化' }), label: t('一晚最多做几个可视化') } },
  { step: 'attach', name: t('将旧图片移到各笔记的附件文件夹'), desc: t('将「附件」根目录下平铺的旧图片移到引用它的笔记所在文件夹，并更新该笔记中的图片链接'), icon: 'file-media', effects: ['move', 'edit'] },
  { step: 'dup', name: t('提示疑似重复'), desc: t('列出内容相似的笔记，不改动'), icon: 'copy', effects: ['remind'], max: { key: 'dupMax', choices: DUP_CHOICES, fmt: (n) => t('{n} 对', { n }), label: t('一晚最多列几对可能重复') } },
  { step: 'video', name: t('提醒同一个视频记散在多篇'), desc: t('同一个视频的时刻、问答记在两篇以上时提醒合成一篇，不改文件'), icon: 'device-camera-video', effects: ['remind'] },
  { step: 'broken', name: t('查找失效链接'), desc: t('列出指向库里没有的笔记、附件的链接，不改文件'), icon: 'warning', effects: ['remind'] },
  { step: 'clash', name: t(CLASH_STEP.name), desc: t(CLASH_STEP.desc), icon: CLASH_STEP.icon, effects: ['remind'], max: { key: 'clashMax', choices: CLASH_CHOICES, fmt: (n) => t('{n} 件', { n }), label: t('一晚最多查几件冲突') } },
  // 技能可以这样改（task-1n6dq 第二期）：只在梦游分支上起草新的一版 SKILL.md，收下才进库，做好的产出不动
  { step: 'skill', name: t('技能可以这样改'), desc: t('技能生成的文件被手动修改两份以上时，起草新一版技能；收下后才更新技能，已生成的文件不变'), icon: 'symbol-event', effects: [] },
]

/** 勾上一个文件夹，梦游在那里做什么（按分类的身份认） */
const doesIn = (t: T, id: CatId) =>
  // 不翻：分类的身份
  id === '收件箱' ? t('归类、重命名、补双链') : id === '周记' ? t('写本周小结') : t('补双链')

export function DreamSettingsPage(props: { settings: AppSettings; onChange(p: { dream: DreamPatch }): Promise<AppSettings>; onNotice(t: string): void; onOpenDream(): void; onAiRow(): void }) {
  const t = useT()
  const s = props.settings.dream
  const set = (dream: DreamPatch) => void props.onChange({ dream })
  const { report, running } = useDream()
  const [roles, setRoles] = useRoles()
  /** 这个库里每个分类对应的文件夹（别人的库里「收件箱」是 00-Inbox）：勾选框旁边写出来 */
  const foreign = !!roles && !nativeVault(roles.rows)
  const mapped = (id: CatId) => (roles?.rows ?? []).filter((r) => ROLE_CAT[r.role] === id && r.folder !== catName(id)).map((r) => r.folder)
  const [asked, setAsked] = useState(false)
  const [ai, setAi] = useState<{ engine: EngineId; label: string } | null>(null)
  useEffect(() => {
    void window.cn.aiPrefs().then((v) => setAi({ engine: (v.prefs.features.dream ?? v.prefs.default).engine, label: v.labels.dream }))
  }, [])

  const busy = running || asked
  async function dreamNow() {
    setAsked(true)
    try {
      await window.cn.dreamNow()
    } catch (e) {
      props.onNotice(errText(e))
    } finally {
      setAsked(false)
    }
  }

  const does = dreamDoes(s)
  /** 这一样现在为什么不做（文件夹没勾） */
  const blocked = (step: DreamStep): string | null => {
    // 不翻：存的是分类的身份；提示里的文件夹名照这个库磁盘上的
    if ((step === 'file' || step === 'rename') && !s.folders.includes('收件箱')) return t('「{folder}」没勾，现在不做', { folder: catName('收件箱') })
    // 不翻：同上
    if (step === 'week' && !s.folders.includes('周记')) return t('「{folder}」没勾，现在不做', { folder: catName('周记') })
    if (step === 'link' && !linkFolders(s).length) return t('下面一个能补双链的文件夹都没勾，现在不做')
    return null
  }

  return (
    <div className="dset">
      <h4>
        {t('梦游时间')}
        <span>{t('改动保存到独立分支，审阅后合并')}</span>
      </h4>
      <div className="dset-now" data-testid="dream-set-now">
        <span className="ic">
          <Codicon name="wand" size={16} />
        </span>
        <span className="tx">
          {running ? (
            <>
              <b>{t('正在梦游')}</b>
              <span>{does ? t('{does}；运行完成后左栏「梦游报告」生成新报告', { does }) : t('运行完成后左栏「梦游报告」生成新报告')}</span>
            </>
          ) : report ? (
            <>
              <b>{t('上次梦游 · {when}', { when: dreamWhen(report) })}</b>
              <span>{report.items.length ? (report.autoTaken ? t('已整理 {n} 处，已直接收下', { n: report.items.length }) : t('已整理 {n} 处', { n: report.items.length })) : t('没什么要整理的')}</span>
            </>
          ) : (
            <>
              <b>{t('尚未梦游')}</b>
              <span>{s.auto ? t('Mac 空闲 {n} 分钟后自动梦游', { n: s.idleMinutes }) : t('自己梦游关着，点「立即梦游」才梦游')}</span>
            </>
          )}
        </span>
        {report && !running && (
          <button className="btn btn-sm btn-ghost" onClick={props.onOpenDream}>
            {t('查看报告')}
          </button>
        )}
        <button className="btn btn-sm" disabled={busy} onClick={() => void dreamNow()}>
          {busy ? <Codicon name="loading" size={14} className="spin" /> : <AiIcon job="dream" size={14} />}
          {busy ? t('正在梦游') : t('立即梦游')}
        </button>
      </div>
      <div className="dset-list">
        <div className="row" data-row="dAuto">
          <span className="tx">
            <b>{t('自动梦游')}</b>
            <span>{withKeys(t('关闭后仅在点击「立即梦游」时梦游（左栏梦游报告、{k:search} 和菜单栏中均有此项）'))}</span>
          </span>
          <Toggle on={s.auto} label={t('自动梦游')} onChange={(auto) => set({ auto })} />
        </div>
        <div className={'row' + (s.auto ? '' : ' dim')} data-row="dIdle">
          <span className="tx">
            <b>{t('空闲时间')}</b>
            <span>{t('键盘和鼠标无操作的时长')}</span>
          </span>
          <select aria-label={t('空闲时间')} disabled={!s.auto} value={s.idleMinutes} onChange={(e) => set({ idleMinutes: Number(e.target.value) })}>
            {IDLE_CHOICES.map((m) => (
              <option key={m} value={m}>{t('{n} 分钟', { n: m })}</option>
            ))}
          </select>
        </div>
        <div className={'row' + (s.auto ? '' : ' dim')} data-row="dGap">
          <span className="tx">
            <b>{t('最短间隔')}</b>
            <span>{t('从上次梦游完算起')}</span>
          </span>
          <select aria-label={t('最短间隔')} disabled={!s.auto} value={s.gapHours} onChange={(e) => set({ gapHours: Number(e.target.value) })}>
            {GAP_CHOICES.map((h) => (
              <option key={h} value={h}>{t('{n} 小时', { n: h })}</option>
            ))}
          </select>
        </div>
        <div className={'row' + (s.auto ? '' : ' dim')} data-row="dWait">
          <span className="tx">
            <b>{t('等待上一份报告处理完')}</b>
            <span>{t('上一份还有没收下、没丢掉的就不自己梦游')}</span>
          </span>
          <Toggle on={s.waitReport} label={t('等待上一份报告处理完')} onChange={(waitReport) => s.auto && set({ waitReport })} />
        </div>
      </div>

      <h4>
        {t('任务')}
      </h4>
      <div className="dset-steps" role="list" aria-label={t('梦游任务')} data-row="dSteps">
        {steps(t).map((r) => {
          const on = s.steps[r.step]
          const why = on ? blocked(r.step) : null
          return (
            <div key={r.step} className={'dset-step' + (on && !why ? '' : ' off')} role="listitem" data-step={r.step}>
              <Codicon name={r.icon} size={16} className="ic" />
              <span className="tx">
                <span className="hd">
                  <b>{r.name}</b>
                  {r.effects.map((e) => (
                    <em key={e} className={'eff ' + e}>
                      <Codicon name={EFFECT_ICON[e]} size={12} />
                      {effectName(t, e)}
                    </em>
                  ))}
                </span>
                <span className="ds">{r.desc}</span>
                {why && <span className="why">{why}</span>}
              </span>
              {r.max && (
                <label className="max">
                  {r.step === 'dup' ? t('最多') : t('每晚最多')}
                  <select aria-label={r.max.label} disabled={!on} value={s[r.max.key]} onChange={(e) => set({ [r.max!.key]: Number(e.target.value) })}>
                    {r.max.choices.map((n) => (
                      <option key={n} value={n}>{r.max!.fmt(n)}</option>
                    ))}
                  </select>
                </label>
              )}
              <Toggle on={on} label={r.name} onChange={(v) => set({ steps: { [r.step]: v } })} />
            </div>
          )
        })}
      </div>

      <p className="note" data-testid="dream-set-edits">
        {t('只有标为「改正文」的几项会修改正文，且各只改一处：归类移动时更新所移笔记中图片和附件的相对链接；重命名时更新开头的标题和其他笔记中指向它的 [[旧名]]；补双链将原句中提到该笔记的文字转为链接（链接到段落时在该段行尾添加一个隐藏的块编号），没有合适的文字时才在末尾添加一行「相关：[[…]]」；做可视化时在 PDF 阅读笔记对应段落末尾添加一行链接；移动旧图片时更新引用它的笔记中的图片链接。其他文字均不更改。')}
      </p>

      <h4>
        {t('库结构')}
        <span>{t('梦游照这张表整理：收件箱角色的文件夹是归类的来源，归类只挑已有的文件夹，归档、模板、附件不碰')}</span>
      </h4>
      <RolesSection view={roles} onView={setRoles} onNotice={props.onNotice} />

      <h4>
        {t('可修改的文件夹')}
        <span>{t('梦游只在勾上的文件夹里改字、建文件')}</span>
      </h4>
      <div className="dset-folders" role="group" aria-label={t('梦游可修改的文件夹')} data-row="dFolders">
        {CATEGORIES.map((c, i) => {
          // 设置里存分类的身份（中文名），显示这个库磁盘上的名字
          const id = CATEGORY_IDS[i]!
          const on = s.folders.includes(id)
          // 别人的库（00-Inbox、PARA）：只列这个库里有对应文件夹的那几类（没有「阅读」文件夹就不出「阅读」）
          if (foreign && !mapped(id).length && !roles!.rows.some((r) => r.folder === c.name)) return null
          return (
            <label key={id} className={'dset-folder' + (on ? ' on' : '')}>
              <input type="checkbox" checked={on} aria-label={c.name} onChange={(e) => set({ folders: e.currentTarget.checked ? [...s.folders, id] : s.folders.filter((f) => f !== id) })} />
              <span className="fi" style={{ color: FOLDER_COLORS[c.color] }}>
                <Codicon name={c.icon as CodiconName} size={14} />
              </span>
              <b>{c.name}</b>
              <span className="truncate">{mapped(id).length ? t('{folders} · {does}', { folders: mapped(id).join('、'), does: doesIn(t, id) }) : doesIn(t, id)}</span>
            </label>
          )
        })}
      </div>
      {foreign && (
        <p className="note" data-testid="dream-folders-foreign">
          {t('领域、资料、日记、按时间这几种角色的文件夹，梦游只将收件箱中的笔记归类移入，不修改其中的文字；归档、模板、附件文件夹不做任何改动。')}
        </p>
      )}
      <p className="note">
        {t('课程、写作、项目、生活默认不勾选：勾选后梦游会在其中的笔记末尾补双链。以下例外仍由上方各自的开关控制：可视化链接添加在课程中 PDF 阅读笔记对应段落末尾；移动旧图片时更新引用它的笔记中的图片链接；重命名时其他笔记中指向它的 [[旧名]] 随之更新；归类时可从收件箱移到任意分类。')}
      </p>

      <h4>
        {t('收下方式')}
        <span>{t('两种都可撤销')}</span>
      </h4>
      <div className="dset-list" role="radiogroup" aria-label={t('收下方式')} data-row="dTake">
        {(
          [
            [false, t('先预览，收下才进库'), t('改动放在单独的分支上，在梦游报告里逐条收下或丢掉')],
            [true, t('改完直接收下'), t('梦游完成后一次提交进 main，可在梦游报告顶部一键撤销；可能重复这类提醒照常保留')],
          ] as const
        ).map(([v, name, desc]) => (
          <button key={String(v)} className="row radio" role="radio" aria-checked={s.autoTake === v} onClick={() => set({ autoTake: v })}>
            <span className={'rd' + (s.autoTake === v ? ' on' : '')} />
            <span className="tx">
              <b>{name}</b>
              <span>{desc}</span>
            </span>
          </button>
        ))}
      </div>

      <JudgeSection s={s} report={report} set={set} onNotice={props.onNotice} />

      <h4>
        {t('归类、小结、可视化的 AI 引擎')}
        <span>{t('在设置 › AI 的「梦游」那一行换')}</span>
      </h4>
      <button className="dset-ai" data-testid="dream-set-ai" data-row="dAi" onClick={props.onAiRow}>
        {ai ? <EngineLogo id={ai.engine} size={16} /> : <Codicon name="wand" size={16} />}
        <b>{ai ? ENGINE_LABEL[ai.engine] : t('读取中')}</b>
        {ai && <span className="m truncate">{ai.label.split(' · ').slice(1).join(' · ') || t('它自己的默认模型')}</span>}
        <span className="sp" />
        <span className="go">
          {t('在 AI 页中更改')}
          <Codicon name="chevron-right" size={12} />
        </span>
      </button>
    </div>
  )
}

/**
 * AI 判断补双链（task-h7oy8，用户定「每晚额度封顶，上限在设置里可调」）：走订阅（这台 Mac 上登录的命令行，选哪家、哪个模型、想多久；
 * 换到 Claude Code、Codex 时默认选真库评测推荐的那个，shared/dream-judge.ts 的 JUDGE_DEFAULTS）；本地模型那条路 2026-11-23 去掉了。
 * 每晚最多判几篇；找候选用的本机向量模型；上次这一步的账（问了几次 AI、还剩几篇明晚接着）
 */
function JudgeSection(props: { s: DreamSettings; report: DreamReport | null; set(p: DreamPatch): void; onNotice(t: string): void }) {
  const t = useT()
  const { s, set } = props
  const j = s.judge
  const [v, setV] = useState<AiPrefsView | null>(null)
  useEffect(() => {
    const load = () => void window.cn.aiPrefs().then(setV, () => undefined)
    load()
    return ipcOn(window.cn.onAiPrefsChanged, 'cn.onAiPrefsChanged')(load)
  }, [])
  const last = props.report?.judge
  return (
    <>
      <h4>
        {t('AI 判断补双链')}
        <span>{t('补双链、拿不准的、复查旧「相关：」都由它判；准确第一，宁可少连')}</span>
      </h4>
      <div className="dset-judge" data-testid="dream-judge-detail" data-row="dJudge">
        {v ? (
          <div className="dset-pick">
            <span className="tx">
              <b>{t('引擎、模型、推理强度')}</b>
              <span>{t('使用本机已登录的命令行，计入订阅用量。默认 Sonnet 5.5 · Medium（真实库评测准确率 97.5%）；使用 Codex 时默认{codex}；切换为 Haiku 可节省额度，自动连接的置信阈值提高到 0.85', { codex: CODEX_PICK })}</span>
            </span>
            <AiPicker
              look="box"
              ids={{ family: 'dream-judge-family', model: 'dream-judge-model', effort: 'dream-judge-effort' }}
              familyMenu={t('判断引擎')}
              familyHead={t('判断引擎')}
              label={t('梦游判断')}
              families={v.engines.map(engineFamily)}
              value={valueOf({ engine: j.engine, model: j.model, ...(j.effort ? { effort: j.effort } : {}) })}
              unsetEffort={{ label: t('默认'), note: t('不指定，用它自己的') }}
              onFamily={(id) => {
                if (!id) return
                const p = nextPick({ engine: j.engine, model: j.model, effort: j.effort }, v.engines, { family: id })
                // 换到有推荐的那一家（Claude Code、Codex）：默认选评测推荐的模型和档，它的模型表里没有就用它自己的默认
                set({ judge: judgeOnFamily(j, p, v.engines.find((e) => e.id === p.engine)?.models ?? []) })
              }}
              onModel={(m) => set({ judge: { model: m } })}
              onEffort={(e) => set({ judge: { effort: e ?? '' } })}
            />
          </div>
        ) : null}
      </div>
      <div className="dset-list" data-row="dCap">
        <div className="row">
          <span className="tx">
            <b>{t('每晚最多判几篇')}</b>
            <span>{t('一篇问一次 AI；判过又没改过的不再问。第一次整库补全分几晚做完，报告末尾写还剩几篇明晚接着')}</span>
          </span>
          <select aria-label={t('每晚最多判几篇')} value={s.nightCap} onChange={(e) => set({ nightCap: Number(e.target.value) })}>
            {CAP_CHOICES.map((n) => (
              <option key={n} value={n}>{t('{n} 篇', { n })}</option>
            ))}
          </select>
        </div>
      </div>
      <EmbedModelRow />
      {last && (
        <p className="note" data-testid="dream-judge-last">
          {last.left
            ? t('上次梦游：{by}判断 {n} 篇，询问 AI {asked} 次，已达每晚 {cap} 篇上限，剩余 {left} 篇明晚继续', { by: last.by, n: last.notes, asked: last.asked, cap: last.cap, left: last.left })
            : t('上次梦游：{by}判断 {n} 篇，询问 AI {asked} 次，{cached} 篇沿用以往判断结果，全库已全部判断', { by: last.by, n: last.notes, asked: last.asked, cached: last.cached })}
        </p>
      )}
    </>
  )
}
