import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  // The demo adapter is dev-only (BUILD_SPEC §0B). Refuse to build a bundle with it switched on.
  if (command === 'build' && env.VITE_DEMO_MODE === 'true') {
    throw new Error('VITE_DEMO_MODE=true is not allowed in a build. The demo adapter only runs on the dev server.');
  }
  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
  };
});
