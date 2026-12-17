/**
 * 设置 › AI › 个性化里的「技能」（task-1n6dq，设计页方案 1）：一个技能一行（名字、正式名字、何时用、开关、进详情），
 * 详情页照文件夹指令那一页：何时用（改了失焦就存）、编辑步骤（开「存储为技能」那张表）、在其他项目中也能用（全局技能文件夹里的链接，默认开）、
 * 版本历史（查看此版本、恢复此版本；每一版是库里的一次提交）、删除技能。和「我的命令」合成一套：命令.json 里的旧命令也列在这一组。
 */
import { Codicon } from '@cn/design'
import { Toggle } from '@cn/design/settings'
import { useConvPick } from '@cn/ai-chat/composer'
import type { AiPick, EngineInfo } from '@cn/ai-engines/shared'
import { useEffect, useState } from 'react'
import { type AiCmd } from '../../shared/ai-cmds'
import { type Skill, type SkillInfo, skillAiCmd, skillPath } from '../../shared/skills'
import { BRIDGE_TEMPLATE, withBridgeSection } from '../../shared/course-bridge'
import BRIDGE_JS from '../../shared/bridge.js?raw'
import { t as tNow } from '../../shared/i18n'
import { when } from '../../shared/when'
import { useT } from '../i18n'
import { openCmdEditor } from '../commands/editor'
import { deleteAiCmd, useAiCmds, useSkills } from '../commands/store'
import { Row, useSaid } from './ui'
import { Back, DetailHead } from './personal'
import { dayOf, type ExternalSkill, useLine } from '../../shared/skill-use'
import { foldersOf, useFolderSkills, useSkillUses } from '../skill-use/store'
import { withoutEffort } from '@cn/ai-engines/shared'

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function useWho() {
  const ai = useConvPick<AiPick, EngineInfo>(null, () => {}, () => {})
  return { who: ai.label, engine: ai.pick.engine, pick: { engine: ai.pick.engine, ...ai.req } }
}

/** 开关：关掉的技能 Claude Code 也不用（disable-model-invocation、user-invocable: false），/ 菜单里不列 */
async function setEnabled(s: Skill, on: boolean) {
  await window.cn.skills.save({ ...s, enabled: on }, s.slug)
}

/** 个性化主页里的一组 */
export function SkillsGroup(props: { onOpen(slug: string): void }) {
  const t = useT()
  const said = useSaid()
  const skills = useSkills()
  const { mine } = useAiCmds()
  const who = useWho()
  // 还没改成技能的旧命令（命令.json 里的、只在这台 Mac 的）：同一组里列出来，点了在那张表里改，存在库里的就存成技能
  const legacy = mine.filter((c) => !c.skill)
  // 每个技能「使用 12 次 · 上次：昨天 · 改进过 1 次」（task-1n6dq 第二期，使用记录在软件设置目录，不进库）
  const uses = useSkillUses()
  return (
    <>
      <div className="sa-grph">
        <span>{t('技能')}</span>
        <small className="pz-small">{t('打 /、右键「使用技能」时用，AI 照着做；存在库里 .claude/skills，跟 Git 同步到 iPad')}</small>
      </div>
      <div className="sa-card" role="group" aria-label={t('技能')} data-row="skills">
        {skills.map(({ skill: s, link }) => (
          <div
            key={s.slug}
            className="sa-row pz-click"
            role="button"
            tabIndex={0}
            data-testid="pz-skill"
            data-slug={s.slug}
            aria-label={s.name}
            onClick={(e) => !(e.target as HTMLElement).closest('.sa-cc') && props.onOpen(s.slug)}
            onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && props.onOpen(s.slug)}
          >
            <div className="sa-txt">
              <div className="sa-lb">
                <Codicon name="symbol-event" size={14} className="pz-sk-ic" />
                {s.name}
                <span className="pz-slug">/{s.slug}</span>
                {link === 'taken' && <span className="pz-tag warn">{t('未挂出')}</span>}
              </div>
              <div className="sa-ds pz-one">{s.description}</div>
            </div>
            <div className="sa-cc">
              {useLine(uses.filter((u) => u.slug === s.slug)) && <span className="pz-meta-r" data-testid="pz-skill-uses">{useLine(uses.filter((u) => u.slug === s.slug))}</span>}
              <Toggle
                on={s.enabled}
                label={tNow('启用{name}', { name: s.name })}
                onChange={(on) => {
                  void setEnabled(s, on).then(
                    () => said.ok(on ? tNow('已开启技能「{name}」', { name: s.name }) : tNow('已关闭技能「{name}」', { name: s.name }), () => void setEnabled({ ...s, enabled: on }, !on)),
                    (e) => said.say(errText(e)),
                  )
                }}
              />
              <Codicon name="chevron-right" size={14} className="pz-chev" />
            </div>
          </div>
        ))}
        {legacy.map((c) => (
          <div key={c.id} className="sa-row pz-click" role="button" tabIndex={0} data-testid="pz-skill-legacy" aria-label={c.name} onClick={() => openCmdEditor({ kind: 'edit', cmd: c, ...who })} onKeyDown={(e) => e.key === 'Enter' && openCmdEditor({ kind: 'edit', cmd: c, ...who })}>
            <div className="sa-txt">
              <div className="sa-lb">
                <Codicon name="symbol-event" size={14} className="pz-sk-ic" />
                {c.name}
                {c.store === 'local' && <span className="pz-tag">{t('仅限本机')}</span>}
              </div>
              <div className="sa-ds pz-one">{c.desc}</div>
            </div>
            <div className="sa-cc">
              <Codicon name="edit" size={14} className="pz-chev" />
            </div>
          </div>
        ))}
        {!skills.length && !legacy.length && <Row id="skillsEmpty" label={t('暂无技能')} desc={t('在 AI 回答的 ⋯ 中点「存储为技能…」，或对 AI 说「保存为技能」')} info />}
        <Row id="skillsNew" label={t('新建技能')} desc={t('从头写步骤，保存为库里的一个技能')}>
          <button type="button" className="sa-btn" data-testid="pz-skill-new" onClick={() => openCmdEditor({ kind: 'new', ...who })}>
            {t('新建…')}
          </button>
        </Row>
      </div>
    </>
  )
}

