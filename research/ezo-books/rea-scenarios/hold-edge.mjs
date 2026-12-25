// Keeps an isolated headless Edge alive with CDP on 127.0.0.1:9224 so REA can attach. Ctrl-C / kill to stop.
import { createRequire } from 'node:module';
const require = createRequire('D:/Tools/rea/node_modules/rea-agents/package.json');
const { chromium } = require('playwright-core');
const ctx = await chromium.launchPersistentContext(process.argv[2], {
  channel: 'msedge', headless: true, viewport: { width: 1366, height: 900 },
  args: ['--remote-debugging-port=9224'],
});
for (const url of process.argv.slice(3)) await (await ctx.newPage()).goto(url, { waitUntil: 'load' }).catch(e => console.log('goto failed', url, e.message));
console.log('READY');
setInterval(() => {}, 1 << 30);
