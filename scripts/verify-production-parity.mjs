const TARGET_ORIGIN = process.env.PROD_ORIGIN || 'https://caribbean-asteroid-twin.vercel.app';

const REQUIRED_TEXTURES = [
  '/textures/earth_day.jpg',
  '/textures/earth_normal.jpg',
  '/textures/earth_specular.jpg',
  '/textures/earth_clouds.png',
];

function parseAssets(html) {
  const js = [];
  const css = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+\.js)["'][^>]*>/gi)) {
    js.push(m[1]);
  }
  for (const m of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/gi)) {
    css.push(m[1]);
  }
  return { js, css };
}

async function probeAsset(url) {
  const res = await fetch(url, { redirect: 'follow' });
  const buf = await res.arrayBuffer();
  return {
    url,
    status: res.status,
    ok: res.status === 200 && buf.byteLength > 0,
    bytes: buf.byteLength,
    contentType: res.headers.get('content-type') || '',
  };
}

async function main() {
  const failures = [];
  const rootUrl = `${TARGET_ORIGIN.replace(/\/+$/, '')}/`;
  const rootRes = await fetch(rootUrl, { redirect: 'follow' });
  const html = await rootRes.text();

  const htmlCheck = {
    url: rootUrl,
    status: rootRes.status,
    bytes: Buffer.byteLength(html, 'utf8'),
    hasRootDiv: html.includes('<div id="root">'),
    hasTitle: /Caribbean Asteroid Twin/i.test(html),
    hasFictionalNotice: /Fictional Simulation/i.test(html),
  };

  if (rootRes.status !== 200) failures.push(`Root HTML returned HTTP ${rootRes.status}`);
  if (!htmlCheck.hasRootDiv) failures.push('Root HTML missing <div id="root">');
  if (!htmlCheck.hasTitle) failures.push('Root HTML missing expected title');
  if (!htmlCheck.hasFictionalNotice) failures.push('Root HTML missing fictional simulation notice');

  const { js, css } = parseAssets(html);
  if (js.length === 0) failures.push('No JS bundle URLs parsed from live HTML');
  if (css.length === 0) failures.push('No CSS bundle URLs parsed from live HTML');

  const bundleResults = [];
  for (const asset of [...js, ...css]) {
    const absUrl = new URL(asset, rootUrl).toString();
    const probe = await probeAsset(absUrl);
    bundleResults.push(probe);
    if (!probe.ok) {
      failures.push(`Bundle ${absUrl} failed (status=${probe.status}, bytes=${probe.bytes})`);
    }
  }

  const textureResults = [];
  for (const tex of REQUIRED_TEXTURES) {
    const absUrl = new URL(tex, rootUrl).toString();
    const probe = await probeAsset(absUrl);
    textureResults.push(probe);
    if (!probe.ok) {
      failures.push(`Texture ${absUrl} failed (status=${probe.status}, bytes=${probe.bytes})`);
    }
  }

  const summary = {
    status: failures.length === 0 ? 'PASS' : 'FAIL',
    target: TARGET_ORIGIN,
    checked_at: new Date().toISOString(),
    html: htmlCheck,
    bundles_checked: bundleResults.length,
    bundles_passed: bundleResults.filter((r) => r.ok).length,
    textures_checked: textureResults.length,
    textures_passed: textureResults.filter((r) => r.ok).length,
    failures,
  };

  console.log(JSON.stringify(summary, null, 2));
  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.log(
    JSON.stringify(
      {
        status: 'FAIL',
        target: TARGET_ORIGIN,
        checked_at: new Date().toISOString(),
        error: err?.message || String(err),
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
