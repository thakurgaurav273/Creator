import qrcode from 'qrcode-generator';

/** Same library and settings as the legacy invoice (qrcode-generator 1.4.4, type 0, level M, cell 4, margin 2). */
export function qrDataUrl(text: string): string {
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createDataURL(4, 2);
  } catch {
    return '';
  }
}
