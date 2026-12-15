import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react()],
    // The API is same-origin in every environment: nginx in deployments, this proxy in development (BUILD_SPEC §13).
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: env.VITE_API_PROXY ?? 'http://localhost:3000', changeOrigin: false } },
    },
    preview: { port: 4173, strictPort: true },
  };
});
