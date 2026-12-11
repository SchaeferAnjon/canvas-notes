/**
 * 第一次启动自动装的插件装上了（main/web/ext-bundled.ts）：左栏底部的提示说一句「已安装「沉浸式翻译」、「Global Speed」」，带「管理」
 * （App 里那条共用提示，偏好「提示弹在左栏底部」）。界面起来之前装上的，起来时取走再说。
 */
import { useEffect, useRef } from 'react'
import { ipcOn } from '../crash/ipc'

export function useExtAutoInstalled(say: (names: string[]) => void): void {
  const cb = useRef(say)
  cb.current = say
  useEffect(() => {
    const take = () =>
      void window.cnWeb.takeExtAutoInstalled().then(
        (names) => names.length && cb.current(names),
        (e: unknown) => console.warn('取自动安装的插件失败', e),
      )
    take()
    return ipcOn(window.cnWeb.onExtAutoInstalled, 'cnWeb.onExtAutoInstalled')(take)
  }, [])
}
