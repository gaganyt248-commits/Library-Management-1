import { useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import type { UserRecord } from '../shared/types.ts';
import { resolvePostLoginRoute } from '../shared/libraryRules.ts';

interface LayoutProps {
  currentPath: string;
  user: UserRecord | null;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function TopNav({ currentPath, user, onNavigate, onLogout }: Omit<LayoutProps, 'children'>) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const dashboardPath = user ? resolvePostLoginRoute(user) : '/login';

  const navItems = [
    { label: 'Explore', path: '/books' },
    { label: 'Donate', path: '/donate' },
    { label: 'Exchange', path: '/exchange' },
    { label: 'About', path: '/#about' },
  ];

  const handleLink = (path: string) => {
    setMobileOpen(false);
    if (path === '/#about') {
      if (currentPath !== '/') {
        onNavigate('/');
        setTimeout(() => {
          document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      } else {
        document.getElementById('about')?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    onNavigate(path);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#F9FAF6]/95 backdrop-blur-sm border-b border-[#E2E7E2]">
      <div className="mx-auto max-w-[1200px] px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleLink('/');
          }}
          className="font-display text-xl font-semibold tracking-tight text-[#1B4332] whitespace-nowrap shrink-0"
        >
          Library Management
        </a>

        {/* Zone 2: 4 concise single-line text links */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-7 text-sm font-medium text-[#555F59]">
          {navItems.map((item) => {
            const active =
              item.path === currentPath ||
              (item.path === '/books' && currentPath.startsWith('/books'));
            return (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  handleLink(item.path);
                }}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#1B4332] ${
                  active ? 'text-[#1B4332] underline underline-offset-8 decoration-[#1B4332]/60' : ''
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="hidden md:flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleLink(dashboardPath)}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143225] transition-colors whitespace-nowrap shrink-0"
            >
              Dashboard
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleLink('/login')}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143225] transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden p-2 rounded-lg text-[#1F2421] hover:bg-[#E7F0EA] min-h-[44px] min-w-[44px] flex items-center justify-center"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E2E7E2] bg-[#F9FAF6] px-6 py-4 space-y-2">
          {navItems.map((item) => (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                handleLink(item.path);
              }}
              className="block py-2.5 text-sm font-medium text-[#1F2421] hover:text-[#1B4332]"
            >
              {item.label}
            </a>
          ))}
          <div className="pt-2 border-t border-[#E2E7E2] flex flex-col gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => handleLink(dashboardPath)}
                  className="w-full py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-white"
                >
                  Open Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  className="w-full py-2.5 text-sm font-medium rounded-lg border border-[#E2E7E2] text-[#1F2421]"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="w-full py-2.5 text-sm font-medium rounded-lg bg-[#1B4332] text-white"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

export function Footer({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <footer className="border-t border-[#E2E7E2] bg-[#F1F6F2] text-[#555F59]">
      <div className="mx-auto max-w-[1200px] px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div>
          <p className="font-display text-lg font-semibold text-[#1B4332]">Library Management</p>
          <p className="mt-2 text-sm leading-relaxed">
            A community public library and peer book exchange built for students, educators, and lifelong readers.
          </p>
        </div>
        <div>
          <p className="text-sm font-semibold text-[#1F2421]">Library</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><button type="button" onClick={() => onNavigate('/books')} className="hover:text-[#1B4332]">Explore Books</button></li>
            <li><button type="button" onClick={() => onNavigate('/donate')} className="hover:text-[#1B4332]">Donate a Book</button></li>
            <li><button type="button" onClick={() => onNavigate('/exchange')} className="hover:text-[#1B4332]">Book Exchange</button></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-semibold text-[#1F2421]">Accounts</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li><button type="button" onClick={() => onNavigate('/login')} className="hover:text-[#1B4332]">Common Sign In</button></li>
            <li><button type="button" onClick={() => onNavigate('/register/student')} className="hover:text-[#1B4332]">Student Registration</button></li>
            <li><button type="button" onClick={() => onNavigate('/register/teacher')} className="hover:text-[#1B4332]">Teacher Request</button></li>
          </ul>
        </div>
        <div>
          <p className="text-sm font-semibold text-[#1F2421]">Hours & Access</p>
          <p className="mt-3 text-sm leading-relaxed">
            Digital catalog open daily.<br />
            Physical return desk: Mon–Sat, 9:00–18:00.
          </p>
        </div>
      </div>
      <div className="border-t border-[#E2E7E2]">
        <div className="mx-auto max-w-[1200px] px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#555F59]">
          <p>© {new Date().getFullYear()} Library Management — Digital Public Library & Book Exchange System.</p>
          <p>Protected by Firebase Authentication & Firestore Security Rules.</p>
        </div>
      </div>
    </footer>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl border border-[#E2E7E2]">
        <h3 id="confirm-dialog-title" className="font-display text-xl font-semibold text-[#1F2421]">
          {title}
        </h3>
        <p className="mt-2 text-sm text-[#555F59] leading-relaxed">{message}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium rounded-lg border border-[#E2E7E2] text-[#1F2421] hover:bg-[#F1F6F2]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium rounded-lg text-white transition-colors ${
              destructive ? 'bg-[#B91C1C] hover:bg-[#991B1B]' : 'bg-[#1B4332] hover:bg-[#143225]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-lg px-4 py-3 text-sm font-medium shadow-lg border flex items-center gap-3 ${
        toast.type === 'success'
          ? 'bg-[#1B4332] text-white border-[#143225]'
          : 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
      }`}
    >
      <span className="flex-1">{toast.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="opacity-80 hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
