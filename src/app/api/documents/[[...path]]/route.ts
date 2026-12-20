import { NextRequest } from 'next/server';
import { z } from 'zod';
import { api, db, fail, session } from '@/lib/db';
import { workspace } from '@/lib/storage';
import { parseUploadedFile } from '@/lib/fileParser';
import { apply, clean, initialize, syncInput, type Change } from '@/lib/content';
import type { DocumentItem, User } from '@/types';

const title = z.string().trim().min(1).max(160);
const summary = (doc: DocumentItem) => ({ ...doc, body: undefined, versions: [], attachments: [] });
async function route(req: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  return api(req, async () => {
    const user = await session(req);
    if (!user) fail(401, 'Sign in to continue');
    const sql = await db();
    const { path = [] } = await context.params;
    const [id, action] = path;
    const method = req.method;
    if (path.length > 2) fail(404, 'Unknown endpoint');
    if (!id && method === 'GET') {
      const rows =
        await sql`select payload - 'body' - 'versions' - 'attachments' as doc from ds_documents
 where payload->>'ownerId'=${user.id} or payload->'shares' @> ${JSON.stringify([{ userId: user.id }])}::text::jsonb
 order by payload->>'updatedAt' desc`;
      const docs: DocumentItem[] = rows.map((r) => r.doc);
      const ids = [
        ...new Set(docs.flatMap((d) => [d.ownerId, d.lastEditedById, ...d.shares.map((s) => s.userId)])),
      ];
      const users = ids.length
        ? (await sql`select profile from ds_accounts where id in ${sql(ids)}`).map((r) => r.profile)
        : [];
      return {
        all: workspace({ users, documents: docs }).getDocumentsForUser(user.id).all.map(summary),
      };
    }
    let file: File | undefined;
    let input: unknown;
    if (method === 'POST' && (id === 'import' || action === 'attachments')) {
      const form = await req.formData();
      const item = form.get('file');
      if (!(item instanceof File) || !item.size || item.size > 1000000 || item.name.length > 150)
        fail(400, 'Choose a nonempty file under 1 MB with a short filename.');
      file = item;
      if (id === 'import') {
        const parsed = await parseUploadedFile(await file.arrayBuffer(), file.name).catch(() =>
          fail(400, 'Cannot read file. Choose a valid DOCX, Markdown or UTF-8 text file.'),
        );
        parsed.content = clean(parsed.content);
        if (form.get('createNewDoc') === 'false') return { parsed };
        input = parsed;
      }
    } else if (method === 'POST' || method === 'PUT' || (method === 'DELETE' && action))
      input = await req.json();
    if (method === 'POST' && (!id || id === 'import') && !action) {
      const fields = z.object({ title, content: z.string().max(500000) }).parse(input);
      const data = { users: [user], documents: [] as DocumentItem[] };
      workspace(data).createDocument({ ...fields, content: clean(fields.content), ownerId: user.id });
      const doc = data.documents[0];
      initialize(doc);
      await sql`insert into ds_documents(id,payload) values(${doc.id},${JSON.stringify(doc)}::text::jsonb)`;
      return { document: { ...doc, owner: user, userPermission: 'owner' } };
    }
    if (!id) fail(405, 'Method not allowed');
    const sync = action === 'sync' && method === 'POST';
    return sql.begin(async (tx) => {
      const [row] = await tx`select * from ds_documents where id=${id} for update`;
      // A poll can outlive its document. Return only the terminal state, never document data.
      if (!row && sync) return { ended: 'deleted' };
      if (!row) fail(404, 'Document unavailable');
      const doc: DocumentItem = row.payload;
      const users: User[] = [user];
      const store = workspace({ users, documents: [doc] });
      const role = store.getDocumentById(id, user.id)?.userPermission;
      if (!role && sync) return { ended: 'revoked' };
      if (!role) fail(403, 'Access denied');
      const owner = role === 'owner';
      const writable = role !== 'view';
      const packet = sync ? syncInput.parse(input) : null;
      const read = method === 'GET' && !action;
      if (!read && !writable && (!packet || packet.steps.length)) fail(403, 'View only');
      let changes: Change[] = row.changes;
      let dirty = false;
      let result: Change[] = [];
      const presence: Record<string, number> = row.presence;
      if (packet) {
        if (
          packet.epoch !== doc.epoch ||
          packet.revision > (doc.revision ?? 0) ||
          packet.revision < (doc.revision ?? 0) - changes.length
        ) {
          if (!packet.steps.length) return { reload: true };
          fail(409, 'History changed. Export pending edits before reloading.');
        }
        const behind = (doc.revision ?? 0) - packet.revision;
        if (behind) result = changes.slice(-behind);
        else if (packet.steps.length) {
          result = packet.steps.map((step) => ({ client: packet.client, step }));
          const content = apply(doc, result);
          store.updateDocument(id, user.id, { content });
          changes = changes.concat(result).slice(-1500);
          while (JSON.stringify(changes).length > 1500000 && changes.length > result.length)
            changes = changes.slice(Math.min(100, changes.length - result.length));
          dirty = true;
        }
        if (!presence[user.id] || Date.now() - presence[user.id] > 7000) {
          presence[user.id] = Date.now();
          for (const key of Object.keys(presence))
            if (Date.now() - presence[key] > 20000) delete presence[key];
          await tx`update ds_documents set presence=${JSON.stringify(presence)}::text::jsonb where id=${id}`;
        }
      } else if (!read) {
        dirty = true;
        if (!action && method === 'DELETE' && owner) {
          await tx`delete from ds_documents where id=${id}`;
          return { success: true };
        } else if (!action && method === 'PUT') {
          const fields = z.object({ title, previous: title }).strict().parse(input);
          if (doc.title !== fields.previous)
            fail(409, 'Title changed elsewhere. Retry with the latest title.');
          store.updateDocument(id, user.id, { title: fields.title });
        } else if (action === 'share' && owner && (method === 'POST' || method === 'DELETE')) {
          const fields = z
            .object({
              targetUserId: z.string().min(1).max(200),
              permission: z.enum(['edit', 'view']).optional(),
            })
            .parse(input);
          if (method === 'DELETE') store.removeShare(id, user.id, fields.targetUserId);
          else {
            const [target] =
              await tx`select id from ds_accounts where email=${fields.targetUserId.toLowerCase()} or id=${fields.targetUserId}`;
            if (!target || target.id === user.id || !fields.permission)
              fail(400, 'Choose another registered account and permission.');
            store.shareDocument(id, user.id, target.id, fields.permission);
          }
        } else if (action === 'versions' && method === 'POST') {
          const fields = z
            .object({ versionId: z.string(), revision: z.int(), epoch: z.uuid() })
            .parse(input);
          if (doc.epoch !== fields.epoch || doc.revision !== fields.revision)
            fail(409, 'Document changed. Retry after synchronization.');
          if (!doc.versions.some((v) => v.id === fields.versionId)) fail(404, 'Version missing');
          store.restoreVersion(id, user.id, fields.versionId);
          initialize(doc);
          changes = [];
        } else if (action === 'attachments' && method === 'DELETE') {
          store.removeAttachment(
            id,
            user.id,
            z.object({ attachmentId: z.string() }).parse(input).attachmentId,
          );
        } else if (action === 'attachments' && method === 'POST' && file) {
          if (doc.attachments.reduce((n, a) => n + a.size, 0) + file.size > 1200000)
            fail(413, 'Attachment limit is 1.2 MB per document.');
          store.addAttachment(id, user.id, {
            name: file.name,
            size: file.size,
            type: file.type,
            dataUrl:
              'data:application/octet-stream;base64,' +
              Buffer.from(await file.arrayBuffer()).toString('base64'),
          });
        } else fail(403, 'Action unavailable');
      }
      if (dirty) {
        const payload = JSON.stringify(doc);
        if (Buffer.byteLength(payload) > 3700000) fail(413, 'Document storage limit reached.');
        await tx`update ds_documents set payload=${payload}::text::jsonb,changes=${JSON.stringify(changes)}::text::jsonb where id=${id}`;
      }
      const ids = [...new Set([doc.ownerId, doc.lastEditedById, ...doc.shares.map((s) => s.userId)])];
      const profiles = await tx`select profile from ds_accounts where id in ${tx(ids)}`;
      users.push(...profiles.map((r) => r.profile));
      const document = store.getDocumentById(id, user.id)!;
      if (!sync) return { document };
      return {
        changes: result,
        online: profiles
          .filter((r) => presence[r.profile.id] > Date.now() - 20000)
          .map((r) => r.profile.name),
        document: {
          title: doc.title,
          revision: doc.revision,
          shares: document.shares,
          lastEditedBy: document.lastEditedBy,
          userPermission: role,
        },
      };
    });
  });
}
export { route as GET, route as POST, route as PUT, route as DELETE };
