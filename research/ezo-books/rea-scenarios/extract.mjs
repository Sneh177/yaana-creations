// Extract screenshots + a network/console/a11y summary from REA scenario evidence bundles.
// usage: node extract.mjs <rawDir> <screenshotDir> <summaryOut> bundle1 bundle2 ...
import fs from 'node:fs';
import path from 'node:path';
const [rawDir, shotDir, outFile, ...bundles] = process.argv.slice(2);
const out = {};
for (const b of bundles) {
  const ev = JSON.parse(fs.readFileSync(path.join(rawDir, b), 'utf8'));
  const n = ev.records[0].normalized_result;
  const items = n.events?.items ?? [];
  const responses = items.filter(i => i.kind === 'response');
  const hosts = {};
  for (const r of responses) { const h = r.url.origin; hosts[h] = (hosts[h] ?? 0) + 1; }
  const steps = n.steps.map(s => {
    const shot = s.artifacts?.screenshot?.value?.data_base64;
    let file = null;
    if (shot) { file = `${b}-${s.step_index}-${s.step_id}.png`; fs.writeFileSync(path.join(shotDir, file), Buffer.from(shot, 'base64')); }
    return { step: s.step_id, status: s.status, url: s.after_url?.url, screenshot: file, a11y: s.artifacts?.accessibility?.value?.text ?? null };
  });
  out[b] = {
    hosts,
    non_static: responses.filter(r => ['fetch', 'xhr', 'websocket'].includes(r.resource_type))
      .map(r => `${r.method} ${r.status} ${r.url.url.replace(/\?.*/, '')}`),
    console: items.filter(i => i.kind === 'console').map(i => `${i.level}: ${i.text}`),
    page_errors: items.filter(i => i.kind === 'page-error' || i.kind === 'pageerror').length,
    steps,
  };
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, (k, v) => (k === 'a11y' && v ? v.slice(0, 1500) : v), 1).slice(0, 12000));
