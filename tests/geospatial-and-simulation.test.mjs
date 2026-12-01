import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import { create } from 'zustand';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const externalModules = {
  three: { __esModule: true, ...THREE },
  zustand: { __esModule: true, create },
};

function createTsLoader() {
  const cache = new Map();

  function resolveTarget(specifier, fromDir) {
    let basePath;
    if (specifier.startsWith('@/')) {
      basePath = path.join(REPO_ROOT, 'src', specifier.slice(2));
    } else if (specifier.startsWith('.')) {
      basePath = path.resolve(fromDir, specifier);
    } else {
      return null;
    }

    const candidates = [basePath, `${basePath}.ts`, `${basePath}.tsx`, path.join(basePath, 'index.ts')];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    throw new Error(`Unable to resolve TypeScript module "${specifier}" from "${fromDir}"`);
  }

  function loadTsModule(relPath) {
    const absPath = path.isAbsolute(relPath) ? relPath : path.join(REPO_ROOT, relPath);
    if (cache.has(absPath)) {
      return cache.get(absPath).exports;
    }

    const source = fs.readFileSync(absPath, 'utf8');
    const transpiled = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    const moduleObj = { exports: {} };
    cache.set(absPath, moduleObj);

    const localRequire = (specifier) => {
      if (Object.prototype.hasOwnProperty.call(externalModules, specifier)) {
        return externalModules[specifier];
      }
      const resolved = resolveTarget(specifier, path.dirname(absPath));
      if (resolved) {
        return loadTsModule(resolved);
      }
      throw new Error(`Unsupported module import "${specifier}" in "${absPath}"`);
    };

    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled.outputText);
    fn(moduleObj.exports, localRequire, moduleObj, absPath, path.dirname(absPath));
    return moduleObj.exports;
  }

  return loadTsModule;
}

const loadTs = createTsLoader();
const scenario = loadTs('src/data/ScenarioData.ts');
const geo = loadTs('src/lib/geo.ts');
const { simClock } = loadTs('src/lib/simClock.ts');
const { useSimStore } = loadTs('src/state/useSimStore.ts');

