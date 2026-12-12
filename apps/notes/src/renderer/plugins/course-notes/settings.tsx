/**
 * 课程笔记的设置整页（task-29yit，设计页「学习流程」课程笔记插件一节、「写笔记的模型」「写作规范和自动核对」）：
 * 外壳是框架的 PluginSettingsView（和软件设置同一个框架），这里给每一页的内容，用软件设置的部件（Group、Row、Sel、Toggle）。
 * 常规：保存到哪、三类默认要不要、同时生成几项；笔记：写笔记的模型（和小窗里那一行同一项）、写完核对、Jupyter Notebook；
 * 写作规范：能看能改（改了存本机）、恢复默认，下面列写完自检查哪几条；估计：生成之前的时间和用量怎么算；关于：版本、权限、Chrome 扩展程序（点了打开 设置 › Chrome 扩展程序）、重置。
 */
import { Codicon } from '@cn/design'
import { Group, Lnk, Row, Sel, Toggle, useSaid } from '@cn/design/settings'
import { useEffect, useRef, useState } from 'react'
import { EST, FOLLOW, kindName, KINDS, type NoteModel } from '../../../shared/course-notes'
import { DEFAULT_SPEC } from '../../../shared/course-notes-spec'
import { PERMISSION_LABEL, type PluginPermission } from '../../../shared/plugins'
import { useT } from '../../i18n'
import { openSettingsPage } from '../../settings/jump'
import type { PluginSettingsProps } from '../types'
import { ID } from './api'

interface S {
  folder: string
  kinds: Record<'video' | 'reading' | 'lab', boolean>
  model: string
  check: boolean
  parallel: number
  spec: string
}
const of = (info: PluginSettingsProps['info']) => info.settings as unknown as S

export function GeneralPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = of(info)
  const [folder, setFolder] = useState(s.folder)
  useEffect(() => setFolder(s.folder), [s.folder])
  return (
    <>
      <Group title={t('保存')}>
        <Row id="cnFolder" label={t('保存到')} desc={t('每门课一个文件夹，里面按周分：{p}/课程名/Week 1', { p: s.folder })}>
          <input className="sa-fld" aria-label={t('保存到')} value={folder} onChange={(e) => setFolder(e.currentTarget.value)} onBlur={() => folder.trim() && folder !== s.folder && onChange({ folder })} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()} />
        </Row>
      </Group>
      <Group title={t('默认生成')}>
        {KINDS.map((k) => (
          <Row key={k} id={`cnKind-${k}`} label={kindName(k, t)} desc={k === 'lab' ? t('每个 Notebook 一篇：每一节的说明、关键代码、运行结果') : k === 'reading' ? t('每篇阅读一篇：按它自己的小标题分段') : t('每集一篇：按时间分段，每段一张关键画面')}>
            <Toggle on={s.kinds[k]} label={kindName(k, t)} onChange={(v) => onChange({ kinds: { ...s.kinds, [k]: v } })} />
          </Row>
        ))}
        <Row id="cnQuiz" label={t('测验')} desc={t('不生成笔记，每周最下面写有几个')} info />
      </Group>
      <Group title={t('生成')}>
        <Row id="cnParallel" label={t('同时生成')} desc={t('同时生成的项越多越快，用量不变')}>
          <Sel label={t('同时生成')} value={s.parallel} options={[1, 2, 3].map((n) => [n, t('{n} 项', { n })] as const)} onChange={(v) => onChange({ parallel: v })} />
        </Row>
      </Group>
    </>
  )
}

