import { readFileSync, writeFileSync } from 'node:fs';
import { generateOpenApiJson, OPENAPI_FILE } from '../openapi-doc';

// openapi write → writes packages/api-client/openapi.json; openapi check → fails if that file is out of date.

const mode = process.argv[2];
if (mode === 'write') {
  writeFileSync(OPENAPI_FILE, generateOpenApiJson());
  console.warn(`wrote ${OPENAPI_FILE.pathname}`);
} else if (mode === 'check') {
  let current: string;
  try {
    current = readFileSync(OPENAPI_FILE, 'utf8');
  } catch {
    current = '';
  }
  if (current !== generateOpenApiJson()) {
    console.error('packages/api-client/openapi.json is out of date. Run: pnpm openapi:generate');
    process.exit(1);
  }
  console.warn('openapi.json is up to date');
} else {
  console.error('usage: openapi write | openapi check');
  process.exit(2);
}
