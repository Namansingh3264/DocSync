# DocSync

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![React](https://img.shields.io/badge/React-19-087ea4) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-336791)

A collaborative writing workspace built with Next.js, Tiptap and PostgreSQL. Start with a blank page, a product specification or meeting notes. Import DOCX, Markdown or plain text, edit together and download Markdown or HTML. Use the print dialog for PDF.

[Open DocSync](https://docsync-ns3264.vercel.app) ? [Architecture and limits](ARCHITECTURE.md)

## Run locally

Use Node.js 22.14 or later and npm. The repository includes a local PostgreSQL-compatible test server. In PowerShell, run the following commands.

```powershell
git clone https://github.com/Namansingh3264/DocSync.git
Set-Location DocSync
npm.cmd ci
Copy-Item .env.example .env.local
npm.cmd run db:local
```

Keep the database process running. Open another terminal in the same directory and run `npm.cmd run dev`. Visit http://localhost:3000. To use an existing PostgreSQL database, set DATABASE_URL in .env.local and skip the local server. The database role needs permission to create tables on first use.

## Share a document

Create separate accounts in two browser profiles. Open Share as the owner, enter the registered email, choose an access level and select Add. Send the document link separately. Verify the identity of the recipient directly before sharing sensitive data. Email ownership verification and password recovery are unavailable.

## Test

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
$env:TEST_URL = 'http://localhost:3000'
npm.cmd run test:browser
```

The Playwright check uses installed Chrome and disposable accounts with random credentials. Use a test database. The script deletes its test documents on success and leaves the accounts in place. The unit tests use in-memory fixtures.

## Deploy

Link the existing GitHub repository to a Vercel Hobby project. Connect a Neon Free database to production through the Vercel Marketplace or configure the pooled DATABASE_URL in project settings. Keep previews isolated. Use the Next.js preset and npm lockfile. Deploy with `npx.cmd vercel deploy --prod --skip-domain`, verify the staged deployment, then promote it. Never commit credentials or local backups.

## Existing data

The original JSON archive in data/storage.json is retained for recovery and excluded from Vercel CLI uploads. Production sessions cannot impersonate historical demo identities. No account automatically inherits those files. Inspect ownership before moving any archived content into an account. See the migration notes in [Architecture](ARCHITECTURE.md).
