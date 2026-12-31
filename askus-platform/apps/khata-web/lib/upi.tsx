import { QRCodeSVG } from 'qrcode.react';
import { rupees } from './format';
import type { Shop } from './types';

/** The customer scans this and pays straight into the shop's own account. */
export function UpiQr({ shop, paise, size = 220 }: { shop: Shop; paise: number; size?: number }) {
  const url = `upi://pay?pa=${encodeURIComponent(shop.upiId!)}&pn=${encodeURIComponent(shop.name)}&cu=INR${paise ? `&am=${(paise / 100).toFixed(2)}` : ''}`;
  return <div className="mx-auto w-fit rounded-2xl bg-petrol p-5 text-center text-white"><div className="rounded-xl bg-white p-4"><QRCodeSVG value={url} size={size} title="UPI payment QR code" /></div><p translate="no" className="mt-3 text-lg font-semibold">{shop.name}</p><p className="text-white/85">{paise ? <span className="figure text-3xl">{rupees(paise)}</span> : <span translate="no">{shop.upiId}</span>}</p></div>;
}