export function NotePane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const s = of(info)
  const [models, setModels] = useState<NoteModel[]>([])
  useEffect(() => void window.cnPlugins.call<NoteModel[]>(ID, 'models').then(setModels, () => setModels([])), [])
  const login = models.filter((m) => m.state === 'login')
  return (
    <>
      <Group title={t('模型')}>
        <Row id="cnModel" label={t('写笔记的模型')} desc={t('默认跟随 AI 对话正在用的模型；也可以单独指定。小窗里那一行是同一项')}>
          <Sel
            label={t('写笔记的模型')}
            value={s.model}
            options={models.map((m) => [m.id, m.id === FOLLOW ? t('跟随 AI 对话（{m}）', { m: m.label }) : m.label, m.state !== 'ok'] as const)}
            onChange={(v) => onChange({ model: v })}
          />
        </Row>
        {login.map((m) => (
          <Row key={m.id} id={`cnLogin-${m.id}`} label={t('{name} 未登录', { name: m.label })} desc={t('在终端里登录一次后可以选')} info />
        ))}
      </Group>
      <Group title={t('核对')}>
        <Row id="cnCheck" label={t('写完后核对字幕')} desc={t('另一个模型拿字幕逐段对：这句话字幕里有没有、定义有没有说错、有没有课上没讲的。不合格重写一次，仍不合格的标「待核对」')}>
          <Toggle on={s.check} label={t('写完后核对字幕')} onChange={(v) => onChange({ check: v })} />
        </Row>
      </Group>
      <Group title="Jupyter Notebook">
        <Row id="cnLabCode" label={t('代码')} desc={t('照原样放在代码块里，只留每一节关键的那几行；笔记里的代码不能运行')} info />
        <Row id="cnLabOut" label={t('运行结果')} desc={t('已经运行出来的图保存到附件，放在对应那一节；没运行过的只放代码，标「未运行」')} info />
        <Row id="cnLabGraded" label={t('计分作业')} desc={t('只放题目说明和你自己写的代码，不放参考答案')} info />
      </Group>
    </>
  )
}

/** 写完自检查哪几条（规范第 4 节；note.ts 的 checkNote 和第二层） */
const CHECKS: [string, string][] = [
  ['没漏', '第一段在开头 30 秒内；相邻两段间隔不超过 4 分钟；最后一段之后剩下的不超过 3 分钟'],
  ['顺序和时间点', '时间从小到大，都在这一集的时长里，那一秒字幕里有话'],
  ['术语照抄', '这门课的术语表里、字幕出现过的词，笔记里要原样出现；术语不能只写中文'],
  ['公式和代码在', '字幕里念了式子或代码的那一段，笔记对应的段里要有'],
  ['没有 AI 腔', '套话词表逐条搜'],
  ['格式', '每段有时间、短标题、一句话；一句话不超过 2 句、80 个字；中文和数字之间有空格'],
  ['没错、没加', '另一个模型拿着字幕逐段对：这句话字幕里有吗、定义有没有说错、有没有课上没讲的'],
]

export function SpecPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const said = useSaid()
  const s = of(info)
  const cur = s.spec || DEFAULT_SPEC
  const [text, setText] = useState(cur)
  const typed = useRef(false)
  useEffect(() => {
    if (!typed.current) setText(cur)
  }, [cur])
  const save = () => {
    typed.current = false
    if (text === cur) return
    const before = s.spec
    onChange({ spec: text.trim() === DEFAULT_SPEC.trim() ? '' : text })
    said.saved(t('写作规范已修改'), () => onChange({ spec: before }))
  }
  return (
    <>
      <Group title={t('写作规范')}>
        <Row
          id="cnSpec"
          label={t('生成课程笔记时整段添加到提示词')}
          desc={s.spec ? t('已修改，保存在本机') : t('默认的四条：跟着老师的顺序；术语、公式、代码照抄；不写 AI 腔；准，好搜')}
          full
        >
          <textarea className="sa-fld mono cnc-spec" aria-label={t('写作规范')} spellCheck={false} value={text} onChange={(e) => ((typed.current = true), setText(e.currentTarget.value))} onBlur={save} />
        </Row>
        <Row id="cnSpecReset" label={t('恢复默认')} desc={t('换回画布笔记自带的那一份')}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!s.spec && text === DEFAULT_SPEC}
            onClick={() => {
              const before = s.spec
              typed.current = false
              setText(DEFAULT_SPEC)
              onChange({ spec: '' })
              said.saved(t('写作规范已恢复默认'), () => onChange({ spec: before }))
            }}
          >
            {t('恢复默认')}
          </button>
        </Row>
      </Group>
      <Group title={t('写完自检')}>
        {CHECKS.map(([name, how]) => (
          <Row key={name} id={`cnChk-${name}`} label={t(name)} desc={t(how)} info />
        ))}
        <Row id="cnChkFail" label={t('不合格')} desc={t('把不合格的几条附在提示词后面重写一次；仍不合格的照样留下，标题下面写「待核对 · N 处」')} info />
      </Group>
    </>
  )
}

