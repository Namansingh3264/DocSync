<a name="top"></a>
<p align="center">
  <img src="src/app/icon.svg" width="76" height="76" alt="DocSync logo">
</p>

<h1 align="center">DocSync</h1>

<p align="center"><strong>One shared draft, from first outline to final review.</strong></p>

<p align="center">
  Write together in a rich-text editor, choose who can make changes and restore an earlier draft when you need it.
</p>

<p align="center">
  <a href="https://docsync-ns3264.vercel.app"><strong>Live Demo</strong></a>
  &nbsp; &middot; &nbsp;
  <a href="https://github.com/Namansingh3264/DocSync/issues/new">Report Issue</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-framework-000000" alt="Next.js">
  <img src="https://img.shields.io/badge/TypeScript-language-3178C6" alt="TypeScript">
  <img src="https://img.shields.io/badge/Tiptap-editor-6D28D9" alt="Tiptap">
  <img src="https://img.shields.io/badge/PostgreSQL-database-4169E1" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Neon-storage-00A67E" alt="Neon">
  <img src="https://img.shields.io/badge/Vercel-deployment-000000" alt="Vercel">
</p>

## Table of contents

| Topic | Sections |
|---|---|
| **Product** | [Overview](#overview) · [Preview](#product-preview) · [Features](#key-features) |
| **Design** | [Architecture](#system-architecture) · [Collaboration](#document-collaboration) · [Database](#database-design) |
| **Access** | [Authentication](#authentication-and-authorization) · [Roles](#role-based-access-control) · [Lifecycle](#document-lifecycle) |
| **Development** | [Stack](#technology-stack) · [Structure](#project-structure) · [Setup](#local-development-setup) · [API](#api-reference) |
| **Engineering** | [Challenges](#engineering-challenges-and-solutions) · [Testing](#testing) · [Deployment](#deployment-architecture) · [Roadmap](#current-limitations-and-roadmap) · [Author](#author) |

## Overview

DocSync gives a team one place to write and review a document. An owner can draft a launch brief, invite a teammate to revise it and give a reviewer read-only access. Everyone opens the same link. The server checks each person's account before returning the document.

As people type, their browsers exchange small edits with the server. If two people edit at once, the browser applies the changes it missed and adjusts its own pending edits before retrying. PostgreSQL keeps the shared draft and recent checkpoints. Once **Saved** appears, you can reopen the document in another session.

## Product preview

These screenshots show a sample editorial team using an isolated local workspace. Select an image to see it at full size.

<table>
  <tr>
    <td width="50%"><strong>01 &nbsp; Sign in</strong><br><a href="docs/images/sign-in.webp"><img src="docs/images/sign-in.webp" alt="DocSync sign-in form with empty email and password fields"></a></td>
    <td width="50%"><strong>02 &nbsp; Find a document</strong><br><a href="docs/images/dashboard.webp"><img src="docs/images/dashboard.webp" alt="Workspace with templates, search and document cards"></a></td>
  </tr>
  <tr>
    <td><strong>03 &nbsp; Format a draft</strong><br><a href="docs/images/editor.webp"><img src="docs/images/editor.webp" alt="Rich-text editor with a city guide brief, headings and a quotation"></a></td>
    <td><strong>04 &nbsp; Manage access</strong><br><a href="docs/images/sharing.webp"><img src="docs/images/sharing.webp" alt="Sharing dialog with an owner, an editor and a viewer"></a></td>
  </tr>
  <tr>
    <td><strong>05 &nbsp; Write together</strong><br><a href="docs/images/collaboration.webp"><img src="docs/images/collaboration.webp" alt="Two writers online after the second writer revised the heading"></a></td>
    <td><strong>06 &nbsp; Revisit a version</strong><br><a href="docs/images/history.webp"><img src="docs/images/history.webp" alt="Version history with the original draft and a backup taken before a restore"></a></td>
  </tr>
</table>

## Key features

| Feature | What you can do |
|---|---|
| Account security | Register, sign in with a password and return with an expiring HTTP-only session cookie. |
| Shared editing | Edit the same draft in separate sessions and reconcile concurrent changes. |
| Live presence | See who is online and who last edited the document. |
| Autosave | Follow the save indicator or press **Ctrl+S** or **Cmd+S** to request a sync. |
| Rich text | Use headings, lists, links, alignment, quotes, code, inline formatting, undo and redo. |
| Access control | Grant edit or view access to a registered account, change its role or revoke access. |
| Version history | Restore a checkpoint and retain a backup of the draft it replaced. |
| Search and templates | Search titles and content, filter owned or shared documents, and start from meeting notes or a product specification. |
| Attachments | Upload supporting files, download them from the document or remove them. |
| Import and export | Open DOCX, Markdown or TXT as a document or insert the content. Download HTML or Markdown, or use the browser print dialog for PDF. |
| Reconnection | Keep editing in an open tab during a brief outage and retry when the connection returns. |
| Responsive layout | Scroll formatting controls horizontally on narrow screens and open drawers within the viewport. |

## System architecture

Next.js serves the React workspace and the same-origin API on Vercel. Each browser runs its own editor. Only server code connects to the production database.

```mermaid
flowchart TD
    subgraph Clients["Browser sessions · one editor per tab"]
        A["Writer A"] --> UI["Next.js frontend · React"]
        B["Writer B"] --> UI
        UI --> Editor["Tiptap and ProseMirror"]
    end
    subgraph App["Vercel · Next.js App Router"]
        Auth["Session route"] --> Sessions["Credentials and sessions"]
        Docs["Document routes"] --> Check["Verify session and document role"]
        Check --> Sync["Validate and apply edit steps"]
        Check --> Actions["Sharing, files and history"]
        Sync --> Store["PostgreSQL transactions"]
        Actions --> Store
    end
    UI -->|Sign in or out| Auth
    UI -->|Workspace requests| Docs
    Editor -->|HTTP sync| Docs
    Check -->|Look up session| Sessions
    subgraph Data["Neon · PostgreSQL"]
        Accounts[("Accounts, sessions and attempts")]
        Documents[("Documents, changes and presence")]
    end
    Sessions --> Accounts
    Store --> Documents
    classDef accent stroke:#818cf8,stroke-width:2px
    class Editor,Store accent
```

## Document collaboration

[DocumentEditor.tsx](src/components/DocumentEditor.tsx) schedules a sync about **350 ms** after a local change. An idle tab polls about **1.6 seconds** after the previous request finishes. The server returns changes in HTTP responses. The client uses ProseMirror to rebase unconfirmed edits, adjusting their positions around other people's changes.

```mermaid
sequenceDiagram
    participant A as User A
    participant B as User B
    participant S as Next.js API
    participant D as PostgreSQL
    par Open document
        A->>S: GET document with cookie
    and
        B->>S: GET same document with cookie
    end
    S->>D: Check each session and load draft
    S->>S: Verify each role
    S-->>A: Body, revision and epoch
    S-->>B: Body, revision and epoch
    A->>A: Type and queue ProseMirror steps
    A->>S: POST sync with steps and revision
    S->>D: Begin transaction and lock document row
    S->>S: Check role, epoch, revision and steps
    S->>D: Save content and steps, then commit
    S-->>A: Acknowledge accepted steps
    alt B has no local edits
        B->>S: Poll with an empty step list
        S-->>B: Send steps and presence
    else B edited concurrently
        B->>S: Submit steps from earlier revision
        S-->>B: Return missing steps first
        B->>B: Rebase pending edits
        B->>S: Retry at the current revision
        S-->>B: Acknowledge committed edits
    end
    opt B loses connectivity
        B->>B: Keep edits in memory
        B->>S: Retry on reconnect
        S-->>B: Sync or report a history gap
    end
```

<details>
<summary>What happens when a tab falls too far behind?</summary>

A revision counts accepted steps. An epoch identifies the current history after creation or restoration. The server accepts up to 500 steps per request and retains up to 1,500 recent steps, reducing the window for large batches.

A failed connection schedules another attempt after about three seconds. If the epoch changes or the needed steps have expired, a clean tab reloads. A tab with pending edits receives **409** and stops editing so the writer can export a copy before reloading. Closing the tab can discard unsaved work.

</details>

## Database design

[Database initialization](src/lib/db.ts) creates four tables. The only declared foreign key links sessions to accounts. Document ownership and access rules use account IDs stored inside JSONB and checked by the application.

```mermaid
erDiagram
    ds_accounts |o..o{ ds_sessions : "has"
    ds_accounts {
        text id PK
        text email UK
        jsonb profile
        text password_hash
    }
    ds_sessions {
        text hash PK
        text account FK
        timestamptz expires
    }
    ds_documents {
        text id PK
        jsonb payload
        jsonb changes
        jsonb presence
    }
    ds_attempts {
        text bucket PK
        integer attempts
        timestamptz expires
    }
```

| Document field | Stored data |
|---|---|
| `payload` | Title, owner, last editor, timestamps, HTML, ProseMirror JSON, revision, epoch, permissions, checkpoints and attachments. |
| `changes` | Recent ProseMirror steps tagged with the originating client ID. |
| `presence` | Last-seen timestamps by account ID. The online list excludes entries older than 20 seconds. |

The session account column is nullable in SQL. The application supplies an account ID when issuing a session. Deleting an account cascades to its sessions. The separate attempts table counts registration and login requests in ten-minute windows.

## Authentication and authorization

The [session handler](src/app/api/session/route.ts) stores a salted scrypt password hash. A successful sign-in issues a random token. PostgreSQL stores its SHA-256 digest, and the browser receives the token in an HTTP-only, SameSite=Lax cookie with a 30-day lifetime.

```mermaid
flowchart TD
    Start["Validate input and check attempt limit"] --> Mode{"Account action"}
    Mode -->|Register| Hash["Salt and hash with scrypt"]
    Hash --> Create["Create account with unique email"]
    Mode -->|Sign in| Match{"Password matches?"}
    Match -->|No| Reject["Reject login"]
    Match -->|Yes| Issue["Create session and set HTTP-only cookie"]
    Create --> Issue
    Issue --> Request["Protected document request"]
    Issue --> Logout["Sign out and clear both"]
    Request --> Valid{"Valid unexpired session?"}
    Valid -->|No| Login["401 · Sign in"]
    Valid -->|Yes| Role{"Role on this document?"}
    Role -->|Owner| Owner["Manage access and edit"]
    Role -->|Editor| Edit["Edit and restore"]
    Role -->|Viewer| View["Read and follow edits"]
    Role -->|None| Deny["403 · Access denied"]
    classDef accent stroke:#818cf8,stroke-width:2px
    class Issue,Role accent
```

## Role-based access control

**A link identifies a document.** The owner grants access separately under **Share**. Confirm the recipient's identity before sharing sensitive information because account emails are unverified.

| Action | Owner | Editor | Viewer |
|---|:---:|:---:|:---:|
| Read the draft and version history | Yes | Yes | Yes |
| Receive updates and report presence | Yes | Yes | Yes |
| Export, print and download attachments | Yes | Yes | Yes |
| Copy the document link | Yes | Yes | Yes |
| Edit content and rename | Yes | Yes | No |
| Add or remove attachments | Yes | Yes | No |
| Restore a checkpoint | Yes | Yes | No |
| Share with a new collaborator | Yes | No | No |
| Change permissions or revoke access | Yes | No | No |
| Delete the document | Yes | No | No |

## Document lifecycle

```mermaid
flowchart TD
    New["Blank page, template or import"] --> Initial["Create draft and first checkpoint"]
    Initial --> Draft["Saved document"]
    Draft -->|Owner shares| Shared["Shared access"]
    Shared -->|Sync| Draft
    Draft -->|Edit| Pending["Local changes"]
    Pending -->|Autosave| Persist["Save revision"]
    Persist -->|Sync| Draft
    Draft -->|Restore| Backup["Back up draft"]
    Backup --> Reset["Start new epoch"]
    Reset --> Draft
    Draft -->|Confirm delete| Delete["Delete row"]
    classDef accent stroke:#818cf8,stroke-width:2px
    class Draft accent
```

After creation, a content change adds a checkpoint when more than five minutes have passed since the last one. The document retains up to 25 checkpoints. Restoration preserves current access settings and attachments. Deletion removes the document and its embedded history.

## Technology stack

| Category | Technology | Purpose |
|---|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript | Dashboard, document routes, account state and editing controls. |
| Interface | CSS, Lucide React | Responsive layouts, toolbars, dialogs and icons. |
| Backend | Next.js Route Handlers, Node.js, Zod | Same-origin API, request validation and authorization. |
| Editor | Tiptap 3, ProseMirror | Document schema, rich-text commands, JSON and HTML conversion. |
| Collaboration | `prosemirror-collab`, HTTP polling | Track unconfirmed steps, receive remote changes and rebase local work. |
| Authentication | Node.js crypto, Next.js cookies | Password hashing, random session tokens and session expiry. |
| Storage | PostgreSQL, Postgres.js, Neon | Row locks, transactional updates and persistent JSONB data. |
| File handling | Mammoth, JSZip, Marked, sanitize-html, Turndown | Inspect DOCX archives, convert imports, sanitize HTML and generate Markdown. |
| Development and testing | PGlite, Vitest, Playwright, ESLint | Local database, unit tests, Chrome workflows and static checks. |
| Deployment | GitHub, Vercel | Build and publish changes pushed to the production branch. |

## Project structure

```text
src/
  app/
    page.tsx                       Dashboard entry point
    documents/[id]/page.tsx        Document loading and access errors
    api/session/route.ts           Register, sign in, inspect session and sign out
    api/documents/[[...path]]/     Document API and nested actions
    icon.svg                       DocSync logo
  components/                      Workspace, editor, toolbar, dialogs and drawers
  context/                         Session state and toast notifications
  lib/
    db.ts                          PostgreSQL setup and shared API helpers
    storage.ts                     Document operations and permission rules
    schema.ts                      Shared Tiptap extensions
    content.ts                     Step validation and content serialization
    fileParser.ts                  DOCX, Markdown and plain-text parsing
  types/                           Document, version, account and share types
  __tests__/                       Unit tests and isolated fixtures
scripts/
  check.mjs                        Playwright browser workflows
  migrate.mjs                      Explicit import of archived documents
docs/images/                       Product previews
ARCHITECTURE.md                    Storage, synchronization and migration notes
```

## Local development setup

Use Git, **Node.js 22.14 or later**, npm and two Windows Command Prompt windows. The browser suite also needs Google Chrome. The bundled PGlite server runs locally without a cloud account.

**1. Clone and start the database** in the first window.

```bat
git clone https://github.com/Namansingh3264/DocSync.git
cd DocSync
npm ci
if not exist .env.local copy .env.example .env.local
if not exist .local mkdir .local
npm run db:local
```

Keep this window open. PGlite listens on port `55432` and stores local data in `.local/postgres`. The example environment file points to that local server.

**2. Start the application** in a second window opened at the repository root.

```bat
npm run dev
```

Open [localhost:3000](http://localhost:3000) and create an account. The first database connection creates the tables under a PostgreSQL advisory lock. No seed command is required.

**3. Build and run locally** after stopping the development server with **Ctrl+C**. Keep the database running.

```bat
npm run build
npm start
```

See [Testing](#testing) for the unit and browser commands.

<details>
<summary>External PostgreSQL and archived workspace data</summary>

To use a separate PostgreSQL instance, set `DATABASE_URL` in `.env.local` and skip `npm run db:local`. Use a dedicated development database whose role can create tables. Keep connection strings and private mappings out of Git.

The application uses PostgreSQL at runtime. The historical `data/storage.json` archive remains available for recovery. New accounts do not inherit archived documents. Review ownership and follow the [migration instructions](ARCHITECTURE.md#migration) before running the importer.

</details>

## API reference

Requests use same-origin cookies. Send JSON unless a row specifies multipart form data. Replace `:id` with the document ID. The [document handler](src/app/api/documents/%5B%5B...path%5D%5D/route.ts) checks the session before dispatching any document operation.

<details>
<summary><strong>Authentication</strong> · 3 endpoints</summary>

| Method | Endpoint | Purpose | Authentication |
|---|---|---|---|
| GET | `/api/session` | Return the current profile or `null`. | Optional |
| POST | `/api/session` | Send `email`, `password` and `register`. Registration also requires `name`. | Public, rate limited |
| DELETE | `/api/session` | Invalidate the supplied session and clear the cookie. | Optional |

</details>

<details>
<summary><strong>Documents and imports</strong> · 6 endpoints</summary>

| Method | Endpoint | Purpose | Authentication |
|---|---|---|---|
| GET | `/api/documents` | List accessible drafts by most recent update. | Signed in |
| POST | `/api/documents` | Create a draft with `title` and HTML `content`. | Signed in |
| POST | `/api/documents/import` | Upload multipart `file`. Set `createNewDoc=false` to parse only. | Signed in |
| GET | `/api/documents/:id` | Load content, permissions, attachments and history. | Any document role |
| PUT | `/api/documents/:id` | Rename using `title` and the expected `previous` title. | Owner or editor |
| DELETE | `/api/documents/:id` | Delete the document. | Owner |

</details>

<details>
<summary><strong>Collaboration and permissions</strong> · 3 endpoints</summary>

| Method | Endpoint | Purpose | Authentication |
|---|---|---|---|
| POST | `/api/documents/:id/sync` | Send `epoch`, `revision`, numeric `client` and `steps`. Receive updates and presence. | Any role to poll, owner or editor to submit edits |
| POST | `/api/documents/:id/share` | Grant or update `permission` (`edit` or `view`). Supply the account ID or email in `targetUserId`. | Owner |
| DELETE | `/api/documents/:id/share` | Revoke access using the account ID in `targetUserId`. | Owner |

</details>

<details>
<summary><strong>Attachments and version history</strong> · 3 endpoints</summary>

| Method | Endpoint | Purpose | Authentication |
|---|---|---|---|
| POST | `/api/documents/:id/attachments` | Attach a multipart `file`. | Owner or editor |
| DELETE | `/api/documents/:id/attachments` | Remove a file by `attachmentId`. | Owner or editor |
| POST | `/api/documents/:id/versions` | Restore a `versionId` against the expected `revision` and `epoch`. | Owner or editor |

</details>

Exports run in the browser. Common API responses include **401** for a missing session, **403** for denied access, **404** for an unavailable document, **409** for conflicting state and **413** for oversized data.

## Engineering challenges and solutions

| Challenge | Solution | Impact |
|---|---|---|
| Two writers edit the same passage | Return missing steps before accepting changes based on an older revision. | The client can rebase its edits without replacing the whole draft. |
| Temporary server storage | Store accounts, sessions and documents in Neon PostgreSQL. | A new application instance can open a previously saved draft. |
| A link reaches the wrong person | Resolve the session and check the document role on the server. | Knowing a document ID grants no access. |
| A connection drops mid-edit | Retain unconfirmed steps in memory and retry on reconnect. | Brief interruptions can recover while the tab remains open. |
| Formatting changes between sessions | Share the editor schema and save both ProseMirror JSON and sanitized HTML. | The editor can reopen structured content and the dashboard can show a text preview. |
| A write races with revocation or restore | Lock the document row with `SELECT ... FOR UPDATE` before checking permissions and applying changes. | Competing writes use the latest committed document state. |
| Formatting buttons overflow a phone screen | Scroll formatting controls horizontally and let utility buttons wrap. | The page stays within the viewport while controls remain reachable. |

## Testing

Run these checks from the repository root.

```bat
npm run lint
npm run typecheck
npm test
npm run build
```

For the end-to-end suite, start the app against a **disposable local database**. With the app listening on port 3000, run the following commands in another Command Prompt.

```bat
set "TEST_URL=http://127.0.0.1:3000"
npm run test:browser
```

| Coverage | What the tests check |
|---|---|
| [Vitest](src/__tests__) | File parsing and validation, document creation, owned and shared lists, permissions, deletion and restoration with in-memory fixtures. |
| [Playwright](scripts/check.mjs) | Registration, logout, login, formatting after refresh, search, imports, HTML export, attachments, templates and version restoration. |
| Two browser sessions | Concurrent edits, presence, offline recovery, viewer restrictions, rejected writes and revoked access. |
| Responsive layout | Dashboard and editor page widths at a 390 × 844 viewport in Chrome. |

The browser script creates random accounts, removes its test documents on success and leaves the accounts in the test database. Never point it at production.

**Known test timing issue.** After access is revoked, the owner can delete a test document before the other tab polls again. That final sync returns 404 for the deleted document. The browser suite counts this response as a failure even when the workflow assertions pass.

## Deployment architecture

```mermaid
flowchart TD
    Dev["Developer"] -->|Push to main| Git["GitHub · DocSync"]
    Git -->|Git integration| Build["Vercel build · npm run build"]
    Build -->|Successful deployment| App["Production app on Vercel"]
    App -->|Server-side queries| Neon[("Neon PostgreSQL")]
    classDef accent stroke:#818cf8,stroke-width:2px
    class App accent
```

The [live app](https://docsync-ns3264.vercel.app) runs on Vercel Hobby with Neon Free. The production database connection comes from the server-side `DATABASE_URL` environment variable.

<details>
<summary>Deploy a separate instance</summary>

Import your repository into Vercel using the Next.js preset. Connect a dedicated Neon Free database or supply a PostgreSQL connection string in the production environment. Keep preview and development databases separate. Deploy the production branch, then verify registration, document creation and persistence after a refresh using an isolated account.

</details>

## Current limitations and roadmap

The right column lists possible improvements. These features are not yet available.

| Current behavior | Possible next step |
|---|---|
| Email addresses identify accounts without proof of ownership. There is no password reset flow. | Add email verification and time-limited recovery links. |
| Idle clients poll for updates. Pending edits live in the open tab. | Evaluate faster delivery and durable local drafts for longer outages. |
| Uploads are limited to 1 MB per file and 1.2 MB of attachments per document. | Move large attachments to access-controlled object storage. |
| HTML is capped at 500 KB and the document payload at 3.7 MB. Checkpoints are bounded. | Separate version storage from the active document. |
| Complex DOCX styling may change on import. | Expand round-trip formatting tests with representative documents. |
| Browser automation uses Chrome and a simulated mobile viewport. | Add Firefox, WebKit and physical-device checks. |

## Author

**Naman Singh** · [@Namansingh3264](https://github.com/Namansingh3264)

[Back to top](#top)
