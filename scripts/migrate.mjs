// Run privately with a reviewed mapping of historic identity IDs to current account UUIDs.
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { generateJSON } from '@tiptap/html/server';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import sanitize from 'sanitize-html';
import { randomUUID } from 'node:crypto';

const [source, mapping] = process.argv.slice(2);
if (!source || !mapping || !process.env.DATABASE_URL)
  throw Error('Provide DATABASE_URL, archive and identity mapping paths.');
const load = async (file) => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const archive = await load(source);
const map = await load(mapping);
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
try {
  await sql.begin(async (tx) => {
    for (const id of Object.values(map)) {
      const [row] = await tx`select id from ds_accounts where id=${id}`;
      if (!row) throw Error('Unknown destination account');
    }
    for (const original of archive.documents ?? archive) {
      const ownerId = map[original.ownerId];
      if (!ownerId) throw Error('Map every owner before migrating');
      const doc = {
        ...original,
        ownerId,
        owner: undefined,
        lastEditedBy: undefined,
        userPermission: undefined,
        lastEditedById: map[original.lastEditedById] ?? ownerId,
        epoch: randomUUID(),
        revision: 0,
      };
      doc.shares = original.shares
        .filter((s) => map[s.userId] && map[s.userId] !== ownerId)
        .map((s) => ({ ...s, user: undefined, userId: map[s.userId], sharedBy: ownerId }));
      doc.content = sanitize(original.content);
      doc.body = generateJSON(doc.content, [
        StarterKit,
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
      ]);
      doc.versions = original.versions.map((v) => ({
        ...v,
        content: sanitize(v.content),
        savedById: map[v.savedById] ?? v.savedById,
      }));
      doc.attachments = original.attachments.map((a) => ({
        ...a,
        uploadedBy: map[a.uploadedBy] ?? a.uploadedBy,
        dataUrl: a.dataUrl?.replace(/^data:[^,]*,/, 'data:application/octet-stream;base64,'),
      }));
      const payload = JSON.stringify(doc);
      if (Buffer.byteLength(payload) > 3700000) throw Error('Archive exceeds document limit');
      await tx`insert into ds_documents(id,payload) values(${doc.id},${payload}::text::jsonb) on conflict(id) do nothing`;
    }
  });
  console.log('Migration finished. Existing IDs were preserved.');
} finally {
  await sql.end();
}
