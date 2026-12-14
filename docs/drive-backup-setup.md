# Google Drive backup — self-hoster setup

The static/local-first build (PGlite in the browser: `dev:static`, the Cloudflare
deployment, and the Tauri desktop app) can back up its database to the user's own
Google Drive and restore from it. The feature is **manual backup/restore, not
sync**, and it is **entirely opt-in**: it renders only when
`NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` is set at build time (in the desktop app,
the desktop client pair: see [Desktop app](#desktop-app-windows-and-linux)). Without it, the app
works normally with file-based backup/restore and no Google Cloud account is
needed.

The hosted PostgreSQL build ignores this variable — Drive backup is a
local-build feature only (`DRIVE_ENABLED` in `lib/data/drive/config.ts` requires
`DATA_MODE === 'local'`).

## What you get

- A **Connect Google Drive** option in the app's backup panel
- Backups uploaded to a visible **`Heirloom`** folder in the user's Drive
- Retention of the **last 10 backups** (older ones are pruned after each upload)
- Restore from any listed backup into the current browser/device

## Security model (why no secret is involved)

The app uses [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/overview)
(GIS) **token flow in the browser** — there is no server component and no client
secret. The client ID is a public identifier (that's why the env var is
`NEXT_PUBLIC_`); the only credential is a short-lived access token Google issues
directly to the signed-in user's browser session.

The requested scope is **`https://www.googleapis.com/auth/drive.file`** — the app
can only see and touch files *it created*, never the rest of the user's Drive.
This scope is classified by Google as **non-sensitive**, so no security
assessment (CASA) and no verification fee are required.

## Google Cloud setup (one-time, ~10 minutes)

1. **Create a project** at <https://console.cloud.google.com/> (or reuse one —
   the same project as your NextAuth OAuth credentials is fine).
2. **Enable the Google Drive API**: *APIs & Services → Library → Google Drive
   API → Enable*.
3. **Configure the OAuth consent screen** (*APIs & Services → OAuth consent
   screen*):
   - User type: **External** (unless you have a Workspace org).
   - Fill in the app name and support/developer emails.
   - **Privacy policy link:** `<site>/privacy`, for example
     `https://heirloom.example.workers.dev/privacy`. Every build serves that page
     (no sign-in needed), and Google wants it before you can publish. Google expects
     it on one of the project's *Authorized domains*.
   - Scopes: add `.../auth/drive.file` (non-sensitive).
   - While the consent screen is in **Testing** status, only email addresses you
     add as *Test users* can connect — add yourself. For a personal self-host
     you can stay in Testing forever; **Publish** only if other people will use
     your deployment.
   - In Testing, Google shows a **"Google hasn't verified this app"** screen;
     test users can click *Continue*. Publishing removes the screen because
     `drive.file` is non-sensitive, so no verification review is needed.
   - To publish, open **Audience → Publish app**; the status turns *In
     production* at once. Leave the **logo** empty: uploading one starts
     *brand verification*, which needs a domain you own (not `*.workers.dev`)
     and blocks publishing until Google approves it. The **home page** and
     **terms of service** links are optional; Heirloom has no terms page.
4. **Create the client ID** (*APIs & Services → Credentials → Create
   credentials → OAuth client ID*):
   - Application type: **Web application**.
   - **Authorized JavaScript origins** — add every origin the static build is
     served from (the GIS token flow validates origins; there are **no redirect
     URIs** to configure):
     - `http://localhost:3010` (local `npm run dev:static`)
     - your Cloudflare URL, e.g. `https://your-app.your-subdomain.workers.dev`
     - any custom domain you add later. Whenever the site's address changes,
       add the new origin here; Google can take a few minutes to apply it.
   - Copy the generated client ID (`…apps.googleusercontent.com`).
   - You can reuse the hosted build's NextAuth client instead, but a separate
     client is simpler to reason about: the Drive one is public and listed in
     the static bundle, while the NextAuth one carries a secret, so each can be
     rotated or deleted without breaking the other.
5. **Set the env var and build**:

   ```bash
   # .env.local (or your CI build environment)
   NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
   ```

   Because the variable is inlined at **build time**, it must be present when
   `npm run build:static` (or `dev:static`) runs — setting it on a running
   deployment does nothing until the next build.

   - **Locally:** restart `dev:static` after editing `.env.local`.
   - **Cloudflare:** add it as a *Build* variable (Settings → Variables &
     Secrets → Build), not a runtime one, then rebuild.
   - **After a deploy:** the service worker can keep serving the previous
     bundle. Reload twice, or test in a private window, before concluding the
     variable didn't take.

## Verifying it works

1. `npm run dev:static`, open <http://localhost:3010>.
2. Open the backup panel (Options → Local data). A **Google Drive** section
   appears alongside file backup.
3. Connect, approve the consent prompt, and run a backup — a `Heirloom` folder
   with the backup file appears in that Google account's Drive.

## Desktop app (Windows and Linux)

The desktop app can't use the browser token flow above: Google refuses to sign
in inside an app's webview, and it rejects the webview's own origin
(`http://tauri.localhost` on Windows, `tauri://localhost` on Linux). So the
desktop app signs in the way Google documents for
[desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app):

1. **Connect** opens Google's page in the system browser.
2. Google sends the browser back to `http://127.0.0.1:<port>`, a port the app
   opened for this one sign-in. The app checks the `state` value, shows a short
   "you can close this tab" page and comes back to the front.
3. The app's native side trades the code for tokens with PKCE, straight with
   Google (`src-tauri/src/drive_token.rs`).

The refresh token never reaches the page (#412). The native side keeps it in
memory and in the system's password store: Windows Credential Manager, or on
Linux the Secret portal from the Flatpak (an encrypted keyring file in the
app's own data folder, unlocked through the portal), or the Secret Service
outside it. The page only gets access tokens, which last about an hour. A
restart renews the stored sign-in without the browser. Disconnect deletes the
stored token and revokes it with Google.

At launch the app renews a stored sign-in once. If Google refuses it (access
removed in the Google account, a password change, a long gap), the token is
deleted and the Drive section says Drive was disconnected, with Connect. A
network failure keeps the token for the next try.

Without a password store (a Linux desktop whose keyring offers no Secret
portal), the sign-in lasts until
Heirloom closes, as before, and the Drive section says so. The Flatpak is not
given access to the host's Secret Service (`org.freedesktop.secrets`), which
would expose every saved password to the app.

### Setup

It uses its **own OAuth client**, in the same Google Cloud project and with the
same consent screen and `drive.file` scope as above:

1. *APIs & Services → Credentials → Create credentials → OAuth client ID*.
2. Application type: **Desktop app**. There are no origins or redirect URIs to
   add: Google accepts any `http://127.0.0.1` port for a desktop client.
3. Copy the client ID and the client secret. Google says a desktop client's
   secret
   [isn't treated as a secret](https://developers.google.com/identity/protocols/oauth2#installed):
   it ships inside every copy of the app. It still goes into CI as a secret, so
   it stays out of the repository and build logs.
4. Provide both at build time:

   ```bash
   NEXT_PUBLIC_GOOGLE_DRIVE_DESKTOP_CLIENT_ID=1234567890-def456.apps.googleusercontent.com
   NEXT_PUBLIC_GOOGLE_DRIVE_DESKTOP_CLIENT_SECRET=GOCSPX-...
   ```

   The release workflows read them from the repository's Actions settings: the
   **variable** `GOOGLE_DRIVE_DESKTOP_CLIENT_ID` and the **secret**
   `GOOGLE_DRIVE_DESKTOP_CLIENT_SECRET`. Without them the desktop app builds as
   before and shows no Drive section.

5. **Publish the consent screen** before other people use your desktop build.
   Everyone who installs it signs in through your Google project, and in
   *Testing* only the listed test users (at most 100) can. `drive.file` is
   non-sensitive, so publishing needs no verification review.

## Known limitations

- **Desktop:** without a system password store the sign-in lasts until the
  app closes (see above).
- **Browser:** token sessions are short-lived; reconnecting occasionally
  re-prompts for consent. Backups themselves are plain files in the user's own
  Drive and are never touched by any server.