export function EstimatePane(_: PluginSettingsProps) {
  const t = useT()
  return (
    <Group title={t('估计怎么算')}>
      <Row id="cnEstTok" label={t('用量')} desc={t('每项约 {per} 万 token，视频每分钟再加 {min} token', { per: EST.perItem / 10_000, min: EST.perMin })} info />
      <Row id="cnEstTime" label={t('时间')} desc={t('每项约 {item} 分钟，视频每分钟再加 {m} 分钟，按同时生成的项数分', { item: EST.itemMin, m: EST.minPerMin })} info />
      <Row id="cnEstLab" label={t('阅读和 Notebook')} desc={t('一篇阅读按 {r} 分钟的视频算，一个 Notebook 按 {l} 分钟算', { r: EST.readingAs, l: EST.labAs })} info />
      <Row id="cnEstCheck" label={t('写完核对')} desc={t('时间和用量各加三成')} info />
      <Row id="cnEstModel" label={t('模型')} desc={t('以 Claude Sonnet 为准：Opus 慢一倍、用量约 4.7 倍，Haiku 快、用量约三分之一')} info />
      <Row id="cnEstSrc" label={t('依据')} desc={t('按两集课程实测的数')} info />
    </Group>
  )
}

const PERM_DESC: Record<PluginPermission, string> = {
  'notes:read': '查找这门课已经生成过的笔记',
  'notes:write': '在课程文件夹里新建笔记，画面保存到附件',
  net: '把字幕、正文交给写笔记的模型',
  page: '读课程网页的目录、字幕、正文和 Notebook，用网页栏里已登录的那份',
}

export function AboutPane({ info, onChange }: PluginSettingsProps) {
  const t = useT()
  const [ver, setVer] = useState('')
  useEffect(() => void window.cn.updateStatus().then((u) => setVer(u.current), () => undefined), [])
  return (
    <>
      <Group title={t('关于')}>
        <Row id="cnVer" label={t('版本')} desc={t('内置')}>
          <span className="c-ver">{ver}</span>
        </Row>
        <Row id="cnChrome" label={t('Chrome 扩展程序')} desc={t('在 Chrome 里看课时，用「画布笔记」Chrome 扩展程序打开同样的课程笔记窗口')} info more={<Lnk onClick={() => openSettingsPage('chrome')}>{t('打开 设置 › Chrome 扩展程序')}</Lnk>} />
        <Row id="cnReset" label={t('重置设置')} desc={t('恢复默认设置；已生成的笔记不受影响')}>
          <button type="button" className="btn btn-sm" onClick={() => onChange({ /* 默认的文件夹名，和主进程 DEFAULTS 一样（不翻） */ folder: '课程', kinds: { video: true, reading: true, lab: true }, model: FOLLOW, check: true, parallel: 2, spec: '' })}>
            {t('重置')}
          </button>
        </Row>
      </Group>
      <Group title={t('权限')}>
        {info.permissions.map((p) => (
          <Row key={p} id={`cnPerm-${p}`} label={t(PERMISSION_LABEL[p])} desc={t(PERM_DESC[p])}>
            <Codicon name="check" size={14} className="c-permok" />
          </Row>
        ))}
      </Group>
    </>
  )
}
