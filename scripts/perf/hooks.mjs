// Lets plain Node run the app's own services: "@/x" and extensionless imports become .ts files, and 'server-only' becomes nothing.
import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = new URL('../../src/', import.meta.url);
const file = (u) => [u.href, `${u.href}.ts`, `${u.href}.tsx`, `${u.href}/index.ts`].find((h) => { const f = fileURLToPath(h); return existsSync(f) && statSync(f).isFile(); });
registerHooks({
  resolve(id, ctx, next) {
    if (id === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
    const u = id.startsWith('@/') ? new URL(id.slice(2), src) : id.startsWith('.') && ctx.parentURL?.startsWith(src.href) ? new URL(id, ctx.parentURL) : null;
    const url = u && file(u);
    return url ? { url: pathToFileURL(fileURLToPath(url)).href, format: 'module-typescript', shortCircuit: true } : next(id, ctx);
  },
});
