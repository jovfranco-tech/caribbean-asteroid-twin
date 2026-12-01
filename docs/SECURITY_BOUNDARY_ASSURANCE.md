# Security Boundary Assurance — Caribbean Asteroid Twin

## 1. Architecture & Trust Boundary Summary

**Caribbean Asteroid Twin** is a **stateless, client-only 3D portfolio demonstrator** built with React, Vite, TypeScript, and Three.js (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`, `zustand`).

| Security Boundary Dimension | Verified Posture |
| --- | --- |
| Server APIs / Serverless Functions | **0** — No `/api` routes, no backend server, no RPC/GraphQL endpoints |
| Databases / Persistent Storage | **0** — No relational, document, KV, or browser-persisted user database |
| Personally Identifiable Information (PII) | **0** — No accounts, authentication, cookies, forms, telemetry collectors, or tracking pixels |
| Billing / Payments | **0** — No checkout, subscriptions, payment SDKs, or financial workflows |
| Runtime External Data Dependencies | **0** — Scenario constants are embedded (`src/data/ScenarioData.ts`) and PBR Earth textures are bundled locally under `public/textures/` |
| Secrets / API Keys | **0** — No runtime secrets, tokens, or third-party credentials in source or build output |

Because the application executes entirely in the user's browser against static assets served from CDN edge storage, there is no server-side attack surface, no credential boundary, and no user-data custody.

## 2. Responsible-Use & Fictional Simulation Controls

Because visual command-center interfaces can be misread if shown out of context, the application enforces layered responsible-use disclosures:

1. **Always-Visible Disclaimer Banner (`src/components/ui/DisclaimerBar.tsx`)**: Mounted unconditionally in `src/components/ui/UIOverlay.tsx` (cannot be toggled off by layer controls) displaying a high-contrast warning that the scenario is a fictional simulation and must never be used for emergencies, navigation, evacuation, or forecasting.
2. **Bilingual Disclosure Parity (`src/i18n/dict.ts`)**: Both English (`en`) and Spanish (`es`) dictionaries maintain strict 1:1 key parity, including full (`disclaimer`), compact (`disclaimerShort`), and confidence notices.
3. **Explicitly Labeled Scenario Constants (`src/data/ScenarioData.ts`)**: Scenario `PR-ASTEROID-01` telemetry values and arrival times are labeled as stylized/visual-only in both languages (`confidenceEn`, `confidenceEs`).
4. **Documented Metadata & Governance (`index.html`, `README.md`, `SECURITY.md`)**: Page title, meta description, repository documentation, and security policy all reinforce that the demonstrator has no scientific or operational validity.

## 3. Transport & HTTP Security Headers

Static delivery configuration in `vercel.json` enforces defense-in-depth HTTP response headers across `/(.*)`:

- `X-Content-Type-Options: nosniff` — prevents MIME-type sniffing of static JS/CSS/texture assets.
- `X-Frame-Options: DENY` — prevents clickjacking and unauthorized framing of the simulation UI.
- `Referrer-Policy: strict-origin-when-cross-origin` — limits referrer leakage on outbound links.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()` — disables unneeded sensitive browser capabilities.
- `Cross-Origin-Opener-Policy: same-origin` — isolates browsing context group against cross-origin window manipulation.

## 4. Deployment & Supply-Chain Controls

- **Controlled Git Deployment (`vercel.json`)**: `git.deploymentEnabled` explicitly gates automated branch deployments (`main: false`, `feat/sprint-003-100-closure: false`) to prevent unintended production redeploys during governance and verification sprints.
- **Zero Production Vulnerabilities**: Production dependency tree is verified via `npm audit --omit=dev` with **0 vulnerabilities** (`fflate` upgraded to `0.6.11` to remediate GHSA-px8p-9vwx-vf98).
- **Automated Verification**:
  - `npm run typecheck` — TypeScript project reference checks (`tsc -b --noEmit`).
  - `npm run build` — production bundle compilation (`tsc -b && vite build`).
  - `npm test` — Node native test suites validating geospatial math, simulation clock, scenario invariants, i18n/disclaimer/security boundaries, and live preview smoke tests.
  - `npm run verify:prod-parity` — non-invasive HTTP parity check against `https://caribbean-asteroid-twin.vercel.app`.

## 5. Vulnerability Disclosure

Security researchers and contributors must follow [`SECURITY.md`](../SECURITY.md) for responsible disclosure. Fictional scenario inaccuracies are documented product boundaries rather than security defects.
