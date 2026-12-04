# Testing the static build on a phone over the LAN

> **Not yet tested.** These steps haven't been tried end to end on a real phone.
> If you follow them, update this doc with what worked or what you had to change.

The static build keeps its database in the browser with PGlite. PGlite's worker
uses the Web Locks API (`navigator.locks`), and browsers only provide it in a
[secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts):
HTTPS, or `http://localhost`. That is why `npm run dev:static` works on the
laptop but not from a phone at `http://192.168.1.20:3010`. On the phone the
worker fails with `Cannot read properties of undefined (reading 'request')`, no
data loads and saves fail.

This is a property of the browser, not a bug in the app: the deployed static site
is served over HTTPS, so it is only the LAN dev server that needs the steps below.

`DEV_ALLOWED_ORIGINS` (see `.env.example`) only lets the phone load dev assets and
hot reload. It does not make the page secure.

The examples use `192.168.1.20` for the laptop's LAN address. Use your own
(`hostname -I` on Linux, `ipconfig` on Windows).

## 1. Install mkcert

mkcert makes a local certificate authority and certificates signed by it.

```bash
# Fedora
sudo dnf install mkcert nss-tools
# Debian/Ubuntu
sudo apt install mkcert libnss3-tools
# macOS
brew install mkcert nss
```

On Windows, `winget install FiloSottile.mkcert` or `choco install mkcert`.

## 2. Make a certificate that names the LAN address

From the repository root:

```bash
mkcert -install
mkdir -p certificates
mkcert -key-file certificates/dev-key.pem -cert-file certificates/dev.pem \
  192.168.1.20 localhost 127.0.0.1
```

`certificates/` and `*.pem` are gitignored, so the key can't be committed by
accident. The certificate names the address, so if the laptop's LAN address
changes, run the last command again.

## 3. Start the static dev server over HTTPS

Add the address to `.env.local`:

```bash
DEV_ALLOWED_ORIGINS=192.168.1.20
```

Then start the server on all interfaces:

```bash
npx cross-env BUILD_TARGET=static NEXT_PUBLIC_DATA_MODE=local \
  next dev -p 3010 -H 0.0.0.0 --experimental-https \
  --experimental-https-key certificates/dev-key.pem \
  --experimental-https-cert certificates/dev.pem
```

If the phone can't reach the laptop at all, the firewall may be blocking the port.
On Fedora, open it until the next reboot with
`sudo firewall-cmd --add-port=3010/tcp`.

## 4. Trust the certificate authority on the phone (once)

`mkcert -CAROOT` prints the folder that holds the authority. Send the phone
`rootCA.pem` only. **Never send `rootCA-key.pem`.**

### iPhone and iPad

1. AirDrop or email `rootCA.pem` to the phone. iOS says "Profile Downloaded".
2. Settings → General → VPN & Device Management: open the profile and tap Install.
3. Settings → General → About → Certificate Trust Settings: turn on full trust for
   the mkcert root. This step is easy to miss, and without it Safari still refuses
   the certificate.

### Android

Settings → Security → Encryption & credentials → Install a certificate → CA
certificate, then pick `rootCA.pem`. The menu names differ between makers.

## 5. Open the app

Open `https://192.168.1.20:3010` on the phone.

The phone starts with an empty tree: static data lives in each browser on each
device. Import a GEDCOM file or restore a backup on the phone, for example the
synthetic fixture from [synthetic-data.md](synthetic-data.md).

## When you're done

- `rootCA-key.pem` stays on the laptop. Anyone who has it can make certificates the
  phone trusts for any site.
- Remove the profile (iOS) or the certificate (Android) from the phone when you no
  longer need it.
