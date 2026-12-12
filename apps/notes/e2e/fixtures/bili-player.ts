/**
 * B站播放器接口 /x/player/wbi/v2 的回放样本（单元测试和本机假 B站都用它，不上网、不登录）。
 *
 * 录的（2026-12-12 不登录、不带任何资料打开公开视频页 BV1XS421X7ZB，网页自己那次请求的回答）：GUEST。
 * 只留了字幕相关的字段（code、message、ttl、aid、bvid、cid、login_mid、login_mid_hash、need_login_subtitle、subtitle、asr_language、ocr_language），
 * 去掉了 ip_info 之类和这台机器有关的。
 *
 * 编的（登录后的几种，没登录拿不到）：字段名和取值照公开资料——bilibili-API-collect、BiliSail 2026-10 登录态实测文档
 * （ai-zh / ai-en / ai-ja 的 type 1、ai_type 0 或 1、ai_status 2）、BiliDesk 2026-11 实测注释（subtitle_url 是 //aisubtitle.hdslb.com/… 带 auth_key，
 * subtitle_url_v2 是 subtitle.bilibili.com 上编码过的路径）、listen1_xuan 里贴的一条真回答。
 * 编的部分：id、地址里的哈希和 auth_key、字幕正文、login_mid；「AI 字幕没给地址」那种（subtitle_url 是空串）是照
 * 公开资料里「偶尔下发没有地址的占位轨」「老接口 /x/player/v2 的 ai-zh 地址是空的」编的。
 */

export interface BiliVideo {
  aid: number
  cid: number
  bvid: string
}

/** 字幕文件放在哪：真的是 //aisubtitle.hdslb.com，本机假网站换成 http://127.0.0.1:端口/aisubtitle.hdslb.com */
const SUB_HOST = '//aisubtitle.hdslb.com'

type Item = Record<string, unknown>

/** 人工字幕（type 0） */
export function humanSub(lan: string, doc: string, id: number, host = SUB_HOST): Item {
  return { id, lan, lan_doc: doc, is_lock: false, subtitle_url: `${host}/bfs/subtitle/${id}c3a9e1f0b2d4.json?auth_key=1797100000-8f0e2a6b1c9d4e7f-0-5a1b2c3d4e5f60718293a4b5c6d7e8f9`, subtitle_url_v2: '', type: 0, id_str: String(id), ai_type: 0, ai_status: 0 }
}

/** B站 AI 字幕（type 1）：aiType 0 听出来的原文，1 翻成别的语言；url 为 false 时 subtitle_url 是空串（只有编码过的 subtitle_url_v2） */
export function aiSub(lan: string, doc: string, id: number, aiType: 0 | 1, o: { url?: boolean; host?: string } = {}): Item {
  const key = 'auth_key=1797100000-b28028bb44144abc-0-2c79b826debb9ccff4bf4fd17793e055'
  return {
    id,
    lan,
    lan_doc: doc,
    is_lock: false,
    subtitle_url: o.url === false ? '' : `${o.host ?? SUB_HOST}/bfs/ai_subtitle/prod/${id}9f3e5a7c?${key}`,
    subtitle_url_v2: `//subtitle.bilibili.com/S%13%1BP.%1D%28%29X%2CR%5Ej%1F%25w%0E%02H%5EHO4?${key}`,
    type: 1,
    id_str: String(id),
    ai_type: aiType,
    ai_status: 2,
  }
}

/** 录的：不登录时的回答（字幕列表空、need_login_subtitle true、login_mid 0） */
export function guest(v: BiliVideo) {
  return {
    code: 0,
    message: 'OK',
    ttl: 1,
    data: { aid: v.aid, bvid: v.bvid, cid: v.cid, login_mid: 0, login_mid_hash: '', need_login_subtitle: true, subtitle: { allow_submit: false, lan: '', lan_doc: '', subtitles: [], subtitle_position: null, font_size_type: 0 }, asr_language: '', ocr_language: '' },
  }
}

/** 编的：登录后的回答，字幕列表是 subtitles（空的就是这个视频真没字幕） */
export function signedIn(v: BiliVideo, subtitles: Item[]) {
  const g = guest(v)
  return { ...g, data: { ...g.data, login_mid: 3546000123, login_mid_hash: 'd1e2f3a4', need_login_subtitle: false, subtitle: { ...g.data.subtitle, subtitles }, asr_language: 'zh' } }
}

/** 编的：字幕文件（字段照真的 AI 字幕文件：font_size … body[{ from, to, sid, location, content, music }]） */
export function subFile(lines: string[], lang: string) {
  return {
    font_size: 0.4,
    font_color: '#FFFFFF',
    background_alpha: 0.5,
    background_color: '#9C27B0',
    Stroke: 'none',
    type: 'AIsubtitle',
    lang,
    version: 'v1.7.0.4',
    body: lines.map((content, i) => ({ from: i * 3, to: i * 3 + 2.8, sid: i + 1, location: 2, content, music: 0 })),
  }
}

/** 编的字幕正文：中文 AI 字幕（听出来的）、英文 AI 字幕（翻的）、中文人工字幕 */
export const AI_ZH = ['今天我们来讲支持向量机', '先看决策超平面是什么', '两类点之间要留出最大的间隔', '间隔边上的点就是支持向量', '把它写成一个优化问题', '再用拉格朗日乘子求解', '下一期讲核技巧', '谢谢大家观看']
export const AI_EN = ['Today we talk about support vector machines', 'First, what a decision hyperplane is', 'Leave the widest margin between the two classes', 'Points on the margin are the support vectors', 'Write it as an optimization problem', 'Then solve it with Lagrange multipliers', 'Next time: the kernel trick', 'Thanks for watching']
export const HUMAN_ZH = ['【人工】今天我们来讲支持向量机', '【人工】先看决策超平面是什么', '【人工】两类点之间要留出最大的间隔', '【人工】间隔边上的点就是支持向量', '【人工】把它写成一个优化问题', '【人工】再用拉格朗日乘子求解', '【人工】下一期讲核技巧', '【人工】谢谢大家观看']
