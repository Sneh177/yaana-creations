import 'server-only';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { WASocket } from '@whiskeysockets/baileys';
import { toBuffer } from 'bwip-js/node';
import { invoicePdf } from '@/components/print/invoice-pdf';
import { shareText, waNumber } from '@/components/print/whatsapp';
import type { Db } from '@/server/db';
import { printableInvoice } from './print';
import { shareInvoice } from './share';
import type { Actor } from './core';

export type WaStatus = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface WaStateView {
  status: WaStatus;
  qrDataUrl: string | null;
  phone: string | null;
  lastError: string | null;
}

interface WaSession {
  status: WaStatus;
  qrDataUrl: string | null;
  phone: string | null;
  lastError: string | null;
  sock: WASocket | null;
  manualClose: boolean;
  connecting: Promise<void> | null;
  queue: Promise<void>;
  lastSentAt: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
}

const MIN_SEND_GAP_MS = 2500;

/** Off on hosting without a disk (Render Free): the phone link would be lost at every restart. The till then opens WhatsApp with the message ready. */
export const autoSendAllowed = () => process.env.WA_AUTO_SEND !== 'off';

// Minimal pino-compatible silent logger so Baileys needs no extra logging package.
const SILENT_LOGGER = {
  level: 'silent',
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => SILENT_LOGGER,
};

const g = globalThis as typeof globalThis & { __yaanaWa?: Map<string, WaSession> };
const sessions = g.__yaanaWa ?? (g.__yaanaWa = new Map<string, WaSession>());

function authDir(businessId: string) {
  return path.join(process.cwd(), '.wa-auth', businessId.replace(/[^\w-]/g, '_'));
}

function hasSavedCreds(businessId: string) {
  return existsSync(path.join(authDir(businessId), 'creds.json'));
}

function clearSavedCreds(businessId: string) {
  try {
    rmSync(authDir(businessId), { recursive: true, force: true });
  } catch { /* ignore cleanup errors */ }
}

function getSession(businessId: string): WaSession {
  let s = sessions.get(businessId);
  if (!s) {
    s = { status: 'disconnected', qrDataUrl: null, phone: null, lastError: null, sock: null, manualClose: false, connecting: null, queue: Promise.resolve(), lastSentAt: 0, reconnectTimer: null };
    sessions.set(businessId, s);
  }
  return s;
}

function formatJidPhone(jid?: string | null): string | null {
  if (!jid) return null;
  const digits = jid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') ?? '';
  if (!digits) return null;
  return digits.length === 12 && digits.startsWith('91') ? `+91 ${digits.slice(2)}` : `+${digits}`;
}

function viewOf(s: WaSession): WaStateView {
  return { status: s.status, qrDataUrl: s.qrDataUrl, phone: s.phone, lastError: s.lastError };
}

export async function connectWhatsapp(businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  if (!autoSendAllowed()) return viewOf(s);
  if (s.status === 'connected' && s.sock) return viewOf(s);
  if (s.connecting) {
    await s.connecting;
    return viewOf(s);
  }

  if (s.reconnectTimer) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }

  s.manualClose = false;
  s.lastError = null;
  s.status = 'connecting';

  s.connecting = (async () => {
    try {
      const { default: makeWASocket, Browsers, DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } = await import('@whiskeysockets/baileys'); // only when used: it is large
      const { state, saveCreds } = await useMultiFileAuthState(authDir(businessId));
      let version: [number, number, number] | undefined;
      try {
        version = (await fetchLatestBaileysVersion()).version;
      } catch { /* use Baileys bundled default version if version lookup fails */ }

      if (s.sock) {
        try { s.sock.end(undefined); } catch { /* ignore */ }
        s.sock = null;
      }

      const sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: SILENT_LOGGER as never,
        browser: Browsers.windows('Desktop'),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });
      s.sock = sock;

      sock.ev.on('creds.update', () => { void saveCreds(); });

      sock.ev.on('connection.update', async (update) => {
        if (s.sock !== sock) return;

        if (update.qr) {
          try {
            const png = await toBuffer({ bcid: 'qrcode', text: update.qr, scale: 5, padding: 6, backgroundcolor: 'FFFFFF' });
            s.qrDataUrl = `data:image/png;base64,${png.toString('base64')}`;
            s.status = 'qr';
          } catch {
            s.lastError = 'Could not render the WhatsApp QR code.';
          }
        }

        if (update.connection === 'open') {
          s.status = 'connected';
          s.qrDataUrl = null;
          s.lastError = null;
          s.phone = formatJidPhone(sock.user?.id);
        }

        if (update.connection === 'close') {
          s.sock = null;
          s.qrDataUrl = null;
          const code = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          const loggedOut = code === DisconnectReason.loggedOut || code === 401;

          if (loggedOut || s.manualClose) {
            if (loggedOut) clearSavedCreds(businessId);
            s.status = 'disconnected';
            s.phone = null;
            s.lastError = loggedOut && !s.manualClose ? 'WhatsApp was logged out from your phone. Scan the QR code again.' : null;
          } else {
            s.status = 'connecting';
            if (hasSavedCreds(businessId) && !s.reconnectTimer) {
              s.reconnectTimer = setTimeout(() => {
                s.reconnectTimer = null;
                void connectWhatsapp(businessId);
              }, 3000);
            } else {
              s.status = 'disconnected';
            }
          }
        }
      });
    } catch {
      s.status = 'disconnected';
      s.lastError = 'Could not start the WhatsApp connection.';
    } finally {
      s.connecting = null;
    }
  })();

  await s.connecting;
  return viewOf(s);
}

