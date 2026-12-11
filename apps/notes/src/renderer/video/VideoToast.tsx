/**
 * 记好以后那条：「已记录到《…》 · 03:42 · 含此帧和前后 4 行 · 撤销」，约 6 秒后收起（撤销以后 3 秒）。
 * 2026-12-10 起和全软件的提示同一份（@cn/design/toast），弹在左栏最下面（偏好「提示弹在左栏底部」，task-ga8e5）；
 * 左栏宽度放不下一行时折行，不再按中间栏的宽拆成几段缩短
 */
import { Toast } from '@cn/design/toast'
import { useEffect } from 'react'
import { centerNow, setToast, useSavedToast } from './store'

const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export function VideoToast() {
  const t = useSavedToast()
  useEffect(() => {
    if (!t) return
    const timer = setTimeout(() => setToast(null), t.undone ? 3000 : 6000)
    return () => clearTimeout(timer)
  }, [t?.seq, t?.undone])
  if (!t) return null
  return (
    <Toast
      slot="video"
      testId="video-toast"
      className="vtoast"
      tone="ok"
      text={t.undone ? '已撤销，已移除此块和截图' : t.text}
      nonce={t.seq}
      ms={0}
      actions={
        !t.undone && t.hash
          ? [
              {
                label: '撤销',
                icon: 'discard',
                stay: true,
                run: async () => {
                  try {
                    await window.cnVideo.undo(t.hash!, t.mark)
                    setToast({ ...t, undone: true })
                    centerNow()?.refresh()
                  } catch (e) {
                    centerNow()?.notice(errText(e))
                  }
                },
              },
            ]
          : []
      }
    />
  )
}
