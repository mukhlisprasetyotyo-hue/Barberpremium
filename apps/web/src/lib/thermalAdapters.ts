import {
  type ThermalPaperWidth,
  type ThermalReceiptData,
  buildEscPosReceiptBytes,
  buildRawBtIntentUrl,
  formatRupiah,
} from '@barbersuite/shared';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 1. RawBT Bridge Adapter (Browser Android -> Bluetooth Classic SPP thermal printers)
 */
export function printViaRawBt(data: ThermalReceiptData, width: ThermalPaperWidth = '58mm'): void {
  const intentUrl = buildRawBtIntentUrl(data, width);
  window.location.href = intentUrl;
}

/**
 * 2. Web Serial Adapter (PC/Laptop USB/COM thermal printers)
 */
export async function printViaWebSerial(
  data: ThermalReceiptData,
  width: ThermalPaperWidth = '58mm',
): Promise<void> {
  const nav = navigator as Navigator & {
    serial?: {
      requestPort: () => Promise<{
        open: (opts: { baudRate: number }) => Promise<void>;
        writable: WritableStream<Uint8Array> | null;
        close: () => Promise<void>;
      }>;
    };
  };

  if (!nav.serial) {
    throw new Error('Browser ini tidak mendukung Web Serial API (gunakan Chrome/Edge di PC).');
  }

  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 9600 });
  const writer = port.writable?.getWriter();
  if (!writer) {
    await port.close();
    throw new Error('Port printer tidak dapat ditulis.');
  }

  try {
    const bytes = buildEscPosReceiptBytes(data, width);
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
    await port.close();
  }
}

/**
 * 3. Web Bluetooth BLE Adapter (BLE-capable thermal printers)
 */
export async function printViaWebBluetooth(
  data: ThermalReceiptData,
  width: ThermalPaperWidth = '58mm',
): Promise<void> {
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: unknown) => Promise<{
        gatt?: {
          connect: () => Promise<{
            getPrimaryServices: () => Promise<
              Array<{
                getCharacteristics: () => Promise<
                  Array<{
                    properties: { write?: boolean; writeWithoutResponse?: boolean };
                    writeValue: (val: BufferSource) => Promise<void>;
                  }>
                >;
              }>
            >;
          }>;
        };
      }>;
    };
  };

  if (!nav.bluetooth) {
    throw new Error(
      'Browser ini tidak mendukung Web Bluetooth. Untuk HP Android gunakan RawBT, atau gunakan Print Browser.',
    );
  }

  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'],
  });
  const server = await device.gatt?.connect();
  if (!server) throw new Error('Gagal terhubung ke printer Bluetooth.');

  const services = await server.getPrimaryServices();
  let writableChar: { writeValue: (val: BufferSource) => Promise<void> } | null = null;

  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    const found = chars.find((ch) => ch.properties.write || ch.properties.writeWithoutResponse);
    if (found) {
      writableChar = found;
      break;
    }
  }

  if (!writableChar) {
    throw new Error(
      'Karakteristik print BLE tidak ditemukan. Jika printer memakai Bluetooth Classic (SPP), gunakan tombol Cetak RawBT.',
    );
  }

  const bytes = buildEscPosReceiptBytes(data, width);
  const chunkSize = 100;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    await writableChar.writeValue(bytes.slice(offset, offset + chunkSize));
  }
}

/**
 * 4. Print CSS Fallback (Universal PC, Android & iOS/iPad Safari — includes Custom Shop Logo)
 */
export function printViaBrowserCss(
  data: ThermalReceiptData,
  width: ThermalPaperWidth = '58mm',
  logoDataUrl?: string | null,
): void {
  const win = window.open('', '_blank', 'width=360,height=640');
  if (!win) {
    throw new Error('Popup print diblokir browser. Izinkan popup untuk mencetak struk.');
  }

  const paperWidthMm = width === '80mm' ? '80mm' : '58mm';
  const itemsHtml = data.items
    .map(
      (i) => `
      <div class="item">
        <div class="item-name">${escapeHtml(i.name)}</div>
        <div class="row">
          <span>${i.qty} x ${escapeHtml(formatRupiah(i.unitPrice))}</span>
          <span>${escapeHtml(formatRupiah(i.lineTotal))}</span>
        </div>
      </div>`,
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Struk ${escapeHtml(data.trxNumber)}</title>
  <style>
    @page { size: ${paperWidthMm} auto; margin: 0; }
    body {
      font-family: 'Courier New', Courier, monospace;
      width: ${paperWidthMm};
      margin: 0 auto;
      padding: 6px 8px 18px;
      color: #000;
      font-size: ${width === '80mm' ? '12px' : '11px'};
      line-height: 1.35;
      box-sizing: border-box;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .logo { max-width: 72px; max-height: 54px; margin: 0 auto 4px; display: block; object-fit: contain; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .item { margin-bottom: 4px; }
    .item-name { font-weight: 600; }
    .total { font-size: 13px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="center">
    ${logoDataUrl ? `<img class="logo" src="${logoDataUrl}" alt="Logo" />` : ''}
    <div class="bold">${escapeHtml(data.shopHeader || data.branchName)}</div>
    ${data.branchName !== data.shopHeader ? `<div>${escapeHtml(data.branchName)}</div>` : ''}
    ${data.branchAddress ? `<div>${escapeHtml(data.branchAddress)}</div>` : ''}
    ${data.branchPhone ? `<div>${escapeHtml(data.branchPhone)}</div>` : ''}
  </div>
  <div class="divider"></div>
  <div class="row"><span>No</span><span>${escapeHtml(data.trxNumber)}</span></div>
  <div class="row"><span>Tgl</span><span>${escapeHtml(new Date(data.createdAtIso).toLocaleString('id-ID'))}</span></div>
  <div class="row"><span>Kasir</span><span>${escapeHtml(data.cashierName)}</span></div>
  <div class="row"><span>Barber</span><span>${escapeHtml(data.barberName)}</span></div>
  <div class="row"><span>Pelanggan</span><span>${escapeHtml(data.customerName)}</span></div>
  <div class="divider"></div>
  ${itemsHtml}
  <div class="divider"></div>
  <div class="row"><span>Subtotal</span><span>${escapeHtml(formatRupiah(data.subtotal))}</span></div>
  ${
    data.discountAmount > 0
      ? `<div class="row"><span>Diskon</span><span>-${escapeHtml(formatRupiah(data.discountAmount))}</span></div>`
      : ''
  }
  <div class="row total"><span>TOTAL</span><span>${escapeHtml(formatRupiah(data.total))}</span></div>
  <div class="row"><span>Bayar</span><span>${escapeHtml(data.paymentMethod.toUpperCase())}</span></div>
  ${
    data.paymentMethod === 'cash' && data.cashReceived != null
      ? `<div class="row"><span>Tunai</span><span>${escapeHtml(formatRupiah(data.cashReceived))}</span></div>
         <div class="row"><span>Kembali</span><span>${escapeHtml(formatRupiah(data.cashChange ?? 0))}</span></div>`
      : ''
  }
  <div class="divider"></div>
  <div class="center">${escapeHtml(data.footer || 'Terima kasih telah berkunjung!')}</div>
  <script>
    window.onload = function() {
      window.focus();
      window.print();
      setTimeout(function() { window.close(); }, 400);
    };
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
