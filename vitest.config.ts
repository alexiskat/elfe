import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
  publicDir: false, // else Vite refuses to import from public/
  resolve: { alias: { '/core.js': fileURLToPath(new URL('./public/core.js', import.meta.url)) } }, // public/app.js imports it by its URL
});
