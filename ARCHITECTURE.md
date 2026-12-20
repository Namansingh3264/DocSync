# DocSync architecture

Next.js App Router serves a React workspace and same-origin JSON API. The browser has no database credentials. A session gate renders the sign-in form on private links and preserves the destination. Every document request independently checks the account on the server.

## Persistence

PostgreSQL initializes four namespaced tables under an advisory lock. Accounts store a profile and a salted scrypt password hash. Sessions store a digest of a random cookie and expire after 30 days. Login and registration share an attempt counter. Documents store the original document model in JSONB, plus a ProseMirror body, revision, history epoch, recent steps and presence timestamps.

A document transaction locks one row before checking rights. Owners alone manage collaborators and deletion. Editors may write, attach and restore. Viewers can read, export and report presence. A link identifies a document and grants no access on its own. Email is a login identifier, not a verified identity.

## Synchronization

The editor submits outstanding ProseMirror steps and the last acknowledged revision. When the client is behind, the server returns missing steps first. ProseMirror rebases local edits before retrying. A lost acknowledgement is reconciled using the client ID. The server checks the resulting schema, regenerates HTML and writes both representations atomically. An idle foreground tab polls roughly every 1.6 seconds. Presence expires after 20 seconds.

Restore starts a new epoch. Stale clients with pending changes stop and offer export instead of overwriting the document. The replay window holds up to 1,500 steps and is reduced for large edits. Pending changes live in the current tab until acknowledged. Keep the tab open until Saved appears.

## Boundaries

Uploads are limited to 1 MB each, attachments to 1.2 MB combined, HTML to 500 KB and a document payload to 3.7 MB. Each file import creates an editable representation. Unsupported Word formatting may be lost. Versions are checkpoints, not a complete audit log. Frequent polling and JSONB storage suit small teams. Monitor database and function quotas.

## Migration

After confirming real account ownership, create a private .local/map.json mapping original user IDs to registered ds_accounts.id values. Map every owner. Unmapped collaborators get no access. Use an initialized database and a trusted source archive. Set DATABASE_URL in the shell and run `node scripts/migrate.mjs data/storage.json .local/map.json`. The importer accepts a storage object or a document array and skips existing IDs. Keep an original backup because rich formatting is sanitized during migration. Never commit the identity map or backups.
