# Self-hosting Heirloom

Heirloom runs three ways from the same code. Pick the one that fits your family:

| Flavor | Where data lives | Sign-in | Good for |
| --- | --- | --- | --- |
| **Hosted server** (Docker, e.g. Railway) | PostgreSQL + a media folder on your server | Google accounts you invite | Several people sharing one tree from any device |
| **Static site** (any static host, e.g. Cloudflare) | Each visitor's own browser (in-browser PostgreSQL) | None | One person, no server to run |
| **Desktop app** (Tauri) | The computer it is installed on | None | One person, offline |

The static site and the desktop app need no Google setup and no database. Skip to
[Static site](#static-site) or [Desktop app](#desktop-app) if that is all you want.

## Hosted server

### What you need

- A host that runs a Docker image and gives it a **persistent volume** (for photos and documents).
- **PostgreSQL 14 or newer** (16 is what CI tests against).
- A **Google OAuth client** (below).
- A public HTTPS URL for the app, for example `https://heirloom.example.com`.

The schema is created when the server first starts and upgraded automatically when a new
version starts, so there is no separate migration step. Before an upgrade the server backs the
database up on its own (see [Backups and upgrades](#backups-and-upgrades)).

### Environment variables

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `postgresql://user:password@host:5432/dbname` |
| `AUTH_SECRET` | yes | A random string: `openssl rand -base64 32`. Keep it secret and stable. The server refuses to run with the `.env.example` placeholder. |
| `AUTH_GOOGLE_ID` | yes | OAuth client ID |
| `AUTH_GOOGLE_SECRET` | yes | OAuth client secret |
| `NEXTAUTH_URL` | yes | Your public URL, e.g. `https://heirloom.example.com` |
| `AUTH_TRUST_HOST` | behind a proxy | `true` on Railway and most PaaS hosts |
| `AUTH_BOOTSTRAP_EMAIL` | first start | The Google address of the first admin (see [First sign-in](#first-sign-in)) |
| `DATA_DIR` | no | Media folder, and `backups/` inside it. The Docker image already sets `/data`. |
| `PG_BIN_DIR` | no | Folder holding `pg_dump` and `pg_restore`, when they aren't on the `PATH`. The Docker image has them. |
| `HEIRLOOM_SKIP_UPGRADE_BACKUP` | no | `true` lets a schema upgrade go ahead without its backup. Only for a start that a failed backup is blocking. |
| `MEDIA_TREE_QUOTA_BYTES` | no | Starting media limit per person, across every tree they own. Default 500 MB. Once an admin saves a default on the Admin page's Storage tab, that wins (ADR 0055). |
| `DEBUG_LOGS` | no | `true` for verbose operational logs while debugging |
| `SOURCE_URL` | if you change the code | Where people can get your copy's source. Read at build time; see [Source code link](#source-code-link). |
| `HEIRLOOM_HOSTED` | no | `true` makes the About page say "Hosted server" instead of "Self-hosted server". Read at build time. |

[`.env.example`](.env.example) documents every variable, including the optional map style ones.

### Google OAuth client

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a project
   (or pick one).
2. Go to **Google Auth Platform** (older consoles: **APIs & Services → OAuth consent screen**):
   - **Branding:** an app name and your support email. For the **privacy policy link** use
     `https://heirloom.example.com/privacy`: Heirloom serves that page to anyone, signed in or
     not, and Google asks for it before you publish the app.
   - **Audience:** choose **External**. While the app is in **Testing**, only the addresses
     you add under **Test users** can sign in, which is fine for a family. To skip that list,
     **Publish** the app; Heirloom only asks for the basic `openid email profile` scopes, which
     need no Google verification.
3. **Clients → Create client → Web application**:
   - **Authorized JavaScript origins:** `https://heirloom.example.com` (and
     `http://localhost:3000` for local development).
   - **Authorized redirect URIs:** `https://heirloom.example.com/api/auth/callback/google`
     (and `http://localhost:3000/api/auth/callback/google`).
4. Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.

You do not need to enable any Google API. (Old guides say "enable the Google+ API"; it was
retired and is not needed.)

### First sign-in

Who may sign in is stored in the database and managed on the **Members** page, which only
admins see.

1. Set `AUTH_BOOTSTRAP_EMAIL` to your own Google address and start the app.
2. Sign in with that account. Whenever there is no admin, that address becomes one.
3. Invite everyone else from **Members**.

A production server with no members and no bootstrap address lets nobody in.

### Three ways to get the server

- **The release image** (simplest): every release publishes `ghcr.io/goombario/heirloom`,
  tagged with its version (`1.3.0`), its minor line (`1.3`) and `latest`. Test builds are
  tagged `1.3.0-rc.1` and never become `latest`. Nothing to build, and no fork.
- **A fork you build yourself**: for changes of your own. Railway or Docker builds it from the
  `Dockerfile`. Point `SOURCE_URL` at your fork so the About page links your code.
- **The [Railway template](https://railway.com/deploy/heirloom)**: one click on Railway. It runs
  the release image with a PostgreSQL service and a `/data` volume; you fill in the Google client
  and your own address. See [Option A](#option-a-railway).

The image carries no secrets and no settings: everything below comes from its environment
variables. It is built for `linux/amd64`.

### Option A: Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/heirloom)

**With the template.** Click the button, then fill in `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` and
`AUTH_BOOTSTRAP_EMAIL` (see [Google OAuth client](#google-oauth-client)); everything else is set
for you, including a generated `AUTH_SECRET` and `NEXTAUTH_URL` from the service's Railway domain.
After the first deploy, add that domain to the Google client (its origin and
`https://<domain>/api/auth/callback/google`), then sign in with the bootstrap address.

- **New releases:** the template pins the image to the current release line (`1.3`), so a
  redeploy takes that line's fixes. To have them applied without redeploying by hand, turn on
  automatic image updates in the Heirloom service's settings, with a maintenance window. Railway's
  template update feature does not cover image-based services. To move to the
  next line, back up first, then change the tag (for example to `1.4`) under the service's Source.
- **Your own copy:** to run changes of your own, fork this repository and switch the Heirloom
  service's source from the image to your fork. Postgres and the `/data` volume stay as they are.

**By hand.** The template does the following, if you would rather set it up yourself:

1. Create a Railway project and add the **PostgreSQL** service. Railway provides its
   `DATABASE_URL`; reference it from the app service as `${{Postgres.DATABASE_URL}}`.
2. Add the app service. Either **Docker Image** with `ghcr.io/goombario/heirloom:1.3`
   (Railway can update it as new `1.3.x` images appear, under the service's settings), or
   **GitHub Repo** with your fork, which Railway builds with the `Dockerfile`. A public repository
   you don't have contributor access to can't auto-deploy on Railway, so use the image rather
   than pointing at the upstream repository.
3. Attach a **volume** to the app service, mounted at `/data`.
4. Set the variables from the table above, with `AUTH_TRUST_HOST=true`.
5. Generate a domain under **Settings → Networking**, put it in `NEXTAUTH_URL`, and add it to
   the Google OAuth client.

**Infrastructure as Code (optional).** Railway can manage the service from a
`.railway/railway.ts` file in your fork (the `railway` npm package, Railway CLI 5.42.1+): declare
the app service, its GitHub source and the `/data` volume, keep Postgres in the dashboard, and
run `railway config plan` before `railway config apply`. Two rules from experience: every
variable set on the service must be listed in the file as `preserve()` or the plan refuses to
run, and anything you leave out of a declared service plans as removed, not untouched.

**Keep your fork's deploy private if your instance is private.** Railway posts each deploy's
status, including the site address, on the commit it built. On a public fork that address is
public. Deploy from a private repository, or from a workflow that does not let Railway watch
the public one.

### Option B: any Docker host

```bash
docker network create heirloom

docker run -d --name heirloom-db --network heirloom \
  -e POSTGRES_USER=heirloom -e POSTGRES_PASSWORD=change-me -e POSTGRES_DB=heirloom \
  -v heirloom-pg:/var/lib/postgresql/data \
  postgres:16-alpine

docker pull ghcr.io/goombario/heirloom:latest   # or: docker build -t heirloom . from a fork

docker run -d --name heirloom --network heirloom -p 3000:3000 \
  -e DATABASE_URL=postgresql://heirloom:change-me@heirloom-db:5432/heirloom \
  -e AUTH_SECRET="$(openssl rand -base64 32)" \
  -e AUTH_GOOGLE_ID=your-client-id \
  -e AUTH_GOOGLE_SECRET=your-client-secret \
  -e NEXTAUTH_URL=https://heirloom.example.com \
  -e AUTH_TRUST_HOST=true \
  -e AUTH_BOOTSTRAP_EMAIL=you@example.com \
  -v heirloom-media:/data \
  ghcr.io/goombario/heirloom:latest
```

Put a reverse proxy with HTTPS (Caddy, nginx, Traefik) in front of port 3000. Generate
`AUTH_SECRET` once and keep it; changing it signs everyone out.

The container starts as root only to fix ownership of `/data`, then runs the app as an
unprivileged user.

### Backups and upgrades

- Back up **both** the database (`pg_dump`) and the media volume (`/data`). One without the
  other is incomplete.
- **Tools → Import/export** exports the tree as GEDCOM with its media, which any genealogy
  program can read. It is a good second copy, not a replacement for a database backup.
- To upgrade, pull the new image (or the new code) and redeploy. Pinning a minor line such as
  `1.3` takes its fixes without jumping to the next release on its own. Schema upgrades run on
  start and are not reversed by rolling back the code.

#### The backup before a schema upgrade

From 1.4.0, when a new release is about to upgrade a database that holds data, the server first
writes a `pg_dump` of it to `DATA_DIR/backups/` (`/data/backups/` in the Docker image), named like
`pre-upgrade-v78-to-v79-20261203T051500Z.dump`. It reads the file back before upgrading, and the
log says where it is. A database from before 1.4.0 has no version yet, so its file says
`unversioned`. Only the database is in it: schema upgrades don't touch the media in `/data`.

- **It is kept until you delete it.** Each one is about the size of your database, without media.
  It lives on the same volume as your media, so copy it somewhere else if you want it to survive
  losing the volume.
- **If the backup fails** (a full disk, or `pg_dump` missing when running from source), the server
  stops before changing anything and the log says why. Fix the cause and start again. To upgrade
  without a backup, set `HEIRLOOM_SKIP_UPGRADE_BACKUP=true` for that one start.
- **Running from source** needs `pg_dump` and `pg_restore` at least as new as your PostgreSQL
  server, on the `PATH` or in `PG_BIN_DIR`. `npm run db:init` takes the same backup. Under
  `next dev` a failed backup is only a warning.
- **A start killed during the backup** (a host health check giving up, say) leaves nothing
  upgraded; the next start removes the unfinished `.partial` file and backs up again.
- **An older release refuses an upgraded database.** From 1.4.0, starting a release whose schema
  is older than the database's stops with a message, instead of running on tables it doesn't know.

To go back to the release you upgraded from:

1. Stop Heirloom.
2. Restore the backup into an empty database, either a new one or the old one emptied
   (`DROP DATABASE` and `CREATE DATABASE`, which loses everything written since the upgrade):

   ```bash
   pg_restore --no-owner --no-privileges --file=- pre-upgrade-v78-to-v79-….dump \
     | grep -v '^SET transaction_timeout' \
     | psql --single-transaction -v ON_ERROR_STOP=1 --quiet --dbname="$DATABASE_URL"
   ```

   `--single-transaction` with `ON_ERROR_STOP` leaves the database empty rather than half
   filled if anything fails. The `grep` drops one setting that PostgreSQL 17 and newer tools
   write and PostgreSQL 16 and older servers reject; on a newer server it changes nothing. The
   image has these tools: `docker exec -it heirloom sh` opens a shell where `$DATABASE_URL` is
   already set, and the file is in `/data/backups/`.
3. Start the release you upgraded from, pinned to that version.


## Static site

The static build runs entirely in the browser, with PostgreSQL compiled to WebAssembly and
data in the browser's storage. There is no server, no sign-in and no sharing: each browser
holds its own tree.

```bash
npm ci
npm run build:static   # writes ./out
```

Serve `./out` from any static host with a single-page-app fallback to `index.html`. For
Cloudflare, see [docs/cloudflare-pages-setup.md](docs/cloudflare-pages-setup.md). To serve
from a subpath, set `NEXT_PUBLIC_BASE_PATH` before building.

Browser storage can be cleared, so back up regularly from the backup button in the top bar
(or **Options**). Optional Google Drive
backup needs only a public OAuth client ID: see
[docs/drive-backup-setup.md](docs/drive-backup-setup.md).

## Desktop app

The desktop app wraps the static build in a native window with [Tauri](https://tauri.app/).
Build steps, platform prerequisites and release notes are in
[docs/desktop-tauri.md](docs/desktop-tauri.md).

## Source code link

Heirloom is licensed under the GNU AGPL-3.0-or-later. If you run a modified copy for other people, the
licence asks you to offer them its source. The About page (from the foot of the account menu, the
phone menu, and the sign-in page) shows a "Source code" link taken from `SOURCE_URL` at build
time. Point it at your fork, for example `SOURCE_URL=https://example.org/you/heirloom`, in your
host's build variables (the Docker build reads it as a build argument; static and desktop builds
read it from the environment). When it is unset the link points at the upstream repository,
https://github.com/Goombario/Heirloom, which is right only while you run the code unchanged.

## Privacy

Heirloom holds private family data. Apart from Google sign-in, the only outside services the app
calls are map tiles (OpenFreeMap by default; set `NEXT_PUBLIC_MAP_STYLE_URL` to self-host) and
place search (the Photon geocoder at photon.komoot.io), and those only send map positions and
place names you search for. The app's own `/privacy` page says the same to your members, in
English, French and Russian; it names no operator, so put your contact address in Google's
consent screen form. Never commit a `.env` file, a database dump or a family GEDCOM to a fork.