describe('ScenarioData invariants (PR-ASTEROID-01)', () => {
  it('defines canonical fictional scenario metadata in EN and ES', () => {
    assert.equal(scenario.SCENARIO.id, 'PR-ASTEROID-01');
    assert.equal(scenario.EARTH_RADIUS_UNITS, 2);
    assert.equal(scenario.SEA_LEVEL, scenario.EARTH_RADIUS_UNITS);
    assert.match(scenario.SCENARIO.confidenceEn, /not a scientific forecast/i);
    assert.match(scenario.SCENARIO.confidenceEs, /no es un pronóstico científico/i);
    assert.ok(scenario.SCENARIO.energyLabelEn.length > 0);
    assert.ok(scenario.SCENARIO.energyLabelEs.length > 0);
    assert.ok(scenario.SCENARIO.craterLabelEn.length > 0);
    assert.ok(scenario.SCENARIO.craterLabelEs.length > 0);
  });

  it('has valid simulation bounds and strictly monotonic timeline phases', () => {
    assert.ok(scenario.SIM_START_MIN < 0, 'SIM_START_MIN must be before impact (t=0)');
    assert.ok(scenario.SIM_END_MIN > 0, 'SIM_END_MIN must be after impact (t=0)');
    assert.ok(scenario.PHASES.length >= 6);

    for (let i = 0; i < scenario.PHASES.length; i++) {
      const phase = scenario.PHASES[i];
      assert.ok(phase.tMin >= scenario.SIM_START_MIN && phase.tMin <= scenario.SIM_END_MIN);
      assert.ok(phase.en.trim().length > 0);
      assert.ok(phase.es.trim().length > 0);
      if (i > 0) {
        assert.ok(
          phase.tMin > scenario.PHASES[i - 1].tMin,
          `Phase ${i} (${phase.tMin}) must be strictly greater than phase ${i - 1} (${scenario.PHASES[i - 1].tMin})`,
        );
      }
    }
  });

  it('defines valid Caribbean cities with unique IDs and coordinates', () => {
    assert.ok(scenario.CITIES.length >= 6);
    const ids = new Set();
    for (const city of scenario.CITIES) {
      assert.ok(!ids.has(city.id), `Duplicate city id: ${city.id}`);
      ids.add(city.id);
      assert.ok(city.lon >= -180 && city.lon <= 180);
      assert.ok(city.lat >= -90 && city.lat <= 90);
      assert.ok(city.arrivalMin > 0 && city.arrivalMin <= scenario.SIM_END_MIN);
      assert.ok(city.distanceKm > 0);
      assert.ok(city.en.trim().length > 0 && city.es.trim().length > 0);
    }

    const sanJuan = scenario.CITIES.find((c) => c.id === 'sanjuan');
    const miami = scenario.CITIES.find((c) => c.id === 'miami');
    assert.ok(sanJuan, 'San Juan city entry must exist');
    assert.ok(miami, 'Miami city entry must exist');
    assert.ok(sanJuan.arrivalMin < miami.arrivalMin);
    assert.equal(miami.arrivalMin, 150);
  });

  it('defines progressive wave ring parameters with valid hex colors', () => {
    assert.equal(scenario.WAVE_RINGS.length, 3);
    for (let i = 0; i < scenario.WAVE_RINGS.length; i++) {
      const ring = scenario.WAVE_RINGS[i];
      assert.match(ring.colorHex, /^#[0-9a-f]{6}$/i);
      assert.ok(ring.lifespanMin > 0 && ring.maxRadiusKm > 0);
      if (i > 0) {
        assert.ok(ring.lifespanMin > scenario.WAVE_RINGS[i - 1].lifespanMin);
        assert.ok(ring.maxRadiusKm > scenario.WAVE_RINGS[i - 1].maxRadiusKm);
      }
    }
  });
});

describe('Geospatial utilities (geo.ts)', () => {
  it('converts lat/lon to 3D sphere coordinates with accurate radii and poles', () => {
    const north = geo.geoToWorld(0, 90, 2, 0);
    assert.ok(Math.abs(north.x) < 1e-6);
    assert.ok(Math.abs(north.y - 2) < 1e-6);
    assert.ok(Math.abs(north.z) < 1e-6);

    const south = geo.geoToWorld(0, -90, 2, 0);
    assert.ok(Math.abs(south.y + 2) < 1e-6);

    const impactVec = geo.geoToWorld(scenario.IMPACT_SITE.lon, scenario.IMPACT_SITE.lat, 2, 0.05);
    assert.ok(Math.abs(impactVec.length() - 2.05) < 1e-6);
    assert.ok(impactVec.z > 0, 'Impact site should sit on +Z hemisphere facing default camera');

    const normal = geo.worldNormal(scenario.IMPACT_SITE);
    assert.ok(Math.abs(normal.length() - 1) < 1e-6);
  });

  it('computes accurate Haversine great-circle distances', () => {
    assert.equal(geo.haversineKm(scenario.IMPACT_SITE, scenario.IMPACT_SITE), 0);

    const sanJuan = scenario.CITIES.find((c) => c.id === 'sanjuan');
    const miami = scenario.CITIES.find((c) => c.id === 'miami');
    const d1 = geo.haversineKm(sanJuan, miami);
    const d2 = geo.haversineKm(miami, sanJuan);
    assert.ok(Math.abs(d1 - d2) < 1e-9, 'Haversine must be symmetric');
    assert.ok(d1 > 1600 && d1 < 1720, `San Juan to Miami distance should be ~1665 km, got ${d1}`);

    const oneDegEq = geo.haversineKm({ lon: 0, lat: 0 }, { lon: 1, lat: 0 });
    assert.ok(Math.abs(oneDegEq - 111.195) < 0.2);
  });

  it('computes destination points consistent with Haversine distance across bearings', () => {
    for (const bearing of [0, 45, 90, 180, 270, 315]) {
      const distKm = 500;
      const dest = geo.destinationPoint(scenario.IMPACT_SITE, distKm, bearing);
      assert.ok(dest.lat >= -90 && dest.lat <= 90);
      assert.ok(dest.lon >= -180 && dest.lon <= 180);
      const measured = geo.haversineKm(scenario.IMPACT_SITE, dest);
      assert.ok(
        Math.abs(measured - distKm) < 0.5,
        `Bearing ${bearing}: expected ${distKm} km, measured ${measured} km`,
      );
    }
  });

  it('builds closed geodesic rings hovering at exact altitude above globe surface', () => {
    const segments = 64;
    const height = 0.01;
    const ring = geo.geodesicRing(scenario.IMPACT_SITE, 400, segments, height);
    assert.equal(ring.length, segments + 1);
    assert.ok(ring[0].distanceTo(ring[segments]) < 1e-5, 'Geodesic ring must close cleanly');

    const expectedRadius = scenario.EARTH_RADIUS_UNITS + height;
    for (const pt of ring) {
      assert.ok(Math.abs(pt.length() - expectedRadius) < 1e-5);
    }
  });

  it('evaluates lerp, smoothstep, clamp, and norm edge cases accurately', () => {
    assert.equal(geo.lerp(10, 20, 0.25), 12.5);
    assert.equal(geo.smoothstep(0, 10, -5), 0);
    assert.equal(geo.smoothstep(0, 10, 5), 0.5);
    assert.equal(geo.smoothstep(0, 10, 15), 1);
    assert.equal(geo.clamp(15, 0, 10), 10);
    assert.equal(geo.clamp(-3, 0, 10), 0);
    assert.equal(geo.norm(5, 0, 10), 0.5);
    assert.equal(geo.norm(5, 5, 5), 0);
  });
});

describe('Simulation clock (simClock.ts)', () => {
  it('manages playback lifecycle, throttling, clamping, and end-of-window stop', () => {
    simClock.reset();
    simClock.setSpeed(1);

    assert.equal(simClock.value, scenario.SIM_START_MIN);
    assert.equal(simClock.isPlaying, false);
    assert.equal(simClock.speedValue, 1);

    // Advancing while paused does not move time
    simClock.advance(10);
    assert.equal(simClock.value, scenario.SIM_START_MIN);

    const observed = [];
    const unsubscribe = simClock.subscribe((tMin) => observed.push(tMin));
    assert.deepEqual(observed, [scenario.SIM_START_MIN]);

    simClock.play();
    assert.equal(simClock.isPlaying, true);

    simClock.setSpeed(5);
    simClock.advance(0.2); // 0.2s * 5 = 1.0 sim minute; exceeds 1/8s throttle
    assert.ok(Math.abs(simClock.value - (scenario.SIM_START_MIN + 1)) < 1e-6);

    // Invalid dt must be ignored
    const beforeInvalid = simClock.value;
    simClock.advance(-5);
    simClock.advance(Number.NaN);
    assert.equal(simClock.value, beforeInvalid);

    // Clamping via seek
    simClock.seek(-999);
    assert.equal(simClock.value, scenario.SIM_START_MIN);
    simClock.seek(999);
    assert.equal(simClock.value, scenario.SIM_END_MIN);

    // Play from end restarts at SIM_START_MIN
    simClock.pause();
    simClock.play();
    assert.equal(simClock.value, scenario.SIM_START_MIN);
    assert.equal(simClock.isPlaying, true);

    // Advancing past SIM_END_MIN stops playback and emits final value immediately
    simClock.seek(scenario.SIM_END_MIN - 0.1);
    const countBeforeEnd = observed.length;
    simClock.advance(0.05); // 0.05s * 5 = 0.25 -> hits SIM_END_MIN even though dt < throttleInterval
    assert.equal(simClock.value, scenario.SIM_END_MIN);
    assert.equal(simClock.isPlaying, false);
    assert.ok(observed.length > countBeforeEnd, 'Reaching SIM_END_MIN must emit immediately');
    assert.equal(observed[observed.length - 1], scenario.SIM_END_MIN);

    unsubscribe();
    const countAfterUnsub = observed.length;
    simClock.reset();
    assert.equal(observed.length, countAfterUnsub);
  });
});

describe('Zustand simulation store (useSimStore.ts)', () => {
  it('initializes expected defaults and executes all actions immutably', () => {
    const initial = useSimStore.getState();
    assert.equal(initial.lang, 'en');
    assert.equal(initial.cameraMode, 'caribbeanWide');
    assert.equal(initial.playing, false);
    assert.equal(initial.speed, 1);
    assert.equal(initial.tMin, -5);
    assert.deepEqual(initial.layers, {
      wavefronts: true,
      labels: true,
      impactRadius: true,
      timeline: true,
      satelliteView: false,
      asteroid: true,
    });

    const prevLayersRef = initial.layers;
    initial.setLang('es');
    initial.setCameraMode('miami');
    initial.toggleLayer('satelliteView');
    initial.setQuality('low');
    initial.setPlaying(true);
    initial.setSpeed(20);
    initial.setTMin(90);

    const updated = useSimStore.getState();
    assert.equal(updated.lang, 'es');
    assert.equal(updated.cameraMode, 'miami');
    assert.notEqual(updated.layers, prevLayersRef);
    assert.equal(updated.layers.satelliteView, true);
    assert.equal(updated.layers.wavefronts, true);
    assert.equal(updated.quality, 'low');
    assert.equal(updated.playing, true);
    assert.equal(updated.speed, 20);
    assert.equal(updated.tMin, 90);
  });
});
