import postgres from 'postgres';
import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import type { User } from '@/types';

let ready: Promise<postgres.Sql> | undefined;
async function init() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL missing');
  const sql = postgres(url, {
    max: url.includes('127.0.0.1') ? 1 : 3,
    prepare: false,
    idle_timeout: 15,
    connect_timeout: 10,
    onnotice: () => {},
  });
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(431083)`;
    await tx`create table if not exists ds_accounts(id text primary key,email text unique not null,profile jsonb not null,password_hash text not null)`;
    await tx`create table if not exists ds_sessions(hash text primary key,account text references ds_accounts(id) on delete cascade,expires timestamptz not null)`;
    await tx`create table if not exists ds_documents(id text primary key, payload jsonb not null,changes jsonb not null default '[]',presence jsonb not null default '{}')`;
    await tx`create table if not exists ds_attempts(bucket text primary key, attempts integer not null, expires timestamptz not null)`;
  });
  return sql;
}
export function db() {
  return (ready ??= init().catch((err) => {
    ready = undefined;
    throw err;
  }));
}
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const cookie = 'docsync_session';
export async function session(req: NextRequest): Promise<User | undefined> {
  const token = req.cookies.get(cookie)?.value;
  if (!token) return;
  const sql = await db();
  const [row] =
    await sql`select profile from ds_accounts join ds_sessions on account=id where hash=${digest(token)} and expires>now()`;
  return row?.profile;
}
export function fail(status: number, error: string): never {
  throw NextResponse.json({ error }, { status });
}
export async function api(req: NextRequest, fn: () => Promise<unknown>) {
  try {
    if (
      req.method !== 'GET' &&
      ((req.headers.get('origin') &&
        req.headers.get('origin') !== req.nextUrl.protocol + '//' + req.headers.get('host')) ||
        req.headers.get('sec-fetch-site') === 'cross-site')
    )
      fail(403, 'Cross-site request blocked');
    if (Number(req.headers.get('content-length')) > 2500000) fail(413, 'Request too large');
    const result = await fn();
    return result instanceof Response
      ? result
      : NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    if (e instanceof Response) return e;
    if (e instanceof ZodError || e instanceof SyntaxError)
      return NextResponse.json({ error: 'Check the submitted fields.' }, { status: 400 });
    console.error(
      'DocSync request failed',
      e instanceof Error ? [e.name, 'code' in e ? e.code : '', ''] : 'Unknown',
    );
    return NextResponse.json({ error: 'Workspace unavailable. Please retry.' }, { status: 503 });
  }
}
