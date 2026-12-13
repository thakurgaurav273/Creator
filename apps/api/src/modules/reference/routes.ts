import { ReferenceResponse } from '@grovyn/contracts';
import type { RouteSpec } from '../../lib/routes';
import type { ReferenceService } from './service';

// Public, cacheable: reference data changes only when a seed runs or staff change a list.
export const REFERENCE_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';

export function referenceRoutes(deps: { reference: Pick<ReferenceService, 'get'> }): RouteSpec[] {
  return [
    {
      method: 'get',
      path: '/api/v1/public/reference',
      operationId: 'getPublicReference',
      summary: 'Reference lists for forms and directory filters (categories, locations, languages, …).',
      tags: ['Public'],
      auth: 'public',
      responses: [
        {
          status: 200,
          description: 'Reference lists. Supports If-None-Match (ETag).',
          schema: ReferenceResponse,
          headers: { ETag: { description: 'Weak entity tag of the body' } },
        },
        { status: 304, description: 'Not modified (If-None-Match matched)' },
      ],
      handler: async ({ res }) => {
        res.set('Cache-Control', REFERENCE_CACHE_CONTROL).json(await deps.reference.get());
      },
    },
  ];
}
