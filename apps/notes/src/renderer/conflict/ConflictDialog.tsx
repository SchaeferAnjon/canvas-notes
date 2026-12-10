/**
 * 没挂在笔记上的同步冲突（图片、PDF、别的文件，task-urq7b）：底栏列表里点「解决冲突」，解决页放在一个窗里（整份三选一）
 */
import { ConflictView } from './ConflictView'
import { clearWant, useConflicts, useWant } from './store'

export function ConflictFileDialog(props: { onDone(name: string): void; onError(text: string): void }) {
  const want = useWant()
  const all = useConflicts()
  const item = want && 'id' in want ? all.find((c) => c.id === want.id) : undefined
  if (!item) return null
  return (
    <div className="cf-dialog-dim" onMouseDown={(e) => e.target === e.currentTarget && clearWant()}>
      <div className="cf-dialog" role="dialog" aria-label={item.name}>
        <ConflictView
          items={[item]}
          onDone={() => (clearWant(), props.onDone(item.name))}
          onCancel={clearWant}
          onError={props.onError}
        />
      </div>
    </div>
  )
}
