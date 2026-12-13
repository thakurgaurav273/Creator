import { readFileSync } from 'node:fs';
import { Validator } from '@seriousme/openapi-schema-validator';
import { describe, expect, it } from 'vitest';
import { generateOpenApiJson, OPENAPI_FILE } from '../openapi-doc';

describe('OpenAPI document', () => {
  it('is a valid OpenAPI 3.1 document', async () => {
    const v = new Validator();
    const res = await v.validate(JSON.parse(generateOpenApiJson()));
    expect(res.errors ?? []).toEqual([]);
    expect(res.valid).toBe(true);
    expect(v.version).toBe('3.1');
  });

  it('the committed packages/api-client/openapi.json is up to date (run `pnpm openapi:generate`)', () => {
    expect(readFileSync(OPENAPI_FILE, 'utf8')).toBe(generateOpenApiJson());
  });

  it('every $ref resolves to a component schema', () => {
    const text = generateOpenApiJson();
    const doc = JSON.parse(text) as { components: { schemas: Record<string, unknown> } };
    const refs = [...text.matchAll(/"\$ref": "#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1] as string);
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(doc.components.schemas, r).toHaveProperty(r);
  });

  it('never uses the word "verified"', () => {
    expect(generateOpenApiJson().toLowerCase()).not.toContain('verified');
  });
});
