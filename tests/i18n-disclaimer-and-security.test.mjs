import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function loadDictModule() {
  const dictPath = path.join(REPO_ROOT, 'src', 'i18n', 'dict.ts');
  const source = fs.readFileSync(dictPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: dictPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const moduleObj = { exports: {} };
  const fn = new Function('exports', 'require', 'module', transpiled.outputText);
  fn(moduleObj.exports, () => ({}), moduleObj);
  return moduleObj.exports;
}

const { dict, t } = loadDictModule();

describe('Bilingual i18n dictionary (dict.ts)', () => {
  it('maintains strict EN/ES key parity with non-empty translations', () => {
    const enKeys = Object.keys(dict.en).sort();
    const esKeys = Object.keys(dict.es).sort();
    assert.deepEqual(enKeys, esKeys, 'EN and ES dictionaries must have identical key sets');
    assert.ok(enKeys.length >= 40);

    for (const key of enKeys) {
      assert.equal(typeof dict.en[key], 'string');
      assert.equal(typeof dict.es[key], 'string');
      assert.ok(dict.en[key].trim().length > 0, `Empty EN string for key "${key}"`);
      assert.ok(dict.es[key].trim().length > 0, `Empty ES string for key "${key}"`);
      assert.equal(t('en', key), dict.en[key]);
      assert.equal(t('es', key), dict.es[key]);
    }
  });

  it('includes explicit fictional non-forecast disclaimers in both languages', () => {
    assert.match(dict.en.disclaimer, /FICTIONAL SIMULATION/i);
    assert.match(dict.en.disclaimer, /Not for emergency/i);
    assert.match(dict.en.disclaimerShort, /Fictional/i);

    assert.match(dict.es.disclaimer, /SIMULACIÓN FICTICIA/i);
    assert.match(dict.es.disclaimer, /No usar para emergencias/i);
    assert.match(dict.es.disclaimerShort, /ficticio/i);
  });
});

describe('Fictional disclaimer UI controls and bundled textures', () => {
  it('mounts DisclaimerBar unconditionally in UIOverlay and declares fictional metadata in index.html', () => {
    const disclaimerSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'components', 'ui', 'DisclaimerBar.tsx'),
      'utf8',
    );
    const overlaySrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'components', 'ui', 'UIOverlay.tsx'),
      'utf8',
    );
    const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    assert.match(disclaimerSrc, /t\('disclaimer'\)/);
    assert.match(overlaySrc, /<DisclaimerBar\s*\/>/);
    assert.doesNotMatch(overlaySrc, /layers\.\w+\s*&&\s*<DisclaimerBar/);
    assert.match(indexHtml, /Fictional Simulation/i);
    assert.match(indexHtml, /NOT a real forecast/i);
  });

  it('bundles all required NASA Earth textures locally under public/textures/', () => {
    const expectedTextures = [
      'earth_clouds.png',
      'earth_day.jpg',
      'earth_normal.jpg',
      'earth_specular.jpg',
    ];
    const earthSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'components', 'scene', 'Earth.tsx'),
      'utf8',
    );

    for (const file of expectedTextures) {
      const fullPath = path.join(REPO_ROOT, 'public', 'textures', file);
      assert.ok(fs.existsSync(fullPath), `Missing texture asset: public/textures/${file}`);
      const stat = fs.statSync(fullPath);
      assert.ok(stat.size > 1024, `Texture asset public/textures/${file} appears empty (${stat.size} bytes)`);
      assert.ok(earthSrc.includes(`textures/${file}`), `Earth.tsx should reference textures/${file}`);
    }
  });
});

describe('Security boundary documentation, vercel.json hardening, and secret hygiene', () => {
  it('documents stateless client-only boundaries in docs/SECURITY_BOUNDARY_ASSURANCE.md', () => {
    const docPath = path.join(REPO_ROOT, 'docs', 'SECURITY_BOUNDARY_ASSURANCE.md');
    assert.ok(fs.existsSync(docPath), 'docs/SECURITY_BOUNDARY_ASSURANCE.md must exist');
    const content = fs.readFileSync(docPath, 'utf8');

    assert.match(content, /stateless/i);
    assert.match(content, /client-only/i);
    assert.match(content, /Server APIs/i);
    assert.match(content, /PII/i);
    assert.match(content, /Billing/i);
    assert.match(content, /DisclaimerBar/i);
    assert.match(content, /X-Content-Type-Options/i);
    assert.match(content, /Cross-Origin-Opener-Policy/i);
  });

  it('enforces deploymentEnabled.main === false and all 5 HTTP security headers in vercel.json', () => {
    const vercelPath = path.join(REPO_ROOT, 'vercel.json');
    const vercel = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));

    assert.equal(vercel.framework, 'vite');
    assert.equal(vercel.outputDirectory, 'dist');
    assert.ok(Array.isArray(vercel.rewrites) && vercel.rewrites.length >= 1);
    assert.equal(vercel.git?.deploymentEnabled?.main, false);
    assert.equal(vercel.git?.deploymentEnabled?.['feat/sprint-003-100-closure'], false);

    assert.ok(Array.isArray(vercel.headers), 'vercel.json must define headers array');
    const rootRule = vercel.headers.find((h) => h.source === '/(.*)');
    assert.ok(rootRule, 'vercel.json must contain a /(.*) headers rule');

    const headerMap = new Map(rootRule.headers.map((h) => [h.key, h.value]));
    assert.equal(headerMap.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(headerMap.get('X-Frame-Options'), 'DENY');
    assert.equal(headerMap.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
    assert.equal(headerMap.get('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
    assert.equal(headerMap.get('Cross-Origin-Opener-Policy'), 'same-origin');
  });

  it('contains zero server API directories and zero embedded secrets', () => {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'api')), false, 'No serverless api/ directory allowed');
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'server')), false, 'No server/ directory allowed');

    const secretPatterns = [
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
      /\bAKIA[0-9A-Z]{16}\b/,
      /\bghp_[A-Za-z0-9]{36}\b/,
      /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/,
      /\bsk-proj-[A-Za-z0-9_-]{20,}\b/,
      /\bBearer\s+[A-Za-z0-9._-]{20,}\b/,
    ];

    const filesToScan = [
      path.join(REPO_ROOT, 'index.html'),
      path.join(REPO_ROOT, 'vercel.json'),
      path.join(REPO_ROOT, 'package.json'),
    ];

    function collectFiles(dir) {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          collectFiles(full);
        } else if (/\.(ts|tsx|js|mjs|cjs|json|css|html|md)$/i.test(entry.name)) {
          filesToScan.push(full);
        }
      }
    }

    collectFiles(path.join(REPO_ROOT, 'src'));
    collectFiles(path.join(REPO_ROOT, 'scripts'));

    for (const file of filesToScan) {
      const text = fs.readFileSync(file, 'utf8');
      for (const pattern of secretPatterns) {
        assert.doesNotMatch(text, pattern, `Potential secret matched ${pattern} in ${path.relative(REPO_ROOT, file)}`);
      }
    }
  });
});
