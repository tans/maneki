# Repository Guidelines

## Project Structure & Module Organization
`server/` hosts the Koa backend and bootstraps from `server/jst03.ts`. HTTP handlers are split across `server/routers/{client,api,admin,mine,pos}.js`; persistence code sits in `server/db.ts`; shared helpers live in `server/utils.js` with `test.ts` in the repo root for quick sanity checks. The app renders views from `server/views/` and serves static assets from `server/public/`, where Tailwind builds land under `public/css/`. Data-import utilities, QR helpers, and maintenance scripts stay in `shell/` and `server/bun/`. Deployment collateral (`nginx.conf`, `ssl/`, `restore.sh`) stays in the root.

## Build, Test, and Development Commands
1. `cd server && npm install` — installs backend dependencies (the root `package.json` only lists shared tools).
2. `cd server && NODE_ENV=development DB_URL=mongodb://... node --loader ts-node/register jst03.ts` — runs the server via ts-node so the mixed TS/JS entry can import `config.ts`; install `ts-node` if missing.
3. `npm run style` (inside `server/`) — watches `src.css` and emits `public/css/tailwind.css`.
4. `npx ts-node test.ts` — executes the lightweight utility check harness.

## Coding Style & Naming Conventions
Prettier 2.x defaults drive formatting: tabs for indentation, double quotes, trailing commas, and CommonJS requires unless a file already uses ES modules. Keep routers, data helpers, and shell utilities within their respective folders and pick descriptive filenames (`orders.router.js`, `inventory.script.js`). Shared helpers belong in `server/utils.js` so the scripts under `shell/` or `server/script/` can reuse them.

## Testing Guidelines
There is no automated suite yet, so pair each feature with targeted scripts (next to `test.ts` or in `server/script/`) and document manual verification steps in your PR. Exercise both happy-path and validation failure flows via curl/Postman examples pointed at `http://localhost:20202`, backed by an isolated Mongo database referenced by `DB_URL`. UI changes should include before/after screenshots and confirmation that Tailwind assets were rebuilt.

## Localization Guidelines
For the analytics page, replace any Chinese text with Japanese. The product targets Japanese customers, so translate Chinese expressions to Japanese wherever they appear.

## Commit & Pull Request Guidelines
Recent commits use placeholder `-` messages, so move toward short, present-tense subjects such as `fix: validate qrNo before redirect` and keep unrelated changes in separate commits. Every PR needs: a concise summary, a list of touched routes/assets, screenshots or sample payloads for UI/API updates, and a checklist for schema or `.env` changes.

## Configuration & Security Tips
`server/config.ts` pulls `DB_URL`, `HOME_URL`, `CDN_URL`, and `PHOTO_DIR`. Store these in an untracked `.env` file, rotate credentials that appear in `restore.sh`, and avoid logging secrets—use the supplied `ctx.error`/`ctx.success` helpers instead. When integrating mailers or CDNs, point to staging services and include setup notes in the PR description.
