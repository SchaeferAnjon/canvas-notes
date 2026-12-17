/**
 * 在视频网页里跑的几段小脚本的原文（YouTube、B站播放器的接口只有网页自己的环境里有）：参数名和函数体。
 * 电脑版 main/video/page.ts 拼上参数交给 executeJavaScript；iPad 版由 apps/apple/scripts/build-video-js.mjs 打进 cn-video.js（网页脚本里是真函数）。
 * 两边同一份：网站改了接口只改这里，改完跑那个脚本重新生成（pnpm test 里核对）。
 * 这个文件不引别的文件（生成脚本直接读它）；都只读、不写网站的数据，拿不到给 null。
 */
export interface PageFn {
  args: readonly string[]
  async?: boolean
  body: string
}

export const VIDEO_PAGE = {
  /** YouTube 播放器报的现在放的视频：说明、字幕轨、章节、是不是在放广告 */
  ytInfo: {
    args: [],
    body: `const p = document.getElementById('movie_player')
    const pr = (p && p.getPlayerResponse && p.getPlayerResponse()) || window.ytInitialPlayerResponse
    if (!pr || !pr.videoDetails) return null
    let chapters = []
    try {
      const mm = window.ytInitialData.playerOverlays.playerOverlayRenderer.decoratedPlayerBarRenderer.decoratedPlayerBarRenderer.playerBar.multiMarkersPlayerBarRenderer.markersMap
      const ch = (mm.find((m) => m.key === 'DESCRIPTION_CHAPTERS') || mm[0]).value.chapters
      chapters = ch.map((c) => ({ start: c.chapterRenderer.timeRangeStartMillis / 1000, title: c.chapterRenderer.title.simpleText }))
    } catch (e) {}
    return {
      videoId: pr.videoDetails.videoId,
      title: pr.videoDetails.title,
      author: pr.videoDetails.author,
      length: Number(pr.videoDetails.lengthSeconds) || 0,
      tracks: ((pr.captions && pr.captions.playerCaptionsTracklistRenderer && pr.captions.playerCaptionsTracklistRenderer.captionTracks) || []).map((t) => ({ languageCode: t.languageCode, kind: t.kind, name: t.name })),
      chapters,
      ad: !!document.querySelector('#movie_player.ad-showing'),
    }`,
  },

  /** 让 YouTube 播放器去取这条字幕（我们从它的请求里读）；在放广告时不动。track 是 { languageCode, kind? } */
  ytLoadTrack: {
    args: ['track'],
    body: `const p = document.getElementById('movie_player')
    if (!p || !p.setOption || document.querySelector('#movie_player.ad-showing')) return false
    p.loadModule && p.loadModule('captions')
    p.setOption('captions', 'track', track)
    return true`,
  },

  /**
   * B站视频页现在放的是哪个视频（bvid、cid、aid）和它的说明。先看播放器自己报的（window.player.getManifest()）：
   * 在合集、分 P 列表里点右边换视频时网页不整页打开，window.__INITIAL_STATE__ 一直是最先打开的那个视频（真网站上量到的），
   * 以前只看它，认不出现在放的视频，等不到这个视频的字幕列表，就说「没有字幕」。
   * __INITIAL_STATE__ 对不上现在放的视频时，说明在网页里问一次视频信息接口（api：https://api.bilibili.com，测试时是本机假网站）。p 是第几 P
   */
  biliInfo: {
    args: ['p', 'api'],
    async: true,
    body: `let m = null
    try { m = window.player && window.player.getManifest ? window.player.getManifest() : null } catch (e) {}
    const s = window.__INITIAL_STATE__
    const v = s && s.videoData
    const bvid = (m && m.bvid) || (v && v.bvid)
    if (!bvid) return null
    const live = m && m.bvid === bvid && (m.p || 1) === p && m.cid ? m : null
    const part = (pages, d) => { const page = (pages || [])[p - 1]; return { page, title: d.title + (page && pages.length > 1 ? ' P' + p + ' ' + page.part : '') } }
    if (v && v.bvid === bvid) {
      const { page, title } = part(v.pages, v)
      return { bvid, cid: (live && live.cid) || (page && page.cid) || v.cid, aid: (live && live.aid) || v.aid || 0, title, owner: (v.owner && v.owner.name) || '', duration: (page && page.duration) || v.duration || 0, pic: v.pic || '' }
    }
    const r = await fetch(api + '/x/web-interface/view?bvid=' + bvid, { credentials: 'include' }).then((r) => r.json()).catch(() => null)
    const d = (r && r.data) || {}
    const { page, title } = part(d.pages, { title: d.title || document.title.replace(/_哔哩哔哩_bilibili$|_Bilibili$/, '') })
    const cid = (live && live.cid) || (page && page.cid) || d.cid
    if (!cid) return null
    return { bvid, cid, aid: (live && live.aid) || d.aid || 0, title, owner: (d.owner && d.owner.name) || '', duration: (page && page.duration) || d.duration || 0, pic: d.pic || '' }`,
  },

  /**
   * 选集要的原始数据（task-9cgge，解析在 shared/episodes.ts），B站：播放器报的现在放的（bvid、第几 P），加视频信息（合集 ugc_season、分 P pages）。
   * __INITIAL_STATE__ 的 videoData 是现在放的那个才用；在合集里换过集它停在最先打开的那一集（合集一样，分 P 不一样），对不上时在网页里带着登录问一次视频信息接口。
   * origin 是网页的网站（每一集的网址照它拼）
   */
  biliEpisodesRaw: {
    args: ['api'],
    async: true,
    body: `let m = null
    try { m = window.player && window.player.getManifest ? window.player.getManifest() : null } catch (e) {}
    const v = window.__INITIAL_STATE__ && window.__INITIAL_STATE__.videoData
    const bvid = (m && m.bvid) || (v && v.bvid)
    if (!bvid) return null
    const cur = { bvid, p: (m && m.bvid === bvid && m.p) || Number(new URLSearchParams(location.search).get('p')) || 1 }
    const pick = (d) => d && { bvid: d.bvid, title: d.title, pages: (d.pages || []).map((x) => ({ cid: x.cid, page: x.page, part: x.part, duration: x.duration })), ugc_season: d.ugc_season && { title: d.ugc_season.title, sections: (d.ugc_season.sections || []).map((x) => ({ title: x.title, episodes: (x.episodes || []).map((e) => ({ bvid: e.bvid, title: e.title, arc: e.arc && { duration: e.arc.duration }, page: e.page && { duration: e.page.duration } })) })) } }
    if (v && v.bvid === bvid) return { origin: location.origin, bili: { cur, view: pick(v) } }
    const r = await fetch(api + '/x/web-interface/view?bvid=' + bvid, { credentials: 'include' }).then((r) => r.json()).catch(() => null)
    return { origin: location.origin, bili: { cur, view: pick(r && r.data) } }`,
  },

  /** 选集要的原始数据，YouTube：网页右边播放列表组件现在的数据（ytd-playlist-panel-renderer 的 data；ytInitialData 换集后不更新，只在组件还没画出来时用） */
  ytEpisodesRaw: {
    args: [],
    body: `const el = document.querySelector('ytd-playlist-panel-renderer')
    const live = el && (el.data || (el.__data && el.__data.data))
    const init = window.ytInitialData && window.ytInitialData.contents && window.ytInitialData.contents.twoColumnWatchNextResults && window.ytInitialData.contents.twoColumnWatchNextResults.playlist && window.ytInitialData.contents.twoColumnWatchNextResults.playlist.playlist
    const pl = live || init
    const cur = new URLSearchParams(location.search).get('v') || ''
    if (!pl) return { origin: location.origin, yt: { cur, list: null } }
    const text = (t) => (t && (t.simpleText || (t.runs || []).map((r) => r.text).join(''))) || ''
    const items = (pl.contents || []).map((c) => c.playlistPanelVideoRenderer).filter(Boolean).map((r) => ({ videoId: r.videoId, title: text(r.title), length: text(r.lengthText) }))
    return { origin: location.origin, yt: { cur, list: { title: typeof pl.title === 'string' ? pl.title : text(pl.title), playlistId: pl.playlistId, items } } }`,
  },

  /**
   * 换到选集里的另一集：点网页自己的选集列表（B站右边「视频选集」那一项），网页照它自己的方式换集（不整页打开，和用户在网页里点一样）；
   * 列表在窄排版里藏起来了也点得到。网页里找不到那一项给 false（调用的整页打开那一集的网址）
   */
  biliClickEpisode: {
    args: ['id', 'index'],
    body: `const items = [...document.querySelectorAll('.video-pod__item')]
    // 合集一项的 data-key 是 BV 号；分 P 一项的 data-key 是 cid，按顺序认（第 index 个）
    const el = /^BV/.test(id) ? items.find((x) => x.dataset.key === id) : items[index - 1]
    if (!el) return false
    const t = el.classList.contains('simple-base-item') ? el : el.querySelector('.simple-base-item') || el
    t.click()
    return true`,
  },

  /** 同上，YouTube 右边播放列表那一项 */
  ytClickEpisode: {
    args: ['id', 'index'],
    body: `const as = [...document.querySelectorAll('ytd-playlist-panel-video-renderer a#wc-endpoint')]
    const a = as.find((x) => new URL(x.href, location.href).searchParams.get('v') === id)
    if (!a) return false
    a.click()
    return true`,
  },
} as const satisfies Record<string, PageFn>
