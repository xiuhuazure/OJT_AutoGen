# OJT AutoGen

A local-first desktop app that turns a student's **daily OJT notes** into formal, consistently
formatted academic records: Daily Time Record (DTR), daily and weekly training journals, weekly
accomplishment reports, workplace evidence reports, the final Narrative Report, practicum portfolio,
defense presentation, and a final submission package. Everything is kept in a workspace folder on
the student's own computer.

The daily workflow is built to take a few minutes:

1. **Today** shows what is due, with a quick-entry box.
2. **Daily Journal**: confirm attendance (prefilled from your schedule), write informal notes,
   *Organize into journal*, review the first-person narrative, and *Confirm day*.
3. **Journal & Reports → Export weekly photo journal** produces the only weekly adviser handoff. Add captioned photos in Evidence first.
4. **DTR copies** exports personal reference copies at 100, 250, and 500 confirmed hours; Sir David, the owner, sends the official DTR.
5. **Final report** compiles one accomplishment report after the weekly journals are complete.
   (`_v001`, `_v002`…). Earlier versions are never overwritten.

Holidays, leave, and closures are **calendar blocks**. They change the expected workdays and
silence reminders, but they never add hours. Signatures, attendance, supervisor feedback,
company facts, and personal reflections are never invented.

## Stack

| Layer | Technology |
|---|---|
| Desktop shell | Tauri 2 (Rust): validated workspace commands, OS keychain (`keyring`), SMTP (`lettre`), tray, autostart, notifications |
| UI | React 19 + TypeScript + Vite, zustand state, hash router |
| Database | SQLite (sql.js / WASM), persisted atomically as one file in the app-data folder |
| Documents | One `AcademicDocument` model rendered to DOCX (`docx`) and PDF (`pdfmake`); DTR also XLSX (`exceljs`); defense PPTX (`pptxgenjs`); ZIP (`jszip`) |
| Optional AI | Anthropic SDK or any OpenAI-compatible endpoint. Off by default; requires consent; every output is a draft |
| Tests | Vitest (unit + integration with real files), Playwright E2E, `cargo test` |

## Getting started

Prerequisites: Node 20+, and for the desktop app, Rust stable plus the
[Tauri 2 system prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
```

Run the full desktop app (development):

```bash
npm run desktop:dev
```

Build installers (`.msi`/`.exe`, `.dmg`/`.app`, `.deb`/`.AppImage`/`.rpm`):

```bash
npm run desktop:build
```

Run in a normal browser without Rust. The Vite **dev bridge** writes real files to disk; secrets
and SMTP are unavailable in this mode:

```bash
npm run dev
```

## Web version (Cloudflare Pages)

The Today screen opens in a focused daily view: check attendance (5 minutes), capture notes (10 minutes), and review, add photos and confirm (15 minutes). These are planning estimates. Use **Show full dashboard** for progress and upcoming items; the preference is remembered on this browser.

New document exports include **DOCX, PDF, TXT and standalone HTML**. Find them in **Downloads & Backups**, filter by format, download or share a file, and enable earlier versions when needed. **Edit source** returns weekly journals to the in-app editor. Upload a DOCX to Google Drive and open it in Google Docs to collaborate using Google's sharing controls. Shared live editing and public document links are not hosted by this local-storage app. TXT includes photo captions; HTML embeds the photos.

The same app also runs as a website. Nothing is uploaded: the database is kept in the browser
(IndexedDB). In Chrome and Edge, documents are saved to a folder the student picks. Other browsers
keep them in browser storage and download a file when you open it. Website AI drafting is available after the owner activates the protected Worker endpoint; users must opt in and supply the access key for their session. See [Website AI setup](docs/WEBSITE_AI.md). Provider API keys and email
reminders use the desktop app's credential store. Reminders fire
only while the tab is open.

**Cloudflare Workers** (recommended): `wrangler.jsonc` serves `dist/` as static assets. Deploy
from your machine with `npx wrangler login`, then `npm run deploy:web`. Or connect the repository
in the dashboard (Workers & Pages → Create → Import a repository), with build command
`npm run build` and deploy command `npx wrangler deploy`.

**Cloudflare Pages** Git integration works too, with these settings:

| Setting | Value |
|---|---|
| Framework preset | None (or Vite) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | from `.node-version` (22) |

`public/_headers` sets the Content-Security-Policy and caching. Test the built site with:

```bash
npm run test:web
```

## Tests and checks

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
cd src-tauri && cargo test
```

`npm run qa:documents` runs the Week 1 acceptance suite and keeps the generated workspace (it
prints `QA_DIR=…`) so you can inspect the DOCX, PDF, and XLSX output.

## DEMO DATA

On first run, choose **Explore with DEMO DATA**. Demo mode has its own database
(`ojt_autogen_DEMO.sqlite`) and its own `…_DEMO` workspace. A striped banner shows on every
screen. The sample is Week 1 (December 14–18, 2026): 40.0 of 500 hours, 460 remaining, 8%.
Select **Return to my records** to leave demo mode.

## Documentation

See [`docs/`](docs/). Start with the [User Guide](docs/USER_GUIDE.md), the
[Architecture](docs/ARCHITECTURE.md), and the [Test Plan](docs/TEST_PLAN.md).
