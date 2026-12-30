import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['scripts/*.{example,questions}.ts'] } })