/** 技能详情页 */
export function SkillPage(props: { slug: string; onBack(): void }) {
  const t = useT()
  const said = useSaid()
  const skills = useSkills()
  const who = useWho()
  const info: SkillInfo | undefined = skills.find((x) => x.skill.slug === props.slug)
  const s = info?.skill
  const [desc, setDesc] = useState(s?.description ?? '')
  const [hist, setHist] = useState<Awaited<ReturnType<typeof window.cn.skills.history>>>([])
  const [shown, setShown] = useState<{ hash: string; text: string } | null>(null)
  const uses = useSkillUses()
  useFolderSkills()
  useEffect(() => setDesc(s?.description ?? ''), [s?.description])
  useEffect(() => {
    if (!s) return
    void window.cn.skills.history(s.slug).then(setHist)
  }, [s?.slug, s?.version])
  if (!s || !info) {
    return (
      <div className="pz pz-detail" data-testid="pz-skill-page">
        <Back onBack={props.onBack} />
        <p className="pz-note">{t('这个技能已不在库里')}</p>
      </div>
    )
  }
  const cmd: AiCmd = skillAiCmd(s)
  const mineUses = uses.filter((u) => u.slug === s.slug)
  const defs = foldersOf(s.slug)
  const saveDesc = async () => {
    const d = desc.trim()
    if (!d || d === s.description.trim()) return
    try {
      await window.cn.skills.save({ ...s, description: d, version: s.version + 1 }, s.slug)
      said.ok(tNow('已保存 · 技能「{name}」记为 v{n}', { name: s.name, n: s.version + 1 }))
    } catch (e) {
      said.say(errText(e))
    }
  }
  /** 课件桥（task-1n6dq 第二期）：开着的技能文件夹里放一份 templates/bridge.js，SKILL.md 末尾多「课件桥」那一节；记一版 */
  const setBridge = async (on: boolean) => {
    const v = s.version + 1
    const next: Skill = { ...s, version: v, rest: withBridgeSection(s.rest, on, { slug: s.slug, name: s.name, version: v }), meta: { ...s.meta, ...(on ? { bridge: true as const } : { bridge: undefined }) } }
    const add = on && !s.files.some((f) => f.path === BRIDGE_TEMPLATE) ? [{ path: BRIDGE_TEMPLATE, content: BRIDGE_JS }] : undefined
    try {
      const r = await window.cn.skills.save(next, s.slug, add)
      said.ok(on ? tNow('已开启「{name}」的课件桥 · 记为 v{n}', { name: s.name, n: v }) : tNow('已关闭「{name}」的课件桥 · 记为 v{n}', { name: s.name, n: v }), r.hash ? () => void window.cn.skills.undo(r.hash!) : undefined)
    } catch (e) {
      said.say(errText(e))
    }
  }
  const link = async (on: boolean) => {
    try {
      await window.cn.skills.link(s.slug, on)
      said.ok(on ? tNow('已开启「{name}」在其他项目中使用', { name: s.name }) : tNow('已关闭「{name}」在其他项目中使用', { name: s.name }), () => void window.cn.skills.link(s.slug, !on))
    } catch (e) {
      said.say(errText(e))
    }
  }
  const restore = async (hash: string) => {
    try {
      const r = await window.cn.skills.restore(s.slug, hash)
      said.ok(tNow('已恢复「{name}」到 v{from} · 记为 v{n}', { name: s.name, from: r.from, n: r.version }), () => void (r.hash && window.cn.skills.undo(r.hash)))
    } catch (e) {
      said.say(errText(e))
    }
  }
  const remove = async () => {
    try {
      const undo = await deleteAiCmd(cmd)
      props.onBack()
      said.ok(tNow('已删除技能「{name}」', { name: s.name }), () => void undo())
    } catch (e) {
      said.say(errText(e))
    }
  }
  return (
    <div className="pz pz-detail" data-testid="pz-skill-page">
      <Back onBack={props.onBack} />
      <DetailHead
        title={
          <span className="pz-ftitle">
            <Codicon name="symbol-event" size={17} />
            {s.name}
            <span className="pz-slug">/{s.slug}</span>
          </span>
        }
        desc={t('技能 · v{n} · {path}', { n: s.version, path: skillPath(s.slug) })}
        on={{ value: s.enabled, label: tNow('启用{name}', { name: s.name }), set: (on) => void setEnabled(s, on).then(() => said.ok(on ? tNow('已开启技能「{name}」', { name: s.name }) : tNow('已关闭技能「{name}」', { name: s.name }))) }}
      />
      {info.link === 'taken' && (
        <div className="pz-conflict" data-testid="pz-skill-taken">
          <Codicon name="warning" size={14} />
          <div>
            <b>{t('已有同名技能，未挂出')}</b>
            <div>{t('全局技能文件夹里已经有一个「{slug}」，不是画布笔记建的，没有覆盖。VS Code 和终端里用的是那一份；画布笔记里用库里这一份。', { slug: s.slug })}</div>
            <button type="button" className="sa-btn" data-testid="pz-skill-rename" onClick={() => openCmdEditor({ kind: 'edit', cmd, ...who })}>
              {t('重命名…')}
            </button>
          </div>
        </div>
      )}
      <div className="sa-card" role="group" aria-label={t('技能')}>
        <div className="sa-row full">
          <div className="sa-txt">
            <div className="sa-lb">{t('何时用')}</div>
            <div className="sa-ds">{t('Claude Code 靠这一段判断什么时候用这个技能')}</div>
          </div>
          <div className="sa-cc pz-col">
            <textarea className="sa-fld pz-desc" rows={3} aria-label={t('何时用')} data-testid="pz-skill-desc" value={desc} onChange={(e) => setDesc(e.currentTarget.value)} onBlur={() => void saveDesc()} />
          </div>
        </div>
        <Row id="skillSteps" label={t('步骤 · {n}', { n: s.steps.length })} desc={s.steps.join('；')}>
          <button type="button" className="sa-btn" data-testid="pz-skill-edit" onClick={() => openCmdEditor({ kind: 'edit', cmd, ...who })}>
            {t('编辑…')}
          </button>
        </Row>
        <Row id="skillFiles" label={s.files.length ? t('SKILL.md 和 {n} 个文件', { n: s.files.length }) : 'SKILL.md'} desc={`.claude/skills/${s.slug}/`}>
          <button type="button" className="sa-btn" onClick={() => void window.cn.skills.reveal(s.slug)}>
            {t('在访达中显示')}
          </button>
        </Row>
        {defs.length > 0 && <Row id="skillDefault" label={t('默认用在')} desc={t('{folders}（在文件夹指令中设置）', { folders: defs.map((f) => f.split('/').join(' / ')).join('、') })} />}
        <Row id="skillLink" label={t('在其他项目中也能用')} desc={info.link === 'taken' ? t('已有同名技能，未挂出') : t('在全局技能文件夹添加指向库里这一份的链接，VS Code 和终端里在别的项目也能用 /{slug}', { slug: s.slug })}>
          <Toggle on={info.link !== 'off'} label={t('在其他项目中也能用')} onChange={(on) => void link(on)} />
        </Row>
        {s.meta.run === 'chat' && (
          <Row id="skillBridge" label={t('课件桥')} desc={t('问 AI · 记录到笔记 · 读所在的文件夹')}>
            <Toggle on={!!s.meta.bridge} label={t('课件桥')} onChange={(on) => void setBridge(on)} />
          </Row>
        )}
      </div>
      {mineUses.length > 0 && (
        <>
          <div className="sa-grph">
            <span>{t('用过')}</span>
            <small className="pz-small">{t('存在本机，不在库里')}</small>
          </div>
          <div className="sa-card" role="group" aria-label={t('用过')} data-testid="pz-skill-uses-list">
            {mineUses.slice(0, 20).map((u) => {
              const on = u.where ?? u.out[0] ?? null
              return (
                <div key={u.id} className="sa-row pz-use" data-testid="pz-skill-use">
                  <div className="sa-txt">
                    <div className="sa-lb">
                      {dayOf(u.at, Date.now(), true)}
                      {on && ` · ${on.split('/').pop()}`}
                    </div>
                    <div className="sa-ds pz-one">
                      {u.feedback ? (
                        <>
                          <Codicon name="thumbsdown" size={12} className="pz-fb-ic" />
                          {u.feedback.text}
                          {u.feedback.version ? ` → ${t('已改进为 v{n}', { n: u.feedback.version })}` : ''}
                        </>
                      ) : (
                        t('未反馈')
                      )}
                      {u.edited && ` · ${t('之后你手动改过')}`}
                    </div>
                  </div>
                  <div className="sa-cc">
                    <span className="pz-meta-r">{withoutEffort(u.by)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
      <div className="sa-grph">
        <span>{t('版本历史')}</span>
        <small className="pz-small">{t('每次修改是库里的一次提交')}</small>
      </div>
      <div className="sa-card" role="group" aria-label={t('版本历史')} data-testid="pz-skill-versions">
        {hist.map((h, i) => (
          <div key={h.hash} className="sa-row pz-ver" data-testid="pz-skill-version" data-v={h.version ?? ''}>
            <span className="pz-vn">{h.version ? `v${h.version}` : ''}</span>
            <div className="sa-txt">
              <div className="sa-lb">{h.subject.replace(/^技能：/, '').replace(/（v\d+）$/, '')}</div>
              <div className="sa-ds">{when(h.at, { time: true })}</div>
              {shown?.hash === h.hash && <pre className="pz-verpre">{shown.text}</pre>}
            </div>
            <div className="sa-cc">
              {i === 0 ? (
                <span className="pz-tag">{t('当前')}</span>
              ) : h.gone ? null : (
                <>
                  <button type="button" className="sa-btn" onClick={() => (shown?.hash === h.hash ? setShown(null) : void window.cn.skills.show(s.slug, h.hash).then((text) => setShown({ hash: h.hash, text })))}>
                    {shown?.hash === h.hash ? t('收起') : t('查看此版本')}
                  </button>
                  <button type="button" className="sa-btn" data-testid="pz-skill-restore" onClick={() => void restore(h.hash)}>
                    {t('恢复此版本')}
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="pz-note">
        <button type="button" className="sa-lnk danger" data-testid="pz-skill-delete" onClick={() => void remove()}>
          {t('删除技能')}
        </button>
      </p>
    </div>
  )
}

/**
 * 「Claude Code 里已有的」（设计页第 2 节）：全局技能文件夹里不是画布笔记挂的那几个，只读；「导入到库…」拷进库、原处换成指向库里的链接。
 * 和库里同名的写清 Claude Code 里用的是哪一份
 */
export function ExternalGroup() {
  const t = useT()
  const said = useSaid()
  const skills = useSkills()
  const [list, setList] = useState<ExternalSkill[] | null>(null)
  const load = () => void window.cnSkillUse.external().then(setList, (e: unknown) => said.say(errText(e)))
  useEffect(load, [skills.length])
  if (!list?.length) return null
  const nameOf = (slug: string) => skills.find((x) => x.skill.slug === slug)?.skill.name ?? slug
  const take = async (x: ExternalSkill) => {
    try {
      const r = await window.cnSkillUse.importSkill(x.name)
      if (r.canceled) return
      load()
      said.ok(tNow('已导入「{name}」到库', { name: x.name }), r.hash ? () => void window.cn.skills.undo(r.hash!).then(load) : undefined)
    } catch (e) {
      said.say(errText(e))
    }
  }
  return (
    <>
      <div className="sa-grph">
        <span>{t('Claude Code 里已有的')}</span>
        <small className="pz-small">{t('~/.claude/skills 里你自己放的，画布笔记只读，不改')}</small>
      </div>
      <div className="sa-card" role="group" aria-label={t('Claude Code 里已有的')} data-row="skillsExternal">
        {list.map((x) => (
          <div key={x.name} className="sa-row" data-testid="pz-skill-ext" data-name={x.name}>
            <div className="sa-txt">
              <div className="sa-lb">
                <Codicon name="symbol-event" size={14} className="pz-sk-ic ext" />
                {x.name}
                {x.same && <span className="pz-tag warn">{t('重名')}</span>}
              </div>
              <div className="sa-ds pz-one">{x.same ? t('和库里的「{name}」同名：Claude Code 里用的是这一份', { name: nameOf(x.name) }) : x.description || t('只在 Claude Code 里；画布笔记的 / 菜单不列')}</div>
            </div>
            <div className="sa-cc">
              <button type="button" className="sa-btn" data-testid="pz-skill-import" disabled={x.same} onClick={() => void take(x)}>
                {t('导入到库…')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
