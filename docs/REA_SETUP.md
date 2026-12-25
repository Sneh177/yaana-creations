# REA Setup (Reverse Engineer Anything)

_Installed 2026-12-25 · approved by owner ("Install REA project-only")._

## What is installed
| Item | Value |
|---|---|
| Package | `rea-agents@7.2.0` (MIT, github.com/morluto/rea), pinned with `--save-exact` |
| Location | `D:\Tools\rea` (outside this repo, by design) |
| Node.js | 24.22.3 (upgraded from 24.12.0 with `winget upgrade --id OpenJS.NodeJS.24`; REA needs ≥ 24.22.1) |
| Claude Code registration | MCP server `rea`, **local scope** for `D:\Yaana-Creations` only |
| Launch command | `"C:\Program Files\nodejs\node.exe" D:\Tools\rea\node_modules\rea-agents\scripts\rea.mjs mcp` |
| REA skill | Not installed (REA's `setup` only installs it globally) |
| Frida | Its npm install script was **not approved** (native/mobile analysis only; not needed for web) |

Why not `npx rea-agents setup`? It only writes global config (`~/.claude.json` → `mcpServers.rea` and
`~/.claude/skills`), i.e. every project. We registered it ourselves:
```
cd D:\Yaana-Creations
claude mcp add --scope local rea -- "C:\Program Files\nodejs\node.exe" "D:\Tools\rea\node_modules\rea-agents\scripts\rea.mjs" mcp
```

## Verification (2026-12-25)
- `claude mcp get rea` (in this folder): `Scope: Local config (private to you in this project)`, `Status: √ Connected`.
- `claude mcp list` outside this folder: `rea` not listed.
- `rea mcp doctor --json`: `healthy: true`, 288/288 tools, 6/6 prompts, package 7.2.0, test request `binary_session` ok.
- Live test: `list-browser-targets` + `inspect-web-page` on REA's demo page succeeded.
- In-session MCP: from the desktop Claude Code session in this folder, `mcp__rea__binary_session` returned
  server `rea` 7.2.0, client `claude-code`, 288 MCP tools, catalog aligned (2026-12-25). ✅
  (The CLI `claude -p` is not logged in on this machine; the desktop app uses its own sign-in.)

## How to use it for web research
REA attaches to a browser over the Chrome DevTools Protocol (loopback only) or launches its own browser.
1. Own browser (recommended): `rea capture-browser-scenario <scenario.json> --detail summary --evidence_output <file>`.
   Examples: `research/ezo-books/rea-scenarios/scn-*.json` (Edge, headless, screenshot + accessibility + network per step).
2. Attach to a running browser: start it with `--remote-debugging-port=9224` (see `research/ezo-books/rea-scenarios/hold-edge.mjs`
   — plain `msedge --headless` exits when its launcher returns), then `rea list-browser-targets http://127.0.0.1:9224`,
   `rea inspect-web-page …`, `rea analyze-web-bundle …`, `rea capture-web-screenshot …`.
3. Extract screenshots/summary: `node research/ezo-books/rea-scenarios/extract.mjs <rawDir> <shotDir> <out.json> <bundles…>`.
Notes: scenario JSON must be UTF-8 **without BOM**; `inspect-web-page` aborts if the page navigates during the window.

## Privacy defaults (REA)
Raw headers, bodies, cookies and storage values are not retained unless explicitly requested; we never requested them.
Evidence bundles are saved under `research/**/raw/` (gitignored).

## Uninstall
```
cd D:\Yaana-Creations
claude mcp remove rea -s local
```
then delete `D:\Tools\rea` (and optionally `%USERPROFILE%\.rea` caches).
