// 测试调 window.hang()：这个页面的进程死循环
window.hang = () => setTimeout(() => { for (;;) {} }, 50)
