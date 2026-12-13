// Builds the original admin (legacy/admin, with its own node_modules) and the moved admin (apps/admin) into .parity/.
// Nothing is written inside legacy/ except Vite's cache in legacy/admin/node_modules (git-ignored).
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
execSync(`npx vite build --outDir ${root}/.parity/admin-legacy --emptyOutDir`, { cwd: `${root}/legacy/admin`, stdio: 'inherit' });
execSync(`pnpm --filter @grovyn/admin exec vite build --outDir ${root}/.parity/admin-new --emptyOutDir`, { cwd: root, stdio: 'inherit' });
