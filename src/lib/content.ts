import { getSchema } from '@tiptap/core';
import { generateJSON, generateHTML } from '@tiptap/html/server';
import { Step } from '@tiptap/pm/transform';
import sanitize from 'sanitize-html';
import { z } from 'zod';
import { extensions } from './schema';
import type { DocumentItem } from '@/types';
import { fail } from './db';

const schema = getSchema(extensions);
export function clean(html: string) {
  if (Buffer.byteLength(html) > 500000) fail(413, 'Document exceeds 500 KB.');
  return sanitize(html, {
    allowedTags: [
      'p',
      'br',
      'hr',
      'strong',
      'b',
      'i',
      'em',
      'u',
      's',
      'del',
      'code',
      'pre',
      'blockquote',
      'ol',
      'ul',
      'li',
      'h1',
      'h2',
      'h3',
      'a',
    ],
    allowedAttributes: { a: ['href'], ol: ['start'], '*': ['style'] },
    allowedStyles: { '*': { 'text-align': [/^(left|center|right|justify)$/] } },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
  });
}
export function initialize(doc: DocumentItem) {
  doc.body = generateJSON(clean(doc.content), extensions);
  doc.revision = 0;
  doc.epoch = crypto.randomUUID();
}
export const syncInput = z.object({
  epoch: z.uuid(),
  revision: z.int().nonnegative(),
  client: z.int().nonnegative(),
  steps: z.array(z.record(z.string(), z.unknown())).max(500),
});
export type Change = { client: number; step: Record<string, unknown> };
export function apply(doc: DocumentItem, steps: Change[]) {
  try {
    let node = schema.nodeFromJSON(doc.body!);
    for (const change of steps) {
      const step = Step.fromJSON(schema, change.step);
      const result = step.apply(node);
      if (!result.doc) fail(400, 'Invalid edit');
      node = result.doc;
      change.step = step.toJSON();
    }
    node.check();
    node.descendants((n) => {
      if (n.attrs.textAlign && !['left', 'center', 'right', 'justify'].includes(n.attrs.textAlign))
        fail(400, 'Invalid alignment');
      for (const mark of n.marks)
        if (mark.type.name === 'link' && !/^(https?:\/\/|mailto:)/i.test(mark.attrs.href))
          fail(400, 'Invalid link');
    });
    doc.body = node.toJSON();
    doc.revision = (doc.revision ?? 0) + steps.length;
    return clean(generateHTML(doc.body!, extensions));
  } catch (err) {
    if (err instanceof Response) throw err;
    fail(400, 'Cannot apply edit');
  }
}
