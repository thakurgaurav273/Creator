import { ErrorEnvelope, ERROR_CATALOGUE, OUT_OF_SCOPE_PATHS } from '@grovyn/contracts';
import { z } from 'zod';
import type { HttpMethod, RouteSpec } from './routes';

// OpenAPI 3.1 generated from the zod schemas in @grovyn/contracts (BUILD_SPEC §4). OpenAPI 3.1 uses JSON Schema
// 2020-12, which is zod's native output. Every schema with `.meta({ id })` becomes components.schemas.<id>.

const ref = (id: string) => ({ $ref: `#/components/schemas/${id}` });

function idOf(schema: z.ZodType, where: string): string {
  const id = z.globalRegistry.get(schema)?.id;
  if (typeof id !== 'string') throw new Error(`${where}: response schema needs .meta({ id })`);
  return id;
}

function componentSchemas(): Record<string, unknown> {
  const out = z.toJSONSchema(z.globalRegistry, { uri: (id) => `#/components/schemas/${id}`, io: 'output' });
  const schemas: Record<string, unknown> = {};
  for (const [id, s] of Object.entries(out.schemas)) {
    const copy: Record<string, unknown> = { ...s };
    delete copy.$schema;
    delete copy.$id;
    schemas[id] = copy;
  }
  return schemas;
}

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: ref(idOf(ErrorEnvelope, 'ErrorEnvelope')) } },
});

export function buildOpenApi(routes: RouteSpec[], version: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const responses: Record<string, unknown> = {};
    for (const resp of r.responses) {
      responses[String(resp.status)] = {
        description: resp.description,
        ...(resp.headers ? { headers: Object.fromEntries(Object.entries(resp.headers).map(([k, v]) => [k, { ...v, schema: { type: 'string' } }])) } : {}),
        ...(resp.schema
          ? { content: { 'application/json': { schema: ref(idOf(resp.schema, `${r.method} ${r.path} ${resp.status}`)) } } }
          : {}),
      };
    }
    responses['500'] ??= errorResponse(ERROR_CATALOGUE.INTERNAL_ERROR.message);
    (paths[r.path] ??= {})[r.method] = {
      operationId: r.operationId,
      summary: r.summary,
      tags: r.tags,
      responses,
    };
  }

  const methods: HttpMethod[] = ['get', 'post', 'put', 'patch', 'delete'];
  for (const o of OUT_OF_SCOPE_PATHS) {
    const op = (m: HttpMethod) => ({
      operationId: `outOfScope_${o.path.replace(/[^a-z]+/gi, '_').replace(/^_|_$/g, '')}_${m}`,
      summary: `${o.feature}: out of scope at launch`,
      tags: ['Out of scope'],
      responses: { '501': errorResponse(`${ERROR_CATALOGUE.OUT_OF_SCOPE.message} (code OUT_OF_SCOPE)`) },
    });
    paths[`/api/v1${o.path}`] = Object.fromEntries(methods.map((m) => [m, op(m)]));
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Grovyn API',
      version,
      description:
        'The professional network and business workspace for creators. Errors use the envelope ' +
        '`{ error: { code, message, fields?, requestId } }`; codes are listed in docs/ERRORS.md.',
    },
    servers: [{ url: '/' }],
    paths,
    components: { schemas: componentSchemas() },
  };
}
export type OpenApiDocument = ReturnType<typeof buildOpenApi>;
