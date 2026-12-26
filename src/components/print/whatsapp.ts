// WhatsApp message and link (PRT-05). Pure. The person presses Send in WhatsApp.
import { fmtDate } from '@/lib/dates';
import { qty, rupees } from '@/lib/money';
import type { ShareInfo } from '@/server/services/share';

/** Indian mobile number as WhatsApp wants it (91XXXXXXXXXX). Empty text = choose the contact in WhatsApp; null = not a mobile number. */
export function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, '').replace(/^(?:0|91)(?=\d{10}$)/, '');
  return d === '' ? '' : /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}
export const shareText = (s: ShareInfo, origin: string, invite: boolean, includeLink = true) => {
  const name = s.customerName?.trim();
  const phone = s.phone.trim();
  const items = s.lines ?? [];
  const shown = items.slice(0, 15).map((l) => `• ${l.name} (${qty(l.qty)} ${l.unit}) — ${rupees(l.total)}`);
  if (items.length > 15) shown.push(`…and ${items.length - 15} more item(s)`);
  return [
    `*${s.shop}*`,
    '',
    'Thank you for shopping with us!',
    '',
    ...(name && name !== phone ? [`*Customer:* ${name}`] : []),
    ...(phone ? [`*Phone:* ${phone}`] : []),
    `*Bill:* ${s.number}`,
    `*Date:* ${fmtDate(s.date)}`,
    ...(shown.length ? ['', '*Items:*', ...shown] : []),
    '',
    `*Total:* ${rupees(s.total)}${s.due > 0 ? ` (to pay: ${rupees(s.due)})` : ''}`,
    ...(includeLink ? ['', `See your bill: ${origin}${s.path}`] : []),
    '',
    "How was your shopping experience with us? We'd love your feedback!",
    ...(invite && s.groupUrl ? ['', `Join our WhatsApp group for new arrivals: ${s.groupUrl}`] : []),
  ].join('\n');
};
export const waLink = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