export async function getWhatsappStatus(businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  if (s.status === 'disconnected' && !s.manualClose && hasSavedCreds(businessId)) {
    void connectWhatsapp(businessId);
  }
  return viewOf(s);
}

export function isWhatsappConnected(businessId: string): boolean {
  const s = getSession(businessId);
  if (s.status === 'disconnected' && !s.manualClose && hasSavedCreds(businessId)) {
    void connectWhatsapp(businessId);
  }
  return s.status === 'connected' && s.sock !== null;
}

export async function disconnectWhatsapp(businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  s.manualClose = true;
  if (s.reconnectTimer) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }
  const sock = s.sock;
  s.sock = null;
  if (sock) {
    try { await sock.logout(); } catch { /* ignore */ }
    try { sock.end(undefined); } catch { /* ignore */ }
  }
  clearSavedCreds(businessId);
  s.status = 'disconnected';
  s.qrDataUrl = null;
  s.phone = null;
  s.lastError = null;
  return viewOf(s);
}

async function waitForConnection(s: WaSession, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (s.status === 'connected' && s.sock) return true;
    if (s.status === 'disconnected' || s.status === 'qr') return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return s.status === 'connected' && s.sock !== null;
}

function isLocalOrigin(origin: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

export async function sendBillViaWhatsapp(
  db: Db,
  actor: Actor,
  invoiceId: string,
  phone: string,
  origin: string,
): Promise<{ sent: boolean; reason?: string }> {
  const number = waNumber(phone);
  if (!number) return { sent: false, reason: 'INVALID_PHONE' };

  const s = getSession(actor.businessId);
  if (s.status === 'disconnected' && !s.manualClose && hasSavedCreds(actor.businessId)) {
    await connectWhatsapp(actor.businessId);
  }
  if (s.status === 'connecting') {
    await waitForConnection(s, 4000);
  }
  if (s.status !== 'connected' || !s.sock) {
    return { sent: false, reason: 'NOT_CONNECTED' };
  }

  const [info, doc] = await Promise.all([
    shareInvoice(db, actor, invoiceId),
    printableInvoice(db, actor.businessId, invoiceId),
  ]);
  if (!doc) return { sent: false, reason: 'NOT_FOUND' };

  const pdf = await invoicePdf(doc);
  const caption = shareText(info, origin, Boolean(info.groupUrl), !isLocalOrigin(origin));

  const jid = `${number}@s.whatsapp.net`;
  const fileName = `${doc.number.replace(/[^\w-]+/g, '-')}.pdf`;

  let result: { sent: boolean; reason?: string } = { sent: false, reason: 'SEND_FAILED' };
  const job = s.queue.then(async () => {
    const gap = Date.now() - s.lastSentAt;
    if (s.lastSentAt > 0 && gap < MIN_SEND_GAP_MS) {
      await new Promise((r) => setTimeout(r, MIN_SEND_GAP_MS - gap));
    }
    const sock = s.sock;
    if (!sock || s.status !== 'connected') {
      result = { sent: false, reason: 'NOT_CONNECTED' };
      return;
    }
    try {
      await sock.sendMessage(jid, { document: pdf, mimetype: 'application/pdf', fileName, caption });
      s.lastSentAt = Date.now();
      result = { sent: true };
    } catch {
      result = { sent: false, reason: 'SEND_FAILED' };
    }
  });
  s.queue = job.catch(() => {});
  await job;
  return result;
}
