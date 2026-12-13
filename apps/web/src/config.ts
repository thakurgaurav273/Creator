import { createTransport } from '@grovyn/api-client';

/**
 * The dev-only demo adapter. `import.meta.env.DEV` is replaced by `false` in production builds. Each dynamic
 * import of a demo module also checks `import.meta.env.DEV` inline so the bundler drops it; vite.config.ts also
 * refuses to build with VITE_DEMO_MODE=true.
 */
export const DEMO_MODE: boolean = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true';

/** API base path, e.g. '/api/v1'. Empty until the API exists (P1); forms then say honestly that nothing was sent. */
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? '';
export const api = createTransport({ baseUrl: API_BASE });

/** The clock used for "today" in the UI. Fixed at boot, like the legacy pages. */
export const BOOT_TIME = new Date();
