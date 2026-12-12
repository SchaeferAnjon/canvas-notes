import { defineConfig } from '@playwright/test'
// 「软件偶尔闪一下」录屏用的场景（scene.spec.ts）：不在 pnpm test:e2e 里跑，测试机上手动起
export default defineConfig({ testDir: '.', timeout: 60 * 60_000, workers: 1, reporter: [['list']] })
