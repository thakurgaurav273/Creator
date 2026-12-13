import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';

const capture = () => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { lines, logger: createLogger({ level: 'info', service: 'test', version: '1' }, stream) };
};

describe('logger', () => {
  it('redacts secrets and personal data at the top level and nested', () => {
    const { lines, logger } = capture();
    logger.info(
      {
        email: 'creator@example.com',
        password: 'hunter2',
        user: { phone: '+919999999999', pan: 'ABCDE1234F', gstin: '22ABCDE1234F1Z5' },
        payment: { details: { accountNumber: '1234567890', upiId: 'creator@upi' } },
        token: 'tok_abc',
        keep: 'visible',
      },
      'event'
    );
    const out = lines.join('');
    for (const secret of ['creator@example.com', 'hunter2', '+919999999999', 'ABCDE1234F', '22ABCDE1234F1Z5', '1234567890', 'creator@upi', 'tok_abc']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('visible');
    expect(out).toContain('[redacted]');
  });

  it('writes JSON with level, time, service and version', () => {
    const { lines, logger } = capture();
    logger.warn('hello');
    const rec = JSON.parse(lines[0] ?? '{}');
    expect(rec).toMatchObject({ level: 'warn', service: 'test', version: '1', msg: 'hello' });
    expect(new Date(rec.time).toISOString()).toBe(rec.time);
  });
});
