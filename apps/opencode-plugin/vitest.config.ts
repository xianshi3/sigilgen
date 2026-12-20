import { defineConfig } from 'vitest/config'

/**
 * The plugin suite runs in node: the plugin server part is pure Node transforms with injected fakes.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
