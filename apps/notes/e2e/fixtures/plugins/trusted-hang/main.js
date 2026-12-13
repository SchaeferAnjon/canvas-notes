// 在软件里运行的插件（受信任）主进程那一半：点 ⌘K「卡住主进程」时死循环
module.exports = {
  activate(ctx) {
    ctx.api.commands.onRun((id) => {
      if (id === 'hang') for (;;) {}
    })
  },
}
