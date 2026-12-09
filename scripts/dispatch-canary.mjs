#!/usr/bin/env node
/**
 * Cron-free external fallback dispatcher for ShutterPulse Chiado E2E Canary.
 * Triggers `.github/workflows/canary.yml` via GitHub's workflow_dispatch REST API.
 *
 * Security: NEVER hardcodes tokens — reads GH_CANARY_DISPATCH_TOKEN (or GITHUB_TOKEN) from env.
 *
 * Usage:
 *   GH_CANARY_DISPATCH_TOKEN=<fine-grained-actions-write-pat> node scripts/dispatch-canary.mjs
 *   node scripts/dispatch-canary.mjs --dry-run --lead-sec 65 --poll-max-sec 120
 */

function parseArgs(argv) {
  const opts = {
    repo: process.env.GH_CANARY_REPO || 'janitestkr-collab/shutterpulse',
    workflow: 'canary.yml',
    ref: process.env.GH_CANARY_REF || 'main',
    leadSec: String(process.env.LEAD_SEC || '65'),
    pollMaxSec: String(process.env.POLL_MAX_SEC || '120'),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--repo' && argv[i + 1]) opts.repo = argv[++i];
    else if (arg === '--ref' && argv[i + 1]) opts.ref = argv[++i];
    else if (arg === '--lead-sec' && argv[i + 1]) opts.leadSec = String(argv[++i]);
    else if (arg === '--poll-max-sec' && argv[i + 1]) opts.pollMaxSec = String(argv[++i]);
    else if (arg === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const endpoint = `https://api.github.com/repos/${opts.repo}/actions/workflows/${opts.workflow}/dispatches`;
const payload = {
  ref: opts.ref,
  inputs: {
    lead_sec: opts.leadSec,
    poll_max_sec: opts.pollMaxSec,
  },
};

if (opts.dryRun) {
  console.log(JSON.stringify({ dryRun: true, endpoint, payload }, null, 2));
  process.exit(0);
}

const token = (process.env.GH_CANARY_DISPATCH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
if (!token) {
  console.error(
    'Error: Set GH_CANARY_DISPATCH_TOKEN (fine-grained PAT with actions:write on the repo) before dispatching.',
  );
  process.exit(1);
}

const resp = await fetch(endpoint, {
  method: 'POST',
  headers: {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'ShutterPulse-Canary-Dispatcher/1.1',
  },
  body: JSON.stringify(payload),
});

if (resp.status === 204) {
  console.log(`Dispatched ${opts.workflow} on ${opts.repo}@${opts.ref} (HTTP 204 No Content).`);
  process.exit(0);
}

const errText = await resp.text();
console.error(`Dispatch failed (HTTP ${resp.status}): ${errText.slice(0, 300)}`);
process.exit(1);
