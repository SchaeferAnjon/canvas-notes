import type { CnBridgeApi } from '../shared/course-bridge'

declare global {
  interface Window {
    /** 课件桥（task-1n6dq 第二期，main/course-bridge.ts） */
    cnBridge: CnBridgeApi
  }
}

declare module '*/bridge.js?raw' {
  const text: string
  export default text
}
