import { formatIsoDate, formatPaise, PAYMENT_METHOD_LABELS, upiLink, type MONEY_HELP } from '@grovyn/contracts';
import qrcode from 'qrcode-generator';
import { decrypt, type KeyRing } from '../../lib/crypto';
import type { loadInvoice } from './invoice-core';

// Invoice print view (WS invView L1237, §8 GET /me/invoices/:id/print). The creator's own document: it shows their
// PAN, GSTIN and bank details so the client can pay, and is only served to the creator's session (never cached,
// never indexed). "Download PDF" is the browser's print. Every value is escaped; the page runs no script.

type Invoice = Awaited<ReturnType<typeof loadInvoice>>;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;

/** Same library and settings as the legacy invoice: qrcode-generator, type 0, level M, cell 4, margin 2. */
function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr
    .createSvgTag({ cellSize: 4, margin: 2, scalable: true })
    .replace('<svg ', '<svg role="img" aria-label="UPI QR code" ');
}

export function renderInvoiceHtml(v: {
  invoice: Invoice;
  creator: {
    display_name: string;
    full_name: string | null;
    business_name: string | null;
    billing_address: string | null;
    city: string | null;
    pan_encrypted: string | null;
    gstin_encrypted: string | null;
  };
  payment: {
    upi_id: string | null;
    account_holder: string | null;
    bank_name: string | null;
    account_number_encrypted: string | null;
    ifsc: string | null;
  } | null;
  ring: KeyRing;
  help: typeof MONEY_HELP;
}): string {
  const i = v.invoice;
  const me = v.creator;
  const sellerName = me.business_name || me.full_name || me.display_name;
  const pan = me.pan_encrypted ? decrypt(v.ring, me.pan_encrypted) : null;
  const gstin = me.gstin_encrypted ? decrypt(v.ring, me.gstin_encrypted) : null;
  const account = v.payment?.account_number_encrypted ? decrypt(v.ring, v.payment.account_number_encrypted) : null;
  const payee = v.payment?.account_holder || sellerName;
  const row = (label: string, amount: string, strong = false) =>
    `<tr${strong ? ' class="strong"' : ''}><td>${esc(label)}</td><td class="num">${esc(amount)}</td></tr>`;

  const taxRows =
    i.gstType === 'CGST_SGST'
      ? row(`CGST ${pct(i.gstRateBp / 2)}`, formatPaise(i.cgstPaise)) +
        row(`SGST ${pct(i.gstRateBp / 2)}`, formatPaise(i.sgstPaise))
      : i.gstType === 'IGST'
        ? row(`IGST ${pct(i.gstRateBp)}`, formatPaise(i.igstPaise))
        : '';
  const paymentRows = i.payments
    .map(
      (p) =>
        row(
          `Received ${formatIsoDate(p.receivedOn)} (${PAYMENT_METHOD_LABELS[p.method]})`,
          '−' + formatPaise(p.amountPaise)
        ) + (p.tdsDeductedPaise ? row('TDS deducted by client', '−' + formatPaise(p.tdsDeductedPaise)) : '')
    )
    .join('');
  const lines = i.lines
    .map(
      (l) =>
        `<tr><td>${esc(l.description)}</td><td class="num">${l.quantity}</td><td class="num">${esc(formatPaise(l.unitPricePaise))}</td>` +
        `<td class="num">${esc(formatPaise(l.amountPaise))}</td></tr>`
    )
    .join('');

  const canPay = i.status !== 'DRAFT' && i.status !== 'VOID' && i.balancePaise > 0;
  const upi =
    canPay && v.payment?.upi_id
      ? (() => {
          const link = upiLink({
            upiId: v.payment.upi_id,
            payeeName: payee,
            amountPaise: i.balancePaise,
            number: i.number as string,
          });
          return (
            `<div class="qr">${qrSvg(link)}</div><p>UPI ID: <b>${esc(v.payment.upi_id)}</b><br>` +
            `<a href="${esc(link)}">Pay on this phone</a></p>`
          );
        })()
      : '';
  const bank =
    account && v.payment
      ? `<p>Bank transfer<br>${esc(v.payment.account_holder ?? sellerName)}<br>${esc(v.payment.bank_name ?? '')}<br>` +
        `Account ${esc(account)}<br>IFSC ${esc(v.payment.ifsc ?? '')}</p>`
      : '';
  const banner =
    i.status === 'DRAFT'
      ? '<p class="banner">Draft: not issued yet, so it has no invoice number.</p>'
      : i.status === 'VOID'
        ? `<p class="banner">Void: ${esc(i.voidReason ?? '')}</p>`
        : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(i.number ? `Invoice ${i.number}` : 'Draft invoice')}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#16130E;max-width:760px;margin:24px auto;padding:0 16px;font-size:14px;line-height:1.45}
h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{padding:6px 4px;border-bottom:1px solid #e5e1d8;text-align:left}
.num{text-align:right;white-space:nowrap}.strong td{font-weight:bold}.mut{color:#6b6559;font-size:12px}.grid{display:flex;gap:24px;justify-content:space-between;flex-wrap:wrap}
.banner{background:#fff4d6;padding:8px 12px;border-radius:6px}.qr svg{width:160px;height:160px}.pay{display:flex;gap:20px;flex-wrap:wrap;align-items:flex-start}
@media print{.noprint{display:none}body{margin:0}}
</style></head><body>
${banner}
<div class="grid"><div><h1>${esc(sellerName)}</h1>
<p>${esc([me.display_name !== sellerName ? me.display_name : null, me.city].filter(Boolean).join(' · '))}${me.billing_address ? '<br>' + esc(me.billing_address).replace(/\n/g, '<br>') : ''}
${pan ? `<br>PAN ${esc(pan)}` : ''}${gstin ? `<br>GSTIN ${esc(gstin)}` : ''}</p></div>
<div class="num"><h1>INVOICE</h1><p>${i.number ? esc(i.number) + '<br>' : ''}${i.issueDate ? 'Issued ' + esc(formatIsoDate(i.issueDate)) + '<br>' : ''}Due ${esc(formatIsoDate(i.dueDate))}</p></div></div>
<p><b>Bill to</b><br>${esc(i.client.name)}${i.clientAddress ? '<br>' + esc(i.clientAddress).replace(/\n/g, '<br>') : ''}${i.clientGstin ? '<br>GSTIN ' + esc(i.clientGstin) : ''}</p>
<table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>${lines}</tbody></table>
<table><tbody>
${row('Amount before GST', formatPaise(i.subtotalPaise))}${taxRows}${row('Invoice total', formatPaise(i.totalPaise), true)}${paymentRows}${row('Balance due', formatPaise(i.balancePaise), true)}
</tbody></table>
${i.tdsRateBp ? `<p class="mut">The client may deduct TDS of ${esc(formatPaise(i.expectedTdsPaise))} (${pct(i.tdsRateBp)}${i.tdsSection ? ', section ' + esc(i.tdsSection) : ''}) and pay the rest.</p>` : ''}
${i.notes ? `<p>${esc(i.notes).replace(/\n/g, '<br>')}</p>` : ''}
${upi || bank ? `<h2>How to pay</h2><div class="pay">${upi}${bank}</div><p class="mut">${esc(v.help.payTo(payee))}</p>` : ''}
<p class="mut">${esc(v.help.balance)}</p>
<p class="mut noprint">Use your browser's Print to save this invoice as a PDF.</p>
</body></html>`;
}
