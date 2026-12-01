import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const TEXTURES = [
  '/textures/earth_day.jpg',
  '/textures/earth_normal.jpg',
  '/textures/earth_specular.jpg',
  '/textures/earth_clouds.png',
];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function parseBundleAssets(html) {
  const jsAssets = [];
  const cssAssets = [];

  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+\.js)["'][^>]*>/gi)) {
    jsAssets.push(m[1]);
  }
  for (const m of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/gi)) {
    cssAssets.push(m[1]);
  }

  return { jsAssets, cssAssets };
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastError = new Error(`Unexpected status ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not become ready at ${url}: ${lastError?.message ?? 'timeout'}`);
}

async function terminateProcess(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

describe('Build output and live preview smoke test', () => {
  it('verifies dist/ contains index.html, JS/CSS chunks, and textures', () => {
    assert.ok(fs.existsSync(DIST_DIR), 'dist/ directory must exist (run npm run build first)');
    const indexPath = path.join(DIST_DIR, 'index.html');
    assert.ok(fs.existsSync(indexPath), 'dist/index.html must exist');

    const html = fs.readFileSync(indexPath, 'utf8');
    const { jsAssets, cssAssets } = parseBundleAssets(html);
    assert.ok(jsAssets.length >= 1, 'dist/index.html must reference at least one JS chunk');
    assert.ok(cssAssets.length >= 1, 'dist/index.html must reference at least one CSS chunk');

    for (const asset of [...jsAssets, ...cssAssets]) {
      const rel = asset.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      assert.ok(fs.existsSync(fullPath), `Missing built bundle asset: dist/${rel}`);
      assert.ok(fs.statSync(fullPath).size > 0, `Built bundle asset dist/${rel} is empty`);
    }

    for (const tex of TEXTURES) {
      const rel = tex.replace(/^\/+/, '');
      const fullPath = path.join(DIST_DIR, rel);
      assert.ok(fs.existsSync(fullPath), `Missing built texture asset: dist/${rel}`);
      assert.ok(fs.statSync(fullPath).size > 1024, `Built texture asset dist/${rel} is too small`);
    }
  });

  it('serves /, JS/CSS bundles, and textures with HTTP 200 via live vite preview', async () => {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    assert.ok(fs.existsSync(viteBin), 'Vite CLI entrypoint must exist in node_modules');

    const child = spawn(
      process.execPath,
      [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      {
        cwd: REPO_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stderrLog = '';
    child.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString();
    });

    try {
      const rootRes = await waitForServer(`${baseUrl}/`);
      assert.equal(rootRes.status, 200, `Preview stderr: ${stderrLog}`);
      const html = await rootRes.text();
      assert.match(html, /Caribbean Asteroid Twin/i);
      assert.match(html, /Fictional Simulation/i);

      const { jsAssets, cssAssets } = parseBundleAssets(html);
      assert.ok(jsAssets.length >= 1);
      assert.ok(cssAssets.length >= 1);

      for (const asset of [...jsAssets, ...cssAssets]) {
        const assetUrl = new URL(asset, baseUrl).toString();
        const res = await fetch(assetUrl);
        assert.equal(res.status, 200, `Expected HTTP 200 for ${assetUrl}`);
        const body = await res.text();
        assert.ok(body.length > 0, `Expected non-empty bundle body for ${assetUrl}`);
      }

      for (const tex of TEXTURES) {
        const texUrl = new URL(tex, baseUrl).toString();
        const res = await fetch(texUrl);
        assert.equal(res.status, 200, `Expected HTTP 200 for ${texUrl}`);
        const buf = await res.arrayBuffer();
        assert.ok(buf.byteLength > 1024, `Expected non-empty texture bytes for ${texUrl}`);
      }
    } finally {
      await terminateProcess(child);
    }
  });
});
