import { API_CONTRACT_VERSION, buildRoutes, type Services } from './app';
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
  const services: Services = { emailEvents: unused, applications: unused, auth: unused, staff: unused, adminApplications: unused,
    admission: unused,
    profiles: unused,
    presence: unused,
    media: unused,
    public: unused,
    adminProfiles: unused,
    workspace: unused,
    money: unused,
    network: unused,
    flags: unused,
    notifications: unused,
    leads: unused,
    account: unused,
    privacy: unused,
    opportunities: unused,
    adminOps: unused,
  };
  const routes = buildRoutes({ config: { APP_VERSION: 'n/a', COOKIE_SECURE: true }, checks: unused, reference: unused, services });
  return JSON.stringify(buildOpenApi(routes, API_CONTRACT_VERSION), null, 2) + '\n';
}
