# Red Root — Frontend presentation

This branch is the investor/lecturer-facing frontend prototype. It is designed to demonstrate the Red Root product identity and interaction flow with presentation/sample data. It intentionally contains no application database, authentication service, payment processor, or live network integrations.

## Run the presentation locally

Requirements: Node.js 20.19+ (22 LTS recommended) and npm.

```sh
npm install
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5190`).

## Create a presentation build

```sh
npm run build
npm run preview
```

Use this branch for demos and screenshots. Application services, database schema, signup, session security, and persistent subscriber records are developed on `main`; those features are not part of this frontend-only build.
