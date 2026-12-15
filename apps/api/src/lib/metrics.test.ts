import { describe, expect, it } from 'vitest';
import { createMetrics } from './metrics';

describe('metrics', () => {
  it('counts requests per route template and status class, with a cumulative histogram', () => {
    const m = createMetrics();
    m.record('GET', '/api/v1/me/today', 200, 0.02);
    m.record('GET', '/api/v1/me/today', 200, 0.4);
    m.record('GET', '/api/v1/me/today', 503, 0.001);
    const text = m.render();
    expect(text).toContain('grovyn_http_requests_total{method="GET",route="/api/v1/me/today",status="2xx"} 2');
    expect(text).toContain('grovyn_http_requests_total{method="GET",route="/api/v1/me/today",status="5xx"} 1');
    expect(text).toContain('grovyn_http_request_duration_seconds_bucket{method="GET",route="/api/v1/me/today",status="2xx",le="0.025"} 1');
    expect(text).toContain('grovyn_http_request_duration_seconds_bucket{method="GET",route="/api/v1/me/today",status="2xx",le="0.5"} 2');
    expect(text).toContain('grovyn_http_request_duration_seconds_count{method="GET",route="/api/v1/me/today",status="2xx"} 2');
  });

  it('renders supplied gauges and skips unsafe names or non-numbers', () => {
    const text = createMetrics().render({ jobs_oldest_queued_seconds: 12, 'bad name': 1, nan: Number.NaN });
    expect(text).toContain('grovyn_jobs_oldest_queued_seconds 12');
    expect(text).not.toContain('bad name');
    expect(text).not.toContain('grovyn_nan');
  });

  it('escapes label values', () => {
    const m = createMetrics();
    m.record('GET', 'a"b\\c', 200, 0.01);
    expect(m.render()).toContain('route="a\\"b\\\\c"');
  });
});
