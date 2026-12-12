/**
 * 「视频」插件的设置整页（task-0cdg7 从「视频和翻译」拆出来；外壳是插件框架的设置整页）：左边「视频」「关于」两组。
 * 视频的设置存在本机（userData/video/state.json，主进程 main/video），改了马上存，小窗、视频条、字幕菜单跟着变。
 * 字幕翻译用翻译插件的翻译服务和目标语言（同一份设置，不另存）。原来散在「设置 › 网页和视频」的字幕那几项也在这里，那边只留一行链接过来。
 */
import { Group, Lnk, Row, Sel, Seg, useSaid } from '@cn/design/settings'
import { useKeys } from '../../keys'
import { Toggle } from '../../Settings'
import { useUpdateState } from '../../update'
import { openAiSettings } from '../../ai-chat-host'
import { LANGS, langName } from '../../../shared/plugins/translate'
import { DEFAULT_VIDEO_SETTINGS, type SubMode, type VideoSettings } from '../../../shared/video-api'
import { setVideoSettings, useVideoSettings } from '../../video/store'
import { closePluginSettings, openPluginSettings } from '../settings-page'
import { settingsNow as trSettings } from '../translate/shared'
import { errText, usePlugins } from '../host'
import { useKeyRows } from '../key-rows'
import { SitesRow } from '../site-list'

/** 改视频设置：存好后底下提示条说一句，带撤销 */
function useVideoSet() {
  const said = useSaid()
  const cur = useVideoSettings()
  return (patch: Partial<VideoSettings>, hint: string) => {
    const old = Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k as keyof VideoSettings]])) as Partial<VideoSettings>
    void setVideoSettings(patch).then(
      () => said.saved(hint, () => void setVideoSettings(old)),
      (e) => said.say(errText(e)),
    )
  }
}

/** 视频条：打开视频网页时显示不显示、自动显示的网站、视频条收着时按 ⌥S ⌥D；时刻怎么画、怎么排 */
function ToolsPane() {
  const v = useVideoSettings()
  const set = useVideoSet()
  const K = useKeys()
  const keys = [K('video-moment'), K('video-ask')].filter(Boolean).join('、')
  return (
    <>
      <Group title="显示">
        <Row id="vtTools" label="打开视频网页时">
          <Seg
            label="打开视频网页时"
            value={v.tools}
            options={[
              ['hide', '不显示'],
              ['last', '和上次一样'],
            ]}
            onChange={(x) => set({ tools: x }, x === 'hide' ? '打开视频网页时不显示视频条' : '打开视频网页时和上次一样')}
          />
        </Row>
        <SitesRow id="vtSites" label="自动显示视频条的网站" sites={v.toolSites} onChange={(next) => set({ toolSites: next }, '自动显示视频条的网站')} />
        <Row id="vtHidden" label={`视频条隐藏时按 ${keys}`}>
          <span className="vts-wide">
            <Seg
              label={`视频条隐藏时按 ${keys}`}
              value={v.hiddenKeys}
              options={[
                ['show', '记下并显示视频条'],
                ['only', '只记下'],
              ]}
              onChange={(x) => set({ hiddenKeys: x }, x === 'show' ? '记下并显示视频条' : '只记下，不显示视频条')}
            />
          </span>
        </Row>
      </Group>
      <Group title="时刻">
        <Row id="vtMarks" label="时间轴上的时刻">
          <Seg
            label="时间轴上的时刻"
            value={v.marks}
            options={[
              ['ticks', '刻度'],
              ['all', '刻度和问过的'],
            ]}
            onChange={(x) => set({ marks: x }, x === 'all' ? '问过的画成空心圆' : '问过的也画成刻度')}
          />
        </Row>
        <Row id="vtOrder" label="时刻列表">
          <Sel
            label="时刻列表"
            value={v.order}
            options={[
              ['time', '按时间'],
              ['latest', '按时间倒序'],
            ]}
            onChange={(x) => set({ order: x }, x === 'time' ? '时刻列表按时间' : '时刻列表按时间倒序')}
          />
        </Row>
      </Group>
    </>
  )
}

