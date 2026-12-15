import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// The admin keeps Tailwind v4 only for the base reset imported at the top of src/index.css; every component uses
// the hand-written classes in index.css (no utility classes), so the look is unchanged (ADR-010).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), tailwindcss()],
    // Same-origin API: nginx in deployments, this proxy in development (BUILD_SPEC §13).
    server: {
      port: 5174,
      strictPort: true,
      proxy: { '/api': { target: env.VITE_API_PROXY ?? 'http://localhost:3000', changeOrigin: false } },
    },
    preview: { port: 4174, strictPort: true },
  };
});
