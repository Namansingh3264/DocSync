'use client';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User } from '@/types';

const Context = createContext<{
  currentUser: User;
  fetchWithAuth: typeof fetch;
  logout: () => void;
} | null>(null);
export function useUser() {
  return useContext(Context)!;
}
export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>();
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fetchWithAuth = useCallback<typeof fetch>(async (input, init) => {
    const res = await fetch(input, init);
    if (res.status === 401) {
      setUser(null);
      setError('Session expired. Sign in again.');
    }
    return res;
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/session', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        setUser((await res.json()).user);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('Cannot open session. Please retry.');
          setUser(null);
        }
      });
    return () => controller.abort();
  }, []);
  async function logout() {
    try {
      const res = await fetch('/api/session', { method: 'DELETE' });
      if (!res.ok) throw Error();
      location.replace('/');
    } catch {
      alert('Could not sign out. Retry when connected.');
    }
  }
  if (user)
    return (
      <Context.Provider value={{ currentUser: user, fetchWithAuth, logout }}>
        {children}
      </Context.Provider>
    );
  return (
    <main className="auth">
      <section className="modal-card">
        <strong className="brand">
          <span aria-hidden>&#9642;</span> DocSync
        </strong>
        {user === undefined ? (
          <p role="status">Opening workspace...</p>
        ) : (
          <>
            <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
            <p>{register ? 'Write and share your first document.' : 'Sign in to your workspace.'}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                setError('');
                setBusy(true);
                try {
                  const res = await fetch('/api/session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...Object.fromEntries(data), register }),
                  });
                  const result = await res.json();
                  if (!res.ok) throw Error(result.error);
                  setUser(result.user);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Please retry.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {register && (
                <label>
                  Full name
                  <input name="name" autoComplete="name" required maxLength={60} />
                </label>
              )}
              <label>
                Email
                <input name="email" type="email" autoComplete="email" required maxLength={200} />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  placeholder="At least 10 characters"
                  autoComplete={register ? 'new-password' : 'current-password'}
                  minLength={10}
                  maxLength={128}
                  required
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <button disabled={busy} className="btn btn-primary">
                {busy ? 'Please wait...' : register ? 'Create account' : 'Sign in'}
              </button>
              <button
                disabled={busy}
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setRegister(!register);
                  setError('');
                }}
              >
                {register ? 'Back to sign in' : 'Create a new account'}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
