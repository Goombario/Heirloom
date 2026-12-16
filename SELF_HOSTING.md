# Self-hosting Heirloom

Heirloom runs three ways from the same code. Pick the one that fits your family:

| Flavor | Where data lives | Sign-in | Good for |
| --- | --- | --- | --- |
| **Hosted server** (Docker, e.g. Railway) | PostgreSQL + a media folder on your server | Google, Microsoft or an organization's own accounts you invite | Several people sharing one tree from any device |
| **Static site** (any static host, e.g. Cloudflare) | Each visitor's own browser (in-browser PostgreSQL) | None | One person, no server to run |
| **Desktop app** (Tauri) | The computer it is installed on | None | One person, offline |

The static site and the desktop app need no Google setup and no database. Skip to
[Static site](#static-site) or [Desktop app](#desktop-app) if that is all you want.

## Hosted server

### What you need

- A host that runs a Docker image and gives it a **persistent volume** (for photos and documents).
- **PostgreSQL 14 or newer** (16 is what CI tests against).
- At least one **sign-in provider**: a Google OAuth client, a Microsoft app registration, or
  an organization's own OpenID Connect login (see [Sign-in providers](#sign-in-providers)).
- A public HTTPS URL for the app, for example `https://heirloom.example.com`.

The schema is created when the server first starts and upgraded automatically when a new
version starts, so there is no separate migration step. Before an upgrade the server backs the
database up on its own (see [Backups and upgrades](#backups-and-upgrades)).

### Environment variables

| Variable | Required | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | `postgresql://user:password@host:5432/dbname` |
| `AUTH_SECRET` | yes | A random string: `openssl rand -base64 32`. Keep it secret and stable. The server refuses to run with the `.env.example` placeholder. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | for Google | Google OAuth client ID and secret ([Google](#google)) |
| `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET` | for Microsoft | Microsoft app registration's client ID and secret ([Microsoft](#microsoft)) |
| `AUTH_MICROSOFT_ENTRA_ID_ISSUER` | no | Which Microsoft accounts may sign in. Default: any work, school or personal account. |
| `AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS` | no | Microsoft tenants whose addresses you trust for invitations; `personal` means personal accounts |
| `AUTH_OIDC_ISSUER`, `AUTH_OIDC_ID`, `AUTH_OIDC_SECRET` | for an organization's login | Its issuer URL, client ID and secret ([An organization's own login](#an-organizations-own-login-openid-connect)) |
| `AUTH_OIDC_NAME` | no | The name on its button, e.g. `Northfield Archives` |
| `AUTH_OIDC_TRUST_EMAIL` | no | `true` when that login only hands out addresses its organization controls |
| `NEXTAUTH_URL` | yes | Your public URL, e.g. `https://heirloom.example.com` |
| `AUTH_TRUST_HOST` | behind a proxy | `true` on Railway and most PaaS hosts |
| `AUTH_REDIRECT_TO_CANONICAL` | no | `true` sends visits on any other address (an old domain after a move) to the same page on `NEXTAUTH_URL`, the only address sign-in works on |
| `AUTH_BOOTSTRAP_EMAIL` | first start | The email address of the first admin (see [First sign-in](#first-sign-in)) |
| `ADMIN_NOTIFY_URL` | no | A webhook that pings admins when a member asks for someone to be added. Off when unset. See [Admin notifications](#admin-notifications-optional). |
| `ADMIN_NOTIFY_FORMAT` | no | `ntfy`, `discord`, `slack` or `json`, when the URL doesn't say which (a self-hosted ntfy, say) |
| `DATA_DIR` | no | Media folder, and `backups/` inside it. The Docker image already sets `/data`. |
| `PG_BIN_DIR` | no | Folder holding `pg_dump` and `pg_restore`, when they aren't on the `PATH`. The Docker image has them. |
| `HEIRLOOM_SKIP_UPGRADE_BACKUP` | no | `true` lets a schema upgrade go ahead without its backup. Only for a start that a failed backup is blocking. |
| `MEDIA_TREE_QUOTA_BYTES` | no | Starting media limit per person, across every tree they own. Default 500 MB. Once an admin saves a default on the Admin page's Storage tab, that wins (ADR 0055). |
| `DATABASE_POOL_MAX` | no | Most database connections the server opens at once. Default 8; raise it only for many people using one server at the same time. |
| `DEBUG_LOGS` | no | `true` for verbose operational logs while debugging |
| `SOURCE_URL` | if you change the code | Where people can get your copy's source. Read at build time; see [Source code link](#source-code-link). |
| `HEIRLOOM_HOSTED` | no | `true` makes the About page say "Hosted server" instead of "Self-hosted server". Read at build time. |

[`.env.example`](.env.example) documents every variable, including the optional map style ones.

### Sign-in providers

Set up one or more. The sign-in page shows a button for each one whose settings are filled in,
and only those: Google first, then Microsoft, then the organization's login. With none set up it
says the site isn't ready for signing in.

Whatever the provider, who may sign in is the **Members** list. A person is invited by email
address. The first time they sign in, the address the provider gives must match the invitation,
and the provider must vouch for it (see [Which addresses count](#which-addresses-count)). From
then on Heirloom knows them by that sign-in, not by the address.

#### Google

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and create a project
   (or pick one).
2. Go to **Google Auth Platform** (older consoles: **APIs & Services → OAuth consent screen**):
   - **Branding:** an app name and your support email. For the **privacy policy link** use
     `https://heirloom.example.com/privacy`: Heirloom serves that page to anyone, signed in or
     not, and Google asks for it before you publish the app.
   - **Audience:** choose **External**. While the app is in **Testing**, only the addresses
     you add under **Test users** can sign in, which is fine for a family. To skip that list,
     **Publish** the app; Heirloom only asks for the basic `openid email profile` scopes, which
     need no Google verification. Leave the **logo** empty: uploading one starts Google's brand
     verification, which needs a domain you own and holds up publishing until it passes.
3. **Clients → Create client → Web application**:
   - **Authorized JavaScript origins:** `https://heirloom.example.com` (and
     `http://localhost:3000` for local development).
   - **Authorized redirect URIs:** `https://heirloom.example.com/api/auth/callback/google`
     (and `http://localhost:3000/api/auth/callback/google`).
4. Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.

**Changing the site's address** (a new Railway domain or a custom one): set `NEXTAUTH_URL` to the
new address and add its origin and `/api/auth/callback/google` redirect URI to the client. Sign-in
sends Google the callback built from `NEXTAUTH_URL`, so while it still names the old address,
signing in on the new one lands on the old one or fails. Only the address in `NEXTAUTH_URL`
can sign in.

You do not need to enable any Google API. (Old guides say "enable the Google+ API"; it was
retired and is not needed.)

#### Microsoft

For work and school accounts (Microsoft Entra ID) and personal Microsoft accounts (Outlook.com,
Hotmail, Xbox).

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), go to **App
   registrations → New registration**.
   - **Supported account types:** "Any Entra ID tenant + personal Microsoft accounts" for
     everyone, or "This organizational directory only" for one organization.
   - **Redirect URI:** platform **Web**, `https://heirloom.example.com/api/auth/callback/microsoft-entra-id`
     (add `http://localhost:3000/api/auth/callback/microsoft-entra-id` for local development).
2. Under **Certificates & secrets**, add a client secret. Copy its **Value** into
   `AUTH_MICROSOFT_ENTRA_ID_SECRET`, and the **Application (client) ID** from **Overview** into
   `AUTH_MICROSOFT_ENTRA_ID_ID`. Secrets expire: note the date and replace it before then.
3. Under **Token configuration → Add optional claim → ID**, add `email` and `xms_edov`. The
   second tells Heirloom whether the address's domain is verified by the account's own
   organization, which is what lets a work address claim an invitation.
4. If you chose one organization, set `AUTH_MICROSOFT_ENTRA_ID_ISSUER` to
   `https://login.microsoftonline.com/<Directory (tenant) ID>/v2.0`. Leave it unset for any
   account. `.../organizations/v2.0` allows work and school accounts only, and
   `.../consumers/v2.0` personal accounts only.

Heirloom asks only for `openid profile email`, so no admin consent and no Microsoft Graph
permission are needed. Heirloom knows each person by the app's own id for them, so keep the
same app registration: a new one signs every Microsoft member out for good, and they need
inviting again.

#### An organization's own login (OpenID Connect)

For an archive, society or school that runs its own login (Keycloak, Authentik, Okta, Auth0,
Google Workspace, and others that speak OpenID Connect). Ask its administrator for a client of
the confidential (web) type with:

- **Redirect URI:** `https://heirloom.example.com/api/auth/callback/oidc`
- **Scopes:** `openid profile email`

Then set `AUTH_OIDC_ISSUER` to the issuer URL (the address in front of
`/.well-known/openid-configuration`), `AUTH_OIDC_ID` and `AUTH_OIDC_SECRET` to the client's id
and secret, and `AUTH_OIDC_NAME` to the name people know it by. The button reads "Sign in with"
and that name. One organization's login per instance.

Heirloom files these sign-ins under the issuer. Pointing `AUTH_OIDC_ISSUER` at another
organization later doesn't carry anyone over: invite them again.

#### Which addresses count

An invitation is claimed by email, so the address has to be one the provider vouches for. A work
address in Microsoft or an organization's login is typed in by that organization's admin, and
another organization could type in yours; Heirloom doesn't take it on trust.

- **Google:** addresses Google has verified.
- **Microsoft:** an address whose domain its own organization verified (the `xms_edov` claim
  from step 3 above), or any address from a tenant listed in
  `AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS` (comma-separated tenant ids). Personal accounts
  carry no such claim, so add `personal` to that list to let them claim invitations:
  `AUTH_MICROSOFT_ENTRA_ID_TRUSTED_TENANTS=personal`.
- **An organization's login:** addresses it marks `email_verified`. If it doesn't send that
  flag but only gives out addresses it controls, set `AUTH_OIDC_TRUST_EMAIL=true`.

Listing a tenant, or setting `AUTH_OIDC_TRUST_EMAIL`, trusts every address that tenant or
issuer can hand out, guest and outside-domain accounts included. Only do it for an organization
whose admins you trust with your invitations.

Someone whose address doesn't count sees "That account isn't on this site's list". This also
applies to `AUTH_BOOTSTRAP_EMAIL`.

A person already on the list keeps signing in the way they first did. An address that already
belongs to someone with another sign-in can't claim a new invitation, so one person can't take
over another's history by signing in a second way (ADR 0061, ADR 0062).

### First sign-in

Who may sign in is stored in the database and managed on the **Members** page, which only
admins see.

1. Set `AUTH_BOOTSTRAP_EMAIL` to your own address and start the app.
2. Sign in with that account. Whenever there is no admin, that address becomes one.
3. Invite everyone else from **Members**.

A production server with no members and no bootstrap address lets nobody in.

### Admin notifications (optional)

When a member shares a tree with an address that isn't a member yet, the share asks
an admin to add them: admins see a red dot and the request on the **Admin** page. To
also get a ping on your phone or in a chat channel, set `ADMIN_NOTIFY_URL`. Leave it
unset and nothing is sent.

**What is sent:** one line, `1 new request from Ellen on Heirloom`, with the asking
member's first name and a link to the Admin page (built from `NEXTAUTH_URL`). The
address they asked for, surnames and tree names never leave the server. It is sent
once per newly asked-for address, right after the share is saved; a second share to
the same address doesn't ping again. If the webhook is down or slow (5 seconds), the
ping is dropped and logged, and sharing is not affected. There are no retries.

The URL must use `https`. The format comes from the URL:

| Service | `ADMIN_NOTIFY_URL` | Notes |
| --- | --- | --- |
| [ntfy](https://ntfy.sh) phone app | `https://ntfy.sh/heirloom-k3v9q2…` | Install the ntfy app and subscribe to the same topic. Anyone who knows a topic name on ntfy.sh can read it, so make it long and random (`openssl rand -hex 16`), or run your own ntfy server and set `ADMIN_NOTIFY_FORMAT=ntfy`. |
| Discord | `https://discord.com/api/webhooks/…` | Channel settings → Integrations → Webhooks → New webhook → Copy URL |
| Slack or Mattermost | `https://hooks.slack.com/services/…` | An incoming webhook for a channel. For Mattermost, also set `ADMIN_NOTIFY_FORMAT=slack`. |
| Anything else | your URL | Gets a JSON POST: `{ "event": "member_request", "message": "…", "url": "https://…/members" }`. Works with Home Assistant, n8n and similar. |

To test it, share a tree with an address that isn't a member while signed in as a
member who isn't an admin. An admin's own shares don't ask anyone.

### Three ways to get the server

- **The release image** (simplest): every release publishes `ghcr.io/goombario/heirloom`,
  tagged with its version (`1.4.0`), its minor line (`1.4`) and `latest`. Test builds are
  tagged `1.4.0-rc.1` and never become `latest`. Nothing to build, and no fork.
- **A fork you build yourself**: for changes of your own. Railway or Docker builds it from the
  `Dockerfile`. Point `SOURCE_URL` at your fork so the About page links your code.
- **The [Railway template](https://railway.com/deploy/heirloom)**: one click on Railway. It runs
  the release image with a PostgreSQL service and a `/data` volume; you fill in a sign-in provider
  and your own address. See [Option A](#option-a-railway).

The image carries no secrets and no settings: everything below comes from its environment
variables. It is built for `linux/amd64`.

### Option A: Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/heirloom)

**With the template.** Click the button, then fill in `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` and
`AUTH_BOOTSTRAP_EMAIL` (see [Google](#google); add the Microsoft or OpenID Connect variables
afterwards under **Variables** if you use those instead or as well); everything else is set
for you, including a generated `AUTH_SECRET` and `NEXTAUTH_URL` from the service's Railway domain.
After the first deploy, add that domain to each sign-in provider (for Google its origin and
`https://<domain>/api/auth/callback/google`), then sign in with the bootstrap address.

- **New releases:** the template pins the image to the current release line (`1.4`), so a
  redeploy takes that line's fixes. To have them applied without redeploying by hand, turn on
  automatic image updates in the Heirloom service's settings, with a maintenance window. Railway's
  template update feature does not cover image-based services. To move to the
  next line, back up first, then change the tag (for example to `1.5`) under the service's Source.
- **Your own copy:** to run changes of your own, fork this repository and switch the Heirloom
  service's source from the image to your fork. Postgres and the `/data` volume stay as they are.

**By hand.** The template does the following, if you would rather set it up yourself:

1. Create a Railway project and add the **PostgreSQL** service. Railway provides its
   `DATABASE_URL`; reference it from the app service as `${{Postgres.DATABASE_URL}}`.
2. Add the app service. Either **Docker Image** with `ghcr.io/goombario/heirloom:1.4`
   (Railway can update it as new `1.4.x` images appear, under the service's settings), or
   **GitHub Repo** with your fork, which Railway builds with the `Dockerfile`. A public repository
   you don't have contributor access to can't auto-deploy on Railway, so use the image rather
   than pointing at the upstream repository.
3. Attach a **volume** to the app service, mounted at `/data`.
4. Set the variables from the table above, with `AUTH_TRUST_HOST=true`.
5. Generate a domain under **Settings → Networking**, put it in `NEXTAUTH_URL`, and add it to
   each sign-in provider's redirect URIs.
6. Under **Settings → Deploy**, set the healthcheck path to `/api/desktop`. The server backs up
   and upgrades the database before it answers, so a deploy is marked live only once the
   upgrade has finished, and one that fails to start shows as failed. Railway waits 300
   seconds by default; for a large tree, raise `RAILWAY_HEALTHCHECK_TIMEOUT_SEC`.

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
  `1.4` takes its fixes without jumping to the next release on its own. Schema upgrades run on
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

Heirloom holds private family data. Apart from the sign-in providers you set up, the only outside services the app
calls are map tiles (OpenFreeMap by default; set `NEXT_PUBLIC_MAP_STYLE_URL` to self-host) and
place search (the Photon geocoder at photon.komoot.io), and those only send map positions and
place names you search for. If you set `ADMIN_NOTIFY_URL`, the app also sends that address a member's first name and a link to your Admin page when they ask for someone to be added ([Admin notifications](#admin-notifications-optional)). The app's own `/privacy` page says the same to your members, in
English, French and Russian; it names no operator, so put your contact address in Google's
consent screen form (or your Microsoft app registration's branding). Never commit a `.env` file, a database dump or a family GEDCOM to a fork.
