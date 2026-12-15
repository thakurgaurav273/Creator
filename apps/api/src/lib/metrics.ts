import type { RequestHandler } from 'express';

// Prometheus metrics (BUILD_SPEC §21), hand-rolled so the API takes no new dependency: request counts and a latency
// histogram per route template and status class, process figures, and gauges the server supplies at scrape time
// (queue depth and age, email failures). Labels are route templates, never raw paths, so ids and tokens cannot
// leak into metric names and cardinality stays small. The route is served at /metrics, which the web and admin
// proxies do not forward, so it is reachable only inside the network.

const BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.3, 0.5, 1, 2.5, 5];

interface Series {
  counts: number[]; // one per bucket, cumulative is computed at render
  sum: number;
  total: number;
}

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

export function createMetrics() {
  const series = new Map<string, Series>();
  const started = Date.now();

  const record = (method: string, route: string, status: number, seconds: number) => {
    const key = `${method}\u0000${route}\u0000${Math.floor(status / 100)}xx`;
    let s = series.get(key);
    if (!s) {
      s = { counts: BUCKETS.map(() => 0), sum: 0, total: 0 };
      series.set(key, s);
    }
    const i = BUCKETS.findIndex((b) => seconds <= b);
    if (i >= 0) s.counts[i] = (s.counts[i] ?? 0) + 1;
    s.sum += seconds;
    s.total += 1;
  };

  /** Records every finished request. Mount early, before the routes. */
  const middleware: RequestHandler = (req, res, next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const route = req.route && typeof req.route.path === 'string' ? `${req.baseUrl}${req.route.path}` : 'unmatched';
      record(req.method, route, res.statusCode, Number(process.hrtime.bigint() - t0) / 1e9);
    });
    next();
  };

  /** Prometheus text format. `gauges` are extra named numbers measured at scrape time. */
  const render = (gauges: Record<string, number> = {}): string => {
    const out: string[] = [];
    out.push('# HELP grovyn_http_requests_total Finished HTTP requests.', '# TYPE grovyn_http_requests_total counter');
    for (const [key, s] of series) {
      const [method, route, cls] = key.split('\u0000') as [string, string, string];
      out.push(`grovyn_http_requests_total{method="${method}",route="${esc(route)}",status="${cls}"} ${s.total}`);
    }
    out.push('# HELP grovyn_http_request_duration_seconds Request latency.', '# TYPE grovyn_http_request_duration_seconds histogram');
    for (const [key, s] of series) {
      const [method, route, cls] = key.split('\u0000') as [string, string, string];
      const labels = `method="${method}",route="${esc(route)}",status="${cls}"`;
      let cum = 0;
      BUCKETS.forEach((b, i) => {
        cum += s.counts[i] ?? 0;
        out.push(`grovyn_http_request_duration_seconds_bucket{${labels},le="${b}"} ${cum}`);
      });
      out.push(`grovyn_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${s.total}`);
      out.push(`grovyn_http_request_duration_seconds_sum{${labels}} ${s.sum}`);
      out.push(`grovyn_http_request_duration_seconds_count{${labels}} ${s.total}`);
    }
    const mem = process.memoryUsage();
    out.push(
      '# TYPE grovyn_process_uptime_seconds gauge',
      `grovyn_process_uptime_seconds ${Math.round((Date.now() - started) / 1000)}`,
      '# TYPE grovyn_process_resident_memory_bytes gauge',
      `grovyn_process_resident_memory_bytes ${mem.rss}`,
      '# TYPE grovyn_process_heap_used_bytes gauge',
      `grovyn_process_heap_used_bytes ${mem.heapUsed}`
    );
    for (const [name, value] of Object.entries(gauges)) {
      if (!/^[a-z][a-z0-9_]*$/.test(name) || !Number.isFinite(value)) continue;
      out.push(`# TYPE grovyn_${name} gauge`, `grovyn_${name} ${value}`);
    }
    return out.join('\n') + '\n';
  };

  return { middleware, render, record };
}
export type Metrics = ReturnType<typeof createMetrics>;
