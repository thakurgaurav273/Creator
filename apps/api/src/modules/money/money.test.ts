import {
  balanceAfterPayments,
  csvCell,
  defaultGstType,
  defaultPaymentTds,
  displayStatus,
  expectedTds,
  formatIsoDate,
  formatPaise,
  fyRange,
  indianFy,
  invoiceNumber,
  invoiceTotals,
  percentOf,
  reminderText,
  roundDiv,
  statusAfterPayments,
  uninvoicedPaise,
  upiLink,
} from '@grovyn/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// Money rules (packages/contracts/src/money-rules.ts): the arithmetic the server trusts and the UI mirrors.

const line = fc.record({
  quantity: fc.integer({ min: 1, max: 1000 }),
  unitPricePaise: fc.integer({ min: 0, max: 100_000_000 }),
});
const lines = fc.array(line, { minLength: 1, maxLength: 10 });
const rateBp = fc.integer({ min: 1, max: 2800 });

describe('roundDiv and percentOf', () => {
  it('rounds half up', () => {
    expect(roundDiv(5, 10)).toBe(1);
    expect(roundDiv(4, 10)).toBe(0);
    expect(roundDiv(15, 10)).toBe(2);
    expect(percentOf(100_000_00, 50)).toBe(50_000_00);
    expect(percentOf(33_333, 50)).toBe(16_667);
  });
  it('is within half a unit of the exact quotient', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e12 }), fc.integer({ min: 1, max: 1e6 }), (n, d) => {
        const r = roundDiv(n, d);
        expect(Math.abs(r * d - n) * 2).toBeLessThanOrEqual(d);
      })
    );
  });
  it('rejects negatives and zero divisors', () => {
    expect(() => roundDiv(-1, 2)).toThrow(RangeError);
    expect(() => roundDiv(1, 0)).toThrow(RangeError);
  });
});

describe('Indian financial year and numbering', () => {
  it('splits on 31 March / 1 April', () => {
    expect(indianFy('2027-03-31')).toBe('2026-27');
    expect(indianFy('2027-04-01')).toBe('2027-28');
    expect(indianFy('2026-12-14')).toBe('2026-27');
    expect(indianFy('2099-06-01')).toBe('2099-00');
    expect(fyRange('2026-27')).toEqual({ from: '2026-04-01', to: '2027-03-31' });
  });
  it('every date lies inside the range of its own financial year', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('2000-01-01'), max: new Date('2098-12-31'), noInvalidDate: true }), (d) => {
        const iso = d.toISOString().slice(0, 10);
        const r = fyRange(indianFy(iso));
        expect(iso >= r.from && iso <= r.to).toBe(true);
      })
    );
  });
  it('numbers invoices with at least four digits', () => {
    expect(invoiceNumber('INV-', '2026-27', 1)).toBe('INV-2026-27/0001');
    expect(invoiceNumber('GV', '2026-27', 12345)).toBe('GV2026-27/12345');
  });
});

describe('GST', () => {
  it('chooses the default split', () => {
    expect(defaultGstType('27', '27', 1800)).toBe('CGST_SGST');
    expect(defaultGstType('27', '29', 1800)).toBe('IGST');
    expect(defaultGstType(null, '29', 1800)).toBe('CGST_SGST');
    expect(defaultGstType('27', '29', 0)).toBe('NONE');
  });
  it('CGST and SGST are equal halves and the total adds up', () => {
    fc.assert(
      fc.property(lines, rateBp, (ls, bp) => {
        const t = invoiceTotals(ls, bp, 'CGST_SGST');
        expect(t.cgstPaise).toBe(t.sgstPaise);
        expect(t.igstPaise).toBe(0);
        expect(t.totalPaise).toBe(t.subtotalPaise + t.cgstPaise + t.sgstPaise);
        // Within one paisa of the exact tax.
        expect(Math.abs(t.cgstPaise + t.sgstPaise - (t.subtotalPaise * bp) / 10_000)).toBeLessThanOrEqual(1);
      })
    );
  });
  it('IGST is the full rate; NONE or 0% has no tax', () => {
    fc.assert(
      fc.property(lines, rateBp, (ls, bp) => {
        const i = invoiceTotals(ls, bp, 'IGST');
        expect(i.totalPaise).toBe(i.subtotalPaise + i.igstPaise);
        expect(i.cgstPaise + i.sgstPaise).toBe(0);
        const n = invoiceTotals(ls, bp, 'NONE');
        expect(n).toMatchObject({ gstRateBp: 0, gstType: 'NONE', totalPaise: n.subtotalPaise });
        expect(invoiceTotals(ls, 0, 'IGST').gstType).toBe('NONE');
      })
    );
  });
  it('matches a worked example (₹1,00,000 at 18%)', () => {
    const t = invoiceTotals([{ quantity: 1, unitPricePaise: 100_000_00 }], 1800, 'CGST_SGST');
    expect(t).toMatchObject({
      subtotalPaise: 100_000_00,
      cgstPaise: 9_000_00,
      sgstPaise: 9_000_00,
      totalPaise: 118_000_00,
    });
  });
});

