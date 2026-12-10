# Red Root — Main application

`main` is the application branch: API, SQLite persistence, authentication, subscriber records, and operations UI. The investor-facing static frontend lives on the separate `frontend-prototype` branch.

## Requirements

- Node.js 20.19+ (22 LTS recommended)
- npm

## Install and run locally

```sh
npm install
npm run dev
```

This starts Vite at `http://localhost:5190` and the local API at `http://127.0.0.1:5191`. SQLite is created automatically at `data/redroot.sqlite`. The database directory is git-ignored.

## Install for one machine / globally

Build the distributable and install it into the machine-wide npm prefix:

```sh
npm install
npm run build
npm pack
npm install --global .\red-root-0.1.0.tgz
```

Start Red Root from a persistent working directory:

```sh
mkdir C:\RedRootData
$env:DATA_DIR = "C:\RedRootData"
$env:NODE_ENV = "production"
red-root
```

The server serves the built frontend and API on port `5191` by default. Open `http://127.0.0.1:5191`. For a shared/global install, configure the process manager or operating-system service to run `red-root`, use a persistent `DATA_DIR`, and place HTTPS reverse proxying in front of it. The executable and SQLite file are not a substitute for service supervision, backups, TLS, or production hardening.

## Build and production

```sh
npm run build
```

To run the bundled production server from the source checkout, set `NODE_ENV=production` and run `npm start`. Set `DATA_DIR` to a persistent writable directory. In production, use HTTPS; the session cookie is marked Secure.

## Security and current scope

Account passwords are stored as per-account salted PBKDF2-HMAC-SHA-256 hashes; this is one-way password hashing, not reversible encryption. Session cookies are HttpOnly and the database stores only a hash of each session token. Do not expose the development API directly to the public internet.

Implemented first: account signup/sign-in/sign-out, workspace session, SQLite-backed PPPoE/hotspot subscribers, and the operations frontend. Revenue, payment processing, messaging, router control, and fiber topology remain prototype data until their backend integrations are implemented.

## Frontend-only presentation

Switch to `frontend-prototype` for the self-contained investor/lecturer presentation version. Its README has separate instructions and it intentionally does not include the production database/API setup.
