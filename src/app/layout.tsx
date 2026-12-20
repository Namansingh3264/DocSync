import type { Metadata } from 'next';
import './globals.css';
import { UserProvider } from '@/context/UserContext';
import { ToastProvider } from '@/context/ToastContext';

export const metadata: Metadata = {
  title: 'DocSync — Collaborative Document Editor',
  applicationName: 'DocSync',
  openGraph: { title: 'DocSync', description: 'Write, share and edit documents together.', type: 'website' },
  twitter: { card: 'summary', title: 'DocSync', description: 'Your shared writing workspace.' },
  description: 'Lightweight, modern collaborative document editor with rich formatting, instant sharing, and file import.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <UserProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </UserProvider>
      </body>
    </html>
  );
}
