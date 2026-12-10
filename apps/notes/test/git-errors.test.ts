import { describe, expect, it } from 'vitest'
import { commitErrorText, initErrorText, syncErrorText, syncErrorTitle } from '../src/shared/git-errors'

describe('同步出错说中文（CN-45）', () => {
  it('地址不对、连不上、没权限、推不上去各说一句；认不出的给第一行原话', () => {
    expect(syncErrorText("git fetch 失败：fatal: '/tmp/nope.git' does not appear to be a git repository\nfatal: Could not read from remote repository.")).toBe('这个地址找不到仓库，检查一下远程地址')
    expect(syncErrorText('git fetch 失败：ERROR: Repository not found.')).toBe('这个地址找不到仓库，检查一下远程地址')
    expect(syncErrorText("git fetch 失败：fatal: unable to access 'https://x/': Could not resolve host: x")).toBe('无法连接远程仓库，请检查网络后再点「立即同步」')
    expect(syncErrorText('git fetch 失败：git@github.com: Permission denied (publickey).')).toBe('远程仓库拒绝读写，请检查登录或 SSH 密钥')
    expect(syncErrorText('git push 失败：! [rejected] main -> main (fetch first)')).toBe('无法推送，远程有其他设备的新提交，请再点一次「立即同步」先拉取')
    expect(syncErrorText('git fetch 失败：something odd\nsecond line')).toBe('同步没成功：something odd')
    // @cn/git 自己的中文（task-c4nmt）：照原话第一行，不再套「同步没成功」、不被里面的 git 原话带偏
    expect(syncErrorText('同步中断，无法恢复到同步前：Permission denied\nx')).toBe('同步中断，无法恢复到同步前：Permission denied')
    expect(syncErrorText('同步过程中分支已切换（原为 main）：本次未推送')).toBe('同步过程中分支已切换（原为 main）：本次未推送')
    expect(syncErrorText('git push 没有回音：180 秒没有进展')).toBe('无法连接远程仓库，请检查网络后再点「立即同步」')
  })

  it('联网那一步卡住（task-9qvqk）：说是推送还是拉取、为什么；GitHub 拒收大文件说是哪个', () => {
    expect(syncErrorText('git push 没有进展：3 分钟没有传输数据')).toBe('推送失败：网络中断或太慢，3 分钟未传出数据')
    expect(syncErrorText('git fetch 没有进展：3 分钟没有传输数据')).toBe('拉取失败：网络中断或太慢，3 分钟未收到数据')
    expect(syncErrorText('git push 没有回音：远程仓库 10 分钟没有回应')).toBe('推送失败：远程仓库 10 分钟未回应')
    expect(
      syncErrorText(
        "git push 失败：remote: error: Trace: 1f2e\nremote: error: See https://gh.io/lfs for more information.\nremote: error: File 附件/录屏.mp4 is 120.00 MB; this exceeds GitHub's file size limit of 100.00 MB\nremote: error: GH001: Large files detected.",
      ),
    ).toBe('推送失败：「附件/录屏.mp4」120.00 MB，超过 GitHub 单个文件 100 MB 的上限')
    expect(syncErrorText('git push 失败：error: RPC failed; HTTP 500 curl 22\nfatal: the remote end hung up unexpectedly')).toBe('推送失败：连接中途断开')
    for (const [text, title] of [
      ['推送失败：网络中断或太慢，3 分钟未传出数据', '推送失败'],
      ['拉取失败：远程仓库 10 分钟未回应', '拉取失败'],
      ['无法连接远程仓库，请检查网络后再点「立即同步」', '同步失败'],
    ])
      expect(syncErrorTitle(text)).toBe(title)
    expect(syncErrorText('库正在变基（rebase，非画布笔记发起）：请在终端完成或放弃（git rebase --continue 或 --abort）后再提交')).toMatch(/^库正在变基/)
  })
})

describe('提交出错说中文（第 4 轮：立即提交、AI 保存为卡片）', () => {
  it('没有署名（英文、中文两种 git）：说去哪填署名，不露 git 的原话', () => {
    const zh = 'git commit 失败：作者身份未知\n\n*** 请告诉我您是谁。\n\n运行\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"'
    const en = 'git commit 失败：Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\nfatal: unable to auto-detect email address'
    for (const raw of [zh, en]) {
      const t = commitErrorText(raw)
      expect(t).toBe('Git 不知道用什么署名提交：请在设置 › Git 和同步中填写「提交署名」')
      expect(t).not.toMatch(/git config|you@example/)
    }
  })

  it('锁一直不放：说是锁文件、怎么办，不带完整路径', () => {
    const zh = "git add 失败：致命错误：无法创建 '/Users/runner/笔记库/.git/index.lock'：File exists。\n\n另一 git 进程似乎正在此仓库中运行"
    const en = "git add 失败：fatal: Unable to create '/Users/runner/notes/.git/index.lock': File exists.\n\nAnother git process seems to be running"
    for (const raw of [zh, en]) {
      const t = commitErrorText(raw)
      expect(t).toContain('.git/index.lock')
      expect(t).toContain('删除该文件后再提交')
      expect(t).not.toContain('/Users/')
    }
  })

  it('认不出的：「提交没成功」加第一行', () => {
    expect(commitErrorText('git commit 失败：fatal: something odd\nmore')).toBe('提交没成功：something odd')
  })
})

it('打开库时建不了 Git 仓库：没装命令行工具、找不到 git、文件夹不让写，各说一句怎么办（2026-11-26 收件箱）', () => {
  // 真没装时 /usr/bin/git 的原话；DEVELOPER_DIR 指错时的原话
  expect(initErrorText('git init 失败：xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun')).toContain('xcode-select --install')
  expect(initErrorText('git init 失败：xcrun: error: missing DEVELOPER_DIR path: /nonexistent/developer')).toContain('尚未安装 Apple 命令行工具')
  expect(initErrorText('spawn git ENOENT')).toContain('找不到 Git')
  expect(initErrorText("git init 失败：/private/tmp/x/.git: Permission denied")).toContain('写不进去')
  expect(initErrorText('git init 失败：fatal: cannot mkdir /Volumes/x/.git: Read-only file system')).toContain('写不进去')
  expect(initErrorText('git init 失败：fatal: 奇怪的错\n第二行')).toBe('这个文件夹建不了库：奇怪的错')
})

it('安装包里的 git 不见了：照 @cn/git 的原话说重新安装，不当成「命令行工具没装」', () => {
  expect(initErrorText('安装包里的 Git 不见了：重新安装画布笔记')).toBe('安装包里的 Git 不见了：重新安装画布笔记')
})