describe('payments, balance and status', () => {
  it('balance is total minus money received and TDS', () => {
    expect(balanceAfterPayments(118_000_00, [{ amountPaise: 50_000_00, tdsDeductedPaise: 1_000_00 }])).toBe(67_000_00);
  });
  it('status follows the balance', () => {
    expect(statusAfterPayments(100, [])).toBe('ISSUED');
    expect(statusAfterPayments(100, [{ amountPaise: 40, tdsDeductedPaise: 0 }])).toBe('PARTIALLY_PAID');
    expect(statusAfterPayments(100, [{ amountPaise: 90, tdsDeductedPaise: 10 }])).toBe('PAID');
  });
  it('overdue is derived from the due date and balance', () => {
    expect(displayStatus('ISSUED', '2026-12-13', 100, '2026-12-14')).toBe('OVERDUE');
    expect(displayStatus('ISSUED', '2026-12-14', 100, '2026-12-14')).toBe('DUE');
    expect(displayStatus('PARTIALLY_PAID', '2026-12-20', 100, '2026-12-14')).toBe('PART_PAID');
    expect(displayStatus('PAID', '2026-12-01', 0, '2026-12-14')).toBe('PAID');
    expect(displayStatus('DRAFT', '2026-12-01', 100, '2026-12-14')).toBe('DRAFT');
    expect(displayStatus('VOID', '2026-12-01', 100, '2026-12-14')).toBe('VOID');
  });
  it('default TDS is what is still expected, and never pushes past the balance', () => {
    expect(expectedTds(100_000_00, 1000)).toBe(10_000_00);
    expect(expectedTds(100_000_00, 0)).toBe(0);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 1e9 }),
        fc.integer({ min: 0, max: 1e10 }),
        fc.integer({ min: 0, max: 1e10 }),
        (expected, soFar, balance, amount) => {
          fc.pre(amount <= balance);
          const t = defaultPaymentTds(expected, soFar, balance, amount);
          expect(t).toBeGreaterThanOrEqual(0);
          expect(amount + t).toBeLessThanOrEqual(balance);
          expect(t).toBeLessThanOrEqual(Math.max(0, expected - soFar));
        }
      )
    );
  });
  it('uninvoiced is never negative and zero when cancelled', () => {
    expect(uninvoicedPaise(100, 30, false)).toBe(70);
    expect(uninvoicedPaise(100, 130, false)).toBe(0);
    expect(uninvoicedPaise(100, 0, true)).toBe(0);
  });
});

describe('text', () => {
  it('formats rupees with Indian grouping', () => {
    expect(formatPaise(0)).toBe('₹0');
    expect(formatPaise(12_500_00)).toBe('₹12,500');
    expect(formatPaise(1_23_45_678_50)).toBe('₹1,23,45,678.50');
    expect(formatPaise(-5_05)).toBe('-₹5.05');
    expect(formatIsoDate('2026-12-04')).toBe('4 Dec 2026');
  });
  it('writes the reminder the creator sends themself', () => {
    const t = reminderText({
      client: 'Nykaa',
      number: 'INV-2026-27/0001',
      balancePaise: 59_000_00,
      dueDate: '2026-12-10',
      overdue: true,
      upiId: 'me@okaxis',
    });
    expect(t).toBe(
      'Hi Nykaa team, a gentle reminder that invoice INV-2026-27/0001 for ₹59,000 was due on 10 Dec 2026. You can pay by UPI to me@okaxis. Please let me know if you need anything. Thank you!'
    );
    expect(
      reminderText({ client: 'X', number: 'N', balancePaise: 100, dueDate: '2026-12-20', overdue: false, upiId: null })
    ).not.toContain('UPI');
  });
  it('builds a UPI link with the balance', () => {
    expect(upiLink({ upiId: 'me@okaxis', payeeName: 'Riya S', amountPaise: 59_000_50, number: 'INV/1' })).toBe(
      'upi://pay?pa=me%40okaxis&pn=Riya%20S&am=59000.50&cu=INR&tn=Invoice%20INV%2F1'
    );
  });
  it('neutralises CSV formula injection and quotes when needed', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('@a')).toBe("'@a");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    fc.assert(
      fc.property(fc.string(), (s) => {
        const c = csvCell(s);
        const inner = c.startsWith('"') ? c.slice(1, -1).replace(/""/g, '"') : c;
        expect(/^[=+\-@\t\r]/.test(inner)).toBe(false);
      })
    );
  });
});
