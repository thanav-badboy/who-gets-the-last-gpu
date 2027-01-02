import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Nemotron is offered only if this build's environment has both settings. The values stay out of the page. */
const nemotron = process.env.NEMOTRON_ENABLED === 'true' && !!process.env.NVIDIA_API_KEY?.trim();

export default defineConfig({
  define: { __NEMOTRON_CONFIGURED__: JSON.stringify(nemotron) },
  plugins: [react()],
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
});
