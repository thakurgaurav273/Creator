import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The admin keeps Tailwind v4 only for the base reset imported at the top of src/index.css; every component uses
// the hand-written classes in index.css (no utility classes), so the look is unchanged (ADR-010).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5174, strictPort: true },
  preview: { port: 4174, strictPort: true },
});
