/**
 * 字幕怎么显示、翻成什么：视频条上的字幕菜单（VideoStrip 的 SubMenu）和「视频」插件的小窗（plugins/video/popup.tsx）同一套（task-0cdg7）。
 * 翻成什么是「翻译」插件的设置（网页翻译、字幕翻译共用一份），改了再告诉主进程这个视频改翻成什么。
 */
import { langName } from '../../shared/plugins/translate'
import type { SubMode } from '../../shared/video-api'
import { errText, setPluginSettings, webHost } from '../plugins/host'
import { setVideoSettings } from './store'

const notice = (t: string) => webHost()?.notice(t)

/** 双语 / 只看译文 / 只看原文 / 关：存进视频设置，这个视频跟着开、关字幕 */
export async function setSubMode(wcId: number, m: SubMode) {
  await setVideoSettings({ mode: m }).catch((e) => notice(errText(e)))
  void window.cnVideo.useTrack(wcId, m === 'off' ? '__off' : '__on')
}

/** 换一条原文字幕（字幕关着时先打开：设置里关着改回双语，这个视频关着的打开） */
export async function pickSubTrack(wcId: number, id: string, mode: SubMode, off: boolean) {
  try {
    if (mode === 'off') await setVideoSettings({ mode: 'bi' })
    if (mode === 'off' || off) await window.cnVideo.useTrack(wcId, '__on')
    await window.cnVideo.useTrack(wcId, id)
  } catch (e) {
    notice(errText(e))
  }
}

/** 字幕翻成什么（和网页翻译同一个设置） */
export async function setSubTarget(code: string) {
  try {
    await setPluginSettings('translate', { target: code })
    await window.cnVideo.setTarget(code)
    notice(`字幕改翻成${langName(code)}：先翻正在播的前后 2 分钟，再往后补`)
  } catch (e) {
    notice(errText(e))
  }
}
