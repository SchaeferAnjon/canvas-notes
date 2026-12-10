/**
 * 同步时 git 报的英文错（stderr）换成一句中文：说清是地址不对、连不上，还是没有权限（CN-45）。
 * 认不出的照样给原话第一行，前面加一句「同步没成功」。不碰 Electron，单元测试测。
 */
export function syncErrorText(raw: string): string {
  // 联网那一步卡住了（@cn/git 的 net-watch，task-9qvqk）：说是推送还是拉取、为什么，不再一律说「连不上」
  const step = /^git push\b/.test(raw) ? '推送' : /^git fetch\b/.test(raw) ? '拉取' : null
  const stalled = /没有进展：(\d+) 分钟没有传输数据/.exec(raw)
  if (step && stalled) return `${step}失败：网络中断或太慢，${stalled[1]} 分钟未${step === '推送' ? '传出' : '收到'}数据`
  const mute = /没有回音：远程仓库 (\d+) 分钟没有回应/.exec(raw)
  if (step && mute) return `${step}失败：远程仓库 ${mute[1]} 分钟未回应`
  // GitHub 不收单个超过 100 MB 的文件：整包传完才拒，说是哪个文件
  const big = /File (.+?) is ([\d.]+ MB); this exceeds GitHub's file size limit/.exec(raw)
  if (big) return `推送失败：「${big[1]}」${big[2]}，超过 GitHub 单个文件 100 MB 的上限`
  if (step && /hung up unexpectedly|RPC failed|early EOF|Connection reset|stream was not closed cleanly/i.test(raw)) return `${step}失败：连接中途断开`
  const s = raw.replace(/^git \w+ 失败：/, '').trim()
  // @cn/git 自己说的中文（同步停在半路、退回了同步前、库停在变基上、正在同步）：照原话
  if (/^(同步中断|同步过程中|同步途中|库正在|正在同步|HEAD 没指向|HEAD 未指向)/.test(s)) return s.split('\n')[0]!
  if (/does not appear to be a git repository|Repository not found|not a git repository|No such file or directory/i.test(s)) return '这个地址找不到仓库，检查一下远程地址'
  if (/Could not resolve host|unable to access|Connection (refused|timed out)|Network is unreachable|Operation timed out|没有回音/i.test(s)) return '无法连接远程仓库，请检查网络后再点「立即同步」'
  if (/Permission denied|Authentication failed|could not read Username|access denied/i.test(s)) return '远程仓库拒绝读写，请检查登录或 SSH 密钥'
  if (/\[rejected\]|non-fast-forward|failed to push/i.test(s)) return '无法推送，远程有其他设备的新提交，请再点一次「立即同步」先拉取'
  return `同步没成功：${s.split('\n')[0]}`
}

/**
 * 提交时 git 报的错（「现在提交」、AI 改完提交、自动提交）换成一句中文原因，不露 git 的原话和路径。
 * 系统里的 git 可能是中文版，英文、中文两种原话都认；认不出的给第一行，前面写「提交没成功」。
 */
export function commitErrorText(raw: string): string {
  const s = raw.replace(/^git \w+ 失败：/, '').trim()
  if (/Author identity unknown|Please tell me who you are|unable to auto-detect email|empty ident name|作者身份未知|请告诉我您是谁|无法自动探测/i.test(s)) return 'Git 不知道用什么署名提交：请在设置 › Git 和同步中填写「提交署名」'
  if (/index\.lock|Unable to create .*\.lock|another git process|无法创建.*\.lock|另一个? ?git ?进程/i.test(s)) return '库中留有 Git 锁文件（.git/index.lock，多半是上次 Git 未正常退出）：确认没有其他 Git 程序在使用此库，删除该文件后再提交'
  if (/No space left|磁盘空间不足|设备上没有空间/i.test(s)) return '磁盘满了，提交不了：腾出点地方再提交'
  if (/Permission denied|Operation not permitted|权限不够|不允许的操作/i.test(s)) return '库中的 .git 文件夹不可写：请检查此文件夹的权限'
  if (/没有回音/.test(s)) return 'Git 长时间无响应，本次未提交：请再点一次「立即提交」'
  return `提交没成功：${s.split('\n')[0]!.replace(/^(fatal|error|致命错误|错误)[:：]\s*/i, '')}`
}

/**
 * 打开库时建不了 Git 仓库（2026-11-26 收件箱「新 Mac、空文件夹当库」）：以前整窗出错页只写「这一块出错了」，原话里是 git 的英文。
 * 打包好的画布笔记只用安装包里的 git（main/bundled-git.ts），它不见了就照原话说（重新安装）；开发时用这台 Mac 上的 git：
 * 没装苹果的命令行工具时 /usr/bin/git 只是个占位程序，一跑就报 xcrun 的错；
 * 文件夹不让写（只读、系统不给权限）时 git init 报权限。认得出的换成一句说清怎么办，认不出的给原话第一行
 */
export function initErrorText(raw: string): string {
  const s = raw.replace(/^git \w+ 失败：/, '').trim()
  if (/安装包里的 Git 不见了/.test(s)) return s.split('\n')[0]!
  if (/xcrun|active developer path|command line developer tools|xcode-select|DEVELOPER_DIR/i.test(s)) return '本机的 Git 暂不可用：尚未安装 Apple 命令行工具。打开「终端」运行 xcode-select --install，安装后重新打开画布笔记'
  if (/spawn git ENOENT|command not found/i.test(s)) return '本机找不到 Git：打开「终端」运行 xcode-select --install 安装 Apple 命令行工具，安装后重新打开画布笔记'
  if (/Permission denied|Operation not permitted|Read-only file system|权限不够|不允许的操作|只读/i.test(s)) return '这个文件夹画布笔记写不进去（没有权限，或是只读的）：换一个文件夹当库，或在系统设置 › 隐私与安全性 › 文件和文件夹里允许画布笔记'
  return `这个文件夹建不了库：${s.split('\n')[0]!.replace(/^(fatal|error|致命错误|错误)[:：]\s*/i, '')}`
}

/** 底栏那一项写的：推送失败 / 拉取失败 / 同步失败（原因在悬停提示和弹层里） */
export function syncErrorTitle(text: string): string {
  return /^(推送|拉取)失败/.exec(text)?.[0] ?? '同步失败'
}
