# Notes by Leonera Labs, for the web

A web client for your [Simplenote](https://simplenote.com) notes. It is the web version of
[Voice Notes for iOS](https://github.com/leonardoramirezr/iOS-Voice-Notes-by-Leonera-Labs), without the voice features.

- List with pinned notes first, search that ignores case and accents, and a plain text editor that saves by itself.
- Works offline and can be installed. Edits made offline are sent when the connection returns.
- Merges your edits with the ones made on other devices at the same time.
- English and Spanish, light and dark, side by side on wide screens and one screen at a time on phones.

## How it works

```
Browser ── email and code ──> login function (Neon) ──> app.simplenote.com
   │   <──────── token ───────────┘
   └── wss://api.simperium.com   every note, directly
```

The site is a static page on GitHub Pages. Notes travel directly between the browser and Simplenote.

The login needs a small function because Simplenote does not let web pages on other domains request a login code. It
only accepts the emails in `ALLOWED_EMAILS`, only answers this site, and stores and logs nothing.

The session token and a copy of the notes stay in the browser until you log out. The token gives access to the whole
account, so publish the site on a domain that you do not share with other pages.

## Publish it

1. **Neon**: create a project at [console.neon.tech](https://console.neon.tech) in a region with Functions (Ohio,
   N. Virginia, Frankfurt or Singapore), and an API key in the account settings.
2. **GitHub → Settings → Actions → General**: choose **Allow all actions and reusable workflows**. Without it GitHub
   neither tests nor publishes anything.
3. **GitHub → Settings → Secrets and variables → Actions**: add these repository secrets.

   | Secret | Value |
   |---|---|
   | `NEON_API_KEY` | The API key |
   | `NEON_PROJECT_ID` | The project ID, in the project settings of Neon |
   | `ALLOWED_EMAILS` | The Simplenote emails that can log in, separated by commas |

4. **GitHub → Settings → Pages**: choose **GitHub Actions** as the source, and set `notes.leoneralabs.com` as the custom
   domain.
5. **DNS of leoneralabs.com**: add a `CNAME` record from `notes` to `leonardoramirezr.github.io`. When GitHub has the
   certificate, turn on **Enforce HTTPS**.
6. Push to `main`, or run the **Test and deploy** workflow. It deploys the function, builds the site with its address
   and publishes it.

Without the Neon secrets the site is still published, and the login screen says that it is not set up.

To use another address, change `ALLOWED_ORIGIN` in [deploy.yml](.github/workflows/deploy.yml).

## Development

Needs Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

To log in locally, run the function too, and start the site with its address:

```bash
ALLOWED_EMAILS=you@example.com ALLOWED_ORIGIN=http://localhost:5173 npx neon dev --source functions/login.ts --port 3000
```

```bash
VITE_LOGIN_URL=http://localhost:3000 npm run dev
```

| Command | What it does |
|---|---|
| `npm run check` | Checks the types |
| `npm test` | Unit tests: text, merges, sync and the login function |
| `npm run e2e` | Browser tests against a fake Simplenote (`npx playwright install chromium` the first time) |
| `npm run build` | Builds the site in `dist` |
| `node scripts/make-icons.mjs` | Renders the PNG icons from `public/icon.svg` |

| Folder | Contents |
|---|---|
| `functions` | The login function |
| `src/lib/core` | Titles, previews, search and tags |
| `src/lib/sync` | Simperium's protocol, merges and the local database |
| `src/lib/state` | Session, routes and the list of notes |
| `src/components` | The screens |

Sync speaks the same protocol as [node-simperium](https://github.com/Simperium/node-simperium) and uses its text diff.
The queue and the merges are written here because the ones in the package can lose edits when two devices change the
same note.

This project is not affiliated with Automattic. Like the iOS app, it logs in the way the official apps do, which is not
a public API and could change.
