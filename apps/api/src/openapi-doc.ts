import { API_CONTRACT_VERSION, buildRoutes } from './app';
import { buildOpenApi } from './lib/openapi';

/** The committed OpenAPI document; the typed client is generated from it. */
export const OPENAPI_FILE = new URL('../../../packages/api-client/openapi.json', import.meta.url);

// Routes are built with dependencies that are never called: only their metadata is read.
const unused = new Proxy({} as never, {
  get: () => {
    throw new Error('openapi generation must not call route dependencies');
  },
});

export function generateOpenApiJson(): string {
  const routes = buildRoutes({ config: { APP_VERSION: 'n/a' } as never, checks: unused, reference: unused });
  return JSON.stringify(buildOpenApi(routes, API_CONTRACT_VERSION), null, 2) + '\n';
}
