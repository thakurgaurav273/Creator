import { ErrorEnvelope, ERROR_CATALOGUE, OUT_OF_SCOPE_PATHS } from '@grovyn/contracts';
import { z } from 'zod';
import type { HttpMethod, RouteSpec } from './routes';

// OpenAPI 3.1 generated from the zod schemas in @grovyn/contracts (BUILD_SPEC §4). OpenAPI 3.1 uses JSON Schema
// 2020-12, which is zod's native output. Response schemas are converted as output types and request schemas as
// input types; each schema with `.meta({ id })` becomes components.schemas.<id>.

const ref = (id: string) => ({ $ref: `#/components/schemas/${id}` });
const URI = (id: string) => `#/components/schemas/${id}`;

function idOf(schema: z.ZodType, where: string): string {
  const id = z.globalRegistry.get(schema)?.id;
  if (typeof id !== 'string') throw new Error(`${where}: schema needs .meta({ id })`);
  return id;
}

function convert(reg: z.core.$ZodRegistry<{ id: string }>, io: 'input' | 'output'): Record<string, unknown> {
  const out = z.toJSONSchema(reg, { uri: URI, io });
  const schemas: Record<string, unknown> = {};
  for (const [id, s] of Object.entries(out.schemas)) {
    const copy: Record<string, unknown> = { ...s };
    delete copy.$schema;
    delete copy.$id;
    schemas[id] = copy;
  }
  return schemas;
}

/**
 * Every schema registered with `.meta({ id })`. zod 4 keeps an id → schema map on globalRegistry (`_idmap`, not part
 * of its typed API); the "every $ref resolves" test fails if a zod upgrade changes that.
 */
function globalNamed(): [z.ZodType, { id: string }][] {
  const reg = z.globalRegistry as unknown as { _idmap?: Map<string, z.ZodType> };
  if (!(reg._idmap instanceof Map)) throw new Error('zod globalRegistry._idmap is missing; update lib/openapi.ts');
  return [...reg._idmap].map(([id, schema]) => [schema, { id }]);
}

const UNSAFE: ReadonlySet<HttpMethod> = new Set(['post', 'put', 'patch', 'delete']);

export function buildOpenApi(routes: RouteSpec[], version: string) {
  const outputs = z.registry<{ id: string }>();
  const inputs = z.registry<{ id: string }>();
  const add = (reg: typeof outputs, schema: z.ZodType, where: string) => {
    const id = idOf(schema, where);
    if (!reg.has(schema)) reg.add(schema, { id });
    return id;
  };
  const errorId = add(outputs, ErrorEnvelope, 'ErrorEnvelope');
  const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ref(errorId) } } });

  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of routes) {
    const where = `${r.method.toUpperCase()} ${r.path}`;
    const responses: Record<string, unknown> = {};
    for (const resp of r.responses) {
      responses[String(resp.status)] = {
        description: resp.description,
        ...(resp.headers
          ? { headers: Object.fromEntries(Object.entries(resp.headers).map(([k, v]) => [k, { ...v, schema: { type: 'string' } }])) }
          : {}),
        ...(resp.schema ? { content: { 'application/json': { schema: ref(add(outputs, resp.schema, `${where} ${resp.status}`)) } } } : {}),
      };
    }
    responses['500'] ??= errorResponse(ERROR_CATALOGUE.INTERNAL_ERROR.message);
    if (UNSAFE.has(r.method)) responses['403'] ??= errorResponse('CSRF_FAILED: missing or wrong X-CSRF-Token');

    const parameters: Record<string, unknown>[] = [];
    for (const m of r.path.matchAll(/\{(\w+)\}/g))
      parameters.push({ name: m[1], in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
    if (r.query) {
      const js = z.toJSONSchema(r.query, { io: 'input' }) as { properties?: Record<string, unknown>; required?: string[] };
      for (const [name, schema] of Object.entries(js.properties ?? {}))
        parameters.push({ name, in: 'query', required: (js.required ?? []).includes(name), schema });
    }
    if (UNSAFE.has(r.method))
      parameters.push({
        name: 'X-CSRF-Token',
        in: 'header',
        required: true,
        description: 'Value from GET /api/v1/auth/csrf (also set as the grovyn_csrf cookie).',
        schema: { type: 'string' },
      });
    if (r.idempotencyKey)
      parameters.push({
        name: 'Idempotency-Key',
        in: 'header',
        required: r.idempotencyKey === 'required',
        description: 'Same key + same body replays the first response; same key + different body is 409.',
        schema: { type: 'string', pattern: '^[A-Za-z0-9-]{8,100}$' },
      });

    (paths[r.path] ??= {})[r.method] = {
      operationId: r.operationId,
      summary: r.summary,
      tags: r.tags,
      ...(parameters.length ? { parameters } : {}),
      ...(r.body && !idOf(r.body, `${where} body`).endsWith('Request')
        ? (() => {
            throw new Error(`${where}: request body schema ids must end with "Request"`);
          })()
        : {}),
      ...(r.body
        ? { requestBody: { required: true, content: { 'application/json': { schema: ref(add(inputs, r.body, `${where} body`)) } } } }
        : {}),
      ...(r.auth === 'creator' ? { security: [{ creatorSession: [] }] } : {}),
      ...(r.auth === 'staff' || r.auth === 'staffPending' ? { security: [{ staffSession: [] }] } : {}),
      ...(r.permission ? { 'x-grovyn-permission': r.permission } : {}),
      ...(r.stepUp ? { 'x-grovyn-step-up': true } : {}),
      ...(r.auth === 'staffPending' ? { 'x-grovyn-mfa': 'not required (second-factor endpoints)' } : {}),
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

  // Schemas nested inside responses (e.g. ReferenceOption) must be in the same registry, or zod emits
  // unresolvable "__shared" references. Request schemas are named "…Request" (checked above); every other
  // named schema is converted as an output.
  for (const [schema, meta] of globalNamed())
    if (!meta.id.endsWith('Request') && !outputs.has(schema)) outputs.add(schema, { id: meta.id });

  const outSchemas = convert(outputs, 'output');
  const inSchemas = convert(inputs, 'input');
  for (const id of Object.keys(inSchemas))
    if (id in outSchemas) throw new Error(`schema ${id} is used as both a request and a response; give each its own id`);

  return {
    openapi: '3.1.0',
    info: {
      title: 'Grovyn API',
      version,
      description:
        'The professional network and business workspace for creators. Errors use the envelope ' +
        '`{ error: { code, message, fields?, details?, requestId } }`; codes are listed in docs/ERRORS.md. ' +
        'Every POST/PUT/PATCH/DELETE needs the X-CSRF-Token header (GET /api/v1/auth/csrf).',
    },
    servers: [{ url: '/' }],
    paths,
    components: {
      schemas: Object.fromEntries(Object.entries({ ...outSchemas, ...inSchemas }).sort(([a], [b]) => a.localeCompare(b))),
      securitySchemes: {
        creatorSession: { type: 'apiKey', in: 'cookie', name: 'grovyn_session', description: 'Creator session (httpOnly, SameSite=Lax)' },
        staffSession: {
          type: 'apiKey',
          in: 'cookie',
          name: 'grovyn_admin_session',
          description: 'Staff session (httpOnly, SameSite=Strict, path /api/v1/admin); MFA required except on second-factor endpoints',
        },
      },
    },
  };
}
export type OpenApiDocument = ReturnType<typeof buildOpenApi>;