/** 字幕：默认怎么显示、原文语言、放在哪、打开就开、没有字幕时；字幕翻译（去「翻译」插件改）；字幕全文带译文 */
function SubsPane() {
  usePlugins()
  const v = useVideoSettings()
  const set = useVideoSet()
  return (
    <>
      <Group title="显示">
        <Row id="vtMode" label="默认">
          <span className="vts-wide">
            <Seg
              label="字幕默认怎么显示"
              value={v.mode}
              options={
                [
                  ['bi', '双语'],
                  ['tr', '只看译文'],
                  ['orig', '只看原文'],
                  ['off', '关'],
                ] as const satisfies readonly (readonly [SubMode, string])[]
              }
              onChange={(x) => set({ mode: x }, `字幕默认：${{ bi: '双语', tr: '只看译文', orig: '只看原文', off: '关' }[x]}`)}
            />
          </span>
        </Row>
        <Row id="vtSrc" label="原文语言" desc="视频有好几条字幕时先用这种语言的">
          <Sel label="原文语言" value={v.srcLang} options={[['auto', '自动识别'], ...LANGS.map((l) => [l.code, l.name] as const)]} onChange={(x) => set({ srcLang: x }, `原文语言：${x === 'auto' ? '自动识别' : langName(x)}`)} />
        </Row>
        <Row id="vtPlace" label="位置">
          <Seg
            label="字幕放在哪"
            value={v.place}
            options={[
              ['over', '盖在画面上'],
              ['below', '放在画面下面'],
            ]}
            onChange={(x) => set({ place: x }, x === 'over' ? '字幕盖在画面上' : '字幕放在画面下面')}
          />
        </Row>
        <Row id="vtAutoSubs" label="打开视频就开字幕">
          <Toggle on={v.autoSubs} label="打开视频就开字幕" onChange={(x) => set({ autoSubs: x }, x ? '打开视频就开字幕' : '打开视频时字幕关着')} />
        </Row>
        <Row id="vtStt" label="没有字幕时" desc="下载音频，用 Soniox 把声音转成文字；密钥在 设置 › 网页和视频">
          <Sel
            label="没有字幕时"
            value={v.autoStt ? 'auto' : 'ask'}
            options={[
              ['auto', '自动声音转文字'],
              ['ask', '点「生成字幕」时'],
            ]}
            onChange={(x) => set({ autoStt: x === 'auto' }, x === 'auto' ? '打开没字幕的视频时自动生成字幕' : '点「生成字幕」才生成')}
          />
        </Row>
      </Group>
      {/* 字幕翻译用「翻译」插件的那一份（网页和字幕同一家、同一个目标语言），这里只写去哪改，不另存一份 */}
      <Group title="字幕翻译">
        <Row id="vtTrTarget" label="翻成" desc={`${langName(trSettings().target)} · 和网页翻译用同一个`}>
          <Lnk onClick={() => openPluginSettings('translate', 'general')}>翻译 › 常规</Lnk>
        </Row>
        <Row id="vtTrEngine" label="翻译服务" desc="和网页翻译用同一家">
          <Lnk onClick={() => openPluginSettings('translate', 'engine')}>翻译 › 翻译服务</Lnk>
        </Row>
      </Group>
      <Group title="字幕全文">
        <Row id="vtWithTr" label="保存字幕全文时附带译文">
          <Toggle on={v.withTranslation} label="保存字幕全文时附带译文" onChange={(x) => set({ withTranslation: x }, x ? '字幕全文附带译文' : '字幕全文只保存原文')} />
        </Row>
      </Group>
    </>
  )
}

/** 记下这一刻（设计页没画，照同一插件别的页补）：键、记进哪篇、写进什么 */
function MomentPane() {
  const key = useKeyRows()
  return (
    <>
      <Group title="快捷键">{key('kSnap', '视频条隐藏时也能按')}</Group>
      <Group title="写进笔记">
        <Row id="vtMomentTo" info label="记到哪" desc="这个网站配对的笔记；还没配对时第一次记先问一次。中间开着那篇时插在光标处，没开着接在末尾" />
        <Row id="vtMomentWhat" info label="写进什么" desc="这一帧的截图、这一句的原文和译文两行、前后各 4 行字幕、能点回这一秒的时间" />
      </Group>
    </>
  )
}

/** 框一块问（设计页没画，照同一插件别的页补）：键、用哪家 AI、问的记进哪篇 */
function AskPane() {
  const key = useKeyRows()
  return (
    <>
      <Group title="快捷键">{key('kBox', '视频条隐藏时也能按')}</Group>
      <Group title="回答">
        <Row id="vtAskAi" label="用哪家 AI" desc="和 AI 对话用同一家">
          <Lnk
            onClick={() => {
              closePluginSettings()
              openAiSettings()
            }}
          >
            设置 › AI
          </Lnk>
        </Row>
        <Row id="vtAskTo" info label="记到哪" desc="问的话、框的那一帧和回答记进这个网站配对的笔记，和记下这一刻同一篇" />
      </Group>
    </>
  )
}

/** 快捷键：这个插件的键一览（改在 设置 › 快捷键），视频快捷键生效范围 */
function KeysPane() {
  const key = useKeyRows()
  const v = useVideoSettings()
  const set = useVideoSet()
  return (
    <Group title="视频">
      {key('k-cmd-video-tools', '视频页上')}
      {key('kSnap', '视频条隐藏时也能按')}
      {key('kBox', '视频条隐藏时也能按')}
      {key('k-cmd-video-toggle')}
      {key('k-cmd-video-back')}
      {key('k-cmd-video-fwd')}
      <Row id="vtkOn" label="视频快捷键生效范围" desc={v.keysOn === 'all' ? '所有网页上，相同的扩展程序快捷键不生效' : '其他网页上，相同的扩展程序快捷键生效'}>
        <Seg
          label="视频快捷键生效范围"
          value={v.keysOn}
          options={[
            ['video', '仅视频页'],
            ['all', '所有网页'],
          ]}
          onChange={(x) => set({ keysOn: x }, x === 'video' ? '视频快捷键仅在视频页生效' : '视频快捷键在所有网页生效')}
        />
      </Row>
    </Group>
  )
}

/** 关于（照剪藏、拦广告的关于页）：版本、重置设置 */
function AboutPane() {
  const st = useUpdateState()
  const said = useSaid()
  const v = useVideoSettings()
  return (
    <Group title="视频">
      <Row id="vtVer" label="版本" desc="画布笔记自带，随画布笔记更新">
        <span className="vts-ver">{st?.current ?? ''}</span>
      </Row>
      <Row id="vtReset" label="重置设置" desc="视频条、字幕的设置恢复默认；快捷键、自动显示视频条的网站不变">
        <button
          type="button"
          className="sa-btn"
          onClick={() => {
            const keep = { keys: v.keys, keysOn: v.keysOn, toolSites: v.toolSites }
            const before = { ...v }
            void setVideoSettings({ ...DEFAULT_VIDEO_SETTINGS, ...keep })
            said.saved('视频恢复默认', () => void setVideoSettings(before))
          }}
        >
          重置
        </button>
      </Row>
    </Group>
  )
}

export { ToolsPane, SubsPane, MomentPane, AskPane, KeysPane, AboutPane }
