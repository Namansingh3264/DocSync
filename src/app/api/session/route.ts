import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { api, cookie, db, digest, fail, session } from '@/lib/db';

const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

export function GET(req: NextRequest) {
  return api(req, async () => ({ user: (await session(req)) ?? null }));
}
export function DELETE(req: NextRequest) {
  return api(req, async () => {
    const sql = await db();
    await sql`delete from ds_sessions where hash=${digest(req.cookies.get(cookie)?.value ?? '')}`;
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(cookie);
    return res;
  });
}
export function POST(req: NextRequest) {
  return api(req, async () => {
    const { name, email, password, register } = z
      .object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .regex(/^[^<>]+$/)
          .optional(),
        email: z.email().max(200).toLowerCase(),
        password: z.string().min(10).max(128),
        register: z.boolean(),
      })
      .parse(await req.json());
    const sql = await db();
    const bucket = digest(req.headers.get('x-vercel-forwarded-for') ?? 'local');
    await sql`delete from ds_attempts where expires<now()`;
    const [rate] =
      await sql`insert into ds_attempts values(${bucket},1,now()+interval '10 minutes') on conflict(bucket) do update set attempts=ds_attempts.attempts+1 returning attempts`;
    if (rate.attempts > 30) fail(429, 'Too many attempts. Try again in ten minutes.');
    let user;
    if (register) {
      if (!name) fail(400, 'Enter your name');
      const salt = randomBytes(24).toString('hex');
      const hash = salt + ':' + (await derive(password, salt)).toString('hex');
      user = {
        id: crypto.randomUUID(),
        name,
        email,
        avatar: name.slice(0, 2).toUpperCase(),
        role: 'Member',
        color: '#4f46e5',
      };
      const created =
        await sql`insert into ds_accounts values(${user.id},${email},${sql.json(user)},${hash}) on conflict do nothing returning id`;
      if (!created.length) fail(409, 'Account already exists. Try signing in.');
    } else {
      const [account] = await sql`select profile,password_hash from ds_accounts where email=${email}`;
      const [salt, hash] = (account?.password_hash ?? 'missing:').split(':');
      const key = await derive(password, salt);
      if (!account || !timingSafeEqual(key, Buffer.from(hash, 'hex')))
        fail(401, 'Incorrect email or password');
      user = account.profile;
    }
    const token = randomBytes(32).toString('hex');
    await sql`delete from ds_sessions where expires<now()`;
    await sql`insert into ds_sessions values(${digest(token)},${user.id},now()+interval '30 days')`;
    const res = NextResponse.json({ user });
    res.cookies.set(cookie, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: !!process.env.VERCEL || req.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: 2592000,
    });
    return res;
  });
}
