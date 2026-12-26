// India-time dates. The database stores UTC; every day, month and financial year here is Indian (S7). Pure.
const IST = 5.5 * 3_600_000, DAY = 86_400_000;
export const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

/** "2026-12-25" in India for a moment in time. */
export const ymd = (d: Date = new Date()) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
/** 00:00 India time of a day, as a UTC moment. */
export const dayStart = (s: string) => new Date(Date.parse(s) - IST);
export const addDays = (s: string, n: number) => new Date(Date.parse(s) + n * DAY).toISOString().slice(0, 10);
/** Filter for a from–to range, both days included. */
export const dayRange = (from: string, to: string) => ({ gte: dayStart(from), lt: dayStart(addDays(to, 1)) });
export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
export const monthEnd = (s: string) => addDays(monthStart(addDays(monthStart(s), 31)), -1);
export const fyStart = (s: string) => `${Number(s.slice(0, 4)) - (s.slice(5, 7) < '04' ? 1 : 0)}-04-01`;

/** The moment a document is dated: now for today, midday for an earlier day. */
export const docDate = (s: string, now = new Date()) => (s === ymd(now) ? now : new Date(dayStart(s).getTime() + DAY / 2));

const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o });
const DATE = f({ day: '2-digit', month: 'short', year: 'numeric' }), TIME = f({ hour: 'numeric', minute: '2-digit', hour12: true });
export const fmtDate = (d: Date | string) => DATE.format(typeof d === 'string' && isYmd(d) ? dayStart(d) : new Date(d));
export const fmtDateTime = (d: Date | string) => `${fmtDate(d)}, ${TIME.format(new Date(d))}`;
export const fmtMonth = (s: string) => f({ month: 'long', year: 'numeric' }).format(dayStart(monthStart(s)));
