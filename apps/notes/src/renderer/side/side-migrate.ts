/**
 * 旧写法的旁支（「#### 旁支：…」一节）改不改（task-f4tbd 12-12 用户定）：点过「不改」、改了又撤销的那几篇，以后打开不再问。
 * 记在本机（不写进库、不同步），按库的位置 + 这篇的路径记；记不住（存储坏了、满了）就当没记过，只是下次再问一次
 */
const KEY = 'cn.sideMigrateOff'

function offList(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const keyOf = (vault: string, path: string) => `${vault}\n${path}`

export const isSideMigrateOff = (vault: string, path: string) => offList().includes(keyOf(vault, path))

export function sideMigrateOff(vault: string, path: string) {
  const list = offList()
  const k = keyOf(vault, path)
  if (list.includes(k)) return
  try {
    localStorage.setItem(KEY, JSON.stringify([...list, k]))
  } catch {
    // 记不住：下次打开再问一次
  }
}
