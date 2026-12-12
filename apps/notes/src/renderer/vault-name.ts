/**
 * 库的名字（CN-106）：放在库最外层的东西写库名（canvas-note-test），不写「最外层」这种说法。
 * App 打开库时设一次；位置条、「移到」菜单、「最近」页、提示都从这里拿。
 */
let name = ''
let root = ''

export const vaultName = () => name
/** 库在本机的位置（本机记的东西按库分开用） */
export const vaultRoot = () => root

export function setVaultName(n: string, path = '') {
  name = n
  root = path
}

/** 一个文件夹给人看的写法：最外层是库名 */
export const folderLabel = (folder: string) => folder || name
