// UPI payment link and its QR code (PRT-06). A plain link: no payment gateway, so nothing here knows whether money arrived. Pure.
import { drawingSVG, qrcode } from 'bwip-js/generic';
import { plainPaise } from '@/lib/money';

export interface UpiRequest { upiId: string; name: string; amount: number; note: string } // amount in paise; 0 = the code only names the shop

/** A name in Gujarati or Hindi letters takes 9 characters per letter: cut long ones, or the code gets too fine for a thermal printer. */
const short = (s: string) => [...s.trim()].slice(0, 40).join('').trim();
/** upi://pay link with the exact amount. The "@" of the UPI ID stays readable: some apps do not decode it. */
export const upiLink = (u: UpiRequest) =>
  `upi://pay?${Object.entries({ pa: u.upiId.trim(), pn: short(u.name), ...(u.amount ? { am: plainPaise(u.amount) } : {}), cu: 'INR', tn: short(u.note) }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;

/** The QR code (error level M) as SVG text, with the 4 modules of white space that scanners need (a module is 2 units here). */
export const upiQrSvg = (u: UpiRequest) => qrcode({ bcid: 'qrcode', text: upiLink(u), scale: 4, padding: 8, backgroundcolor: 'FFFFFF' }, drawingSVG());
/** For <img>: works on the server, in the browser and in print. */
export const upiQrSrc = (u: UpiRequest) => `data:image/svg+xml,${encodeURIComponent(upiQrSvg(u))}`;
