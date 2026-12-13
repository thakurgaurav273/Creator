// Production build: bundles our code and the workspace packages (@grovyn/*, TypeScript sources) into dist/.
// npm dependencies stay external and are installed in the image with `pnpm deploy --prod`.
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies).filter((d) => !d.startsWith('@grovyn/'));

rmSync(new URL('./dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: {
    server: 'src/server.ts',
    worker: 'src/worker.ts',
    'cli/migrate': 'src/cli/migrate.ts',
    'cli/seed-reference': 'src/cli/seed-reference.ts',
    'cli/bootstrap-admin': 'src/cli/bootstrap-admin.ts',
    'cli/rotate-keys': 'src/cli/rotate-keys.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  external,
  logLevel: 'info',
});
