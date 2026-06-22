import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 180_000, // real FHE ops are slow (~11-25s each); keygen ~40s
    hookTimeout: 180_000,
    fileParallelism: false, // avoid parallel 40s keygens / CPU contention
  },
})
