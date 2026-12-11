import { configDefaults, defineConfig } from 'vitest/config'

const wantsProof = process.argv.some((a) => a.includes('.proof.test.'))

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./src/db/test-setup.ts'],
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs', 'test/**/*.test.ts'],
    exclude: wantsProof ? configDefaults.exclude : [...configDefaults.exclude, 'src/**/*.proof.test.ts'],
  },
})
