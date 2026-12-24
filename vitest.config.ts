import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  // The engine with the test player in it, see games/engine/tester.d.ts.
  define: { TESTER: 'true' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Most tests write runs straight into the database, so nothing of them can be played again. Those about that switch it on.
  test: { env: { FAIR_PLAY: 'off' }, include: ['tests/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
})
