import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { UserRecord } from './shared/types.ts';
import { canUserAccessDashboard, resolvePostLoginRoute } from './shared/libraryRules.ts';
import { auth, signOutFromFirebase, testConnection } from './lib/firebase.ts';
import { ensureAdminOrGetProfile, fetchPublicBooks, fetchUserProfile } from './lib/firestoreService.ts';
import { Footer, ToastBanner, TopNav } from './components/Layout.tsx';
import { HomePage, type EnrichedBook } from './components/HomePage.tsx';
import { BookDetailsPage, ExploreBooksPage } from './components/BooksAndDetails.tsx';
import {
  AccessRestrictedPage,
  LoginPage,
  PendingApprovalPage,
} from './components/AuthPages.tsx';
import { DonatePage, ExchangePage } from './components/DonateAndExchange.tsx';
import { StudentDashboard } from './components/StudentDashboard.tsx';
import { TeacherDashboard } from './components/TeacherDashboard.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';

function getCurrentPath(): string {
  return window.location.pathname || '/';
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F9FAF6] p-6">
          <div className="max-w-md rounded-2xl bg-white border border-[#E2E7E2] p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#1F2421]">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#555F59]">
              Unable to render this view right now. Refresh the page to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225]"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [path, setPath] = useState<string>(getCurrentPath);
  const [user, setUser] = useState<UserRecord | null>(null);
  const [pendingFirebaseUser, setPendingFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [books, setBooks] = useState<EnrichedBook[]>([]);
  const [summary, setSummary] = useState({
    totalBooks: 0,
    availableBooks: 0,
    totalDonated: 0,
    exchangeListings: 0,
  });
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('ALL');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((current) => (current?.message === message ? null : current));
    }, 4500);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(getCurrentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshCatalog = useCallback(async () => {
    try {
      const list = await fetchPublicBooks();
      setBooks(list);
      setSummary({
        totalBooks: list.length,
        availableBooks: list.filter((b) => b.availabilityStatus === 'AVAILABLE').length,
        totalDonated: list.length,
        exchangeListings: list.filter((b) => b.availableForExchange).length,
      });
    } catch {
      // Keep existing catalog state if read fails temporarily
    }
  }, []);

  useEffect(() => {
    testConnection();
    refreshCatalog();

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setPendingFirebaseUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await ensureAdminOrGetProfile(fbUser);
        if (profile) {
          setUser(profile);
          setPendingFirebaseUser(null);
        } else {
          setUser(null);
          setPendingFirebaseUser(fbUser);
        }
      } catch (err) {
        console.error('Auth profile check failed:', err);
        setUser(null);
        setPendingFirebaseUser(fbUser);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, [refreshCatalog]);

  const handleProfileReady = (profile: UserRecord) => {
    setUser(profile);
    setPendingFirebaseUser(null);
    refreshCatalog();
    navigate(resolvePostLoginRoute(profile));
  };

  const handleRefreshSession = async () => {
    if (!auth.currentUser) {
      setUser(null);
      setPendingFirebaseUser(null);
      navigate('/login');
      return;
    }
    try {
      const profile = await fetchUserProfile(auth.currentUser.uid);
      if (!profile) {
        setUser(null);
        setPendingFirebaseUser(auth.currentUser);
        navigate('/login');
        return;
      }
      setUser(profile);
      if (profile.accountStatus === 'ACTIVE') {
        showToast('success', 'Your account has been approved!');
        navigate(resolvePostLoginRoute(profile));
      } else {
        showToast('error', `Status is still ${profile.accountStatus}.`);
      }
    } catch {
      showToast('error', 'Unable to verify account status right now.');
    }
  };

  const handleLogout = async () => {
    try {
      await signOutFromFirebase();
    } catch {
      // ignore signOut errors
    }
    setUser(null);
    setPendingFirebaseUser(null);
    showToast('success', 'Signed out securely.');
    navigate('/');
  };

  const handleSearchCatalog = (query: string, category?: string) => {
    setCatalogQuery(query);
    setCatalogCategory(category || 'ALL');
    navigate('/books');
  };

  const renderLogin = () => (
    <LoginPage
      pendingFirebaseUser={pendingFirebaseUser}
      onProfileReady={handleProfileReady}
      onLogout={handleLogout}
      onNavigate={navigate}
    />
  );

  const renderAuthGate = (requiredRole: 'STUDENT' | 'TEACHER' | 'ADMIN', content: () => ReactNode) => {
    if (!authReady) {
      return (
        <main className="mx-auto max-w-[1200px] px-6 py-20 text-center">
          <div className="mx-auto h-8 w-8 rounded-full border-2 border-[#1B4332] border-t-transparent animate-spin" />
          <p className="mt-4 text-sm text-[#555F59]">Verifying session...</p>
        </main>
      );
    }
    const access = canUserAccessDashboard(user, requiredRole);
    if (!access.allowed) {
      if (access.reason === 'UNAUTHENTICATED') {
        return renderLogin();
      }
      if (access.reason === 'PENDING') {
        return <PendingApprovalPage user={user} onRefreshSession={handleRefreshSession} onLogout={handleLogout} />;
      }
      return (
        <AccessRestrictedPage
          reason={access.reason === 'SUSPENDED' ? 'suspended' : 'forbidden'}
          onNavigate={navigate}
          onLogout={handleLogout}
        />
      );
    }
    return content();
  };

  const renderRoute = () => {
    if (path === '/' || path === '') {
      return (
        <HomePage
          books={books}
          summary={summary}
          onNavigate={navigate}
          onSearchCatalog={handleSearchCatalog}
          onToast={showToast}
        />
      );
    }

    if (path === '/books') {
      return (
        <ExploreBooksPage
          books={books}
          initialQuery={catalogQuery}
          initialCategory={catalogCategory}
          onNavigate={navigate}
        />
      );
    }

    if (path.startsWith('/books/')) {
      const bookId = decodeURIComponent(path.slice('/books/'.length));
      return (
        <BookDetailsPage
          bookId={bookId}
          user={user}
          onNavigate={navigate}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      );
    }

    if (path === '/donate') {
      return (
        <DonatePage
          user={user}
          onNavigate={navigate}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      );
    }

    if (path === '/exchange') {
      return (
        <ExchangePage
          books={books}
          user={user}
          onNavigate={navigate}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      );
    }

    if (path === '/login' || path === '/register/student' || path === '/register/teacher') {
      return renderLogin();
    }

    if (path === '/pending-approval') {
      return (
        <PendingApprovalPage
          user={user}
          onRefreshSession={handleRefreshSession}
          onLogout={handleLogout}
        />
      );
    }

    if (path === '/access-restricted') {
      return <AccessRestrictedPage reason="suspended" onNavigate={navigate} onLogout={handleLogout} />;
    }

    if (path === '/student' || path === '/history' || path === '/notifications' || path === '/profile') {
      const initialTab =
        path === '/history' ? 'borrows' : path === '/notifications' ? 'notifications' : path === '/profile' ? 'profile' : 'overview';
      return renderAuthGate('STUDENT', () => (
        <StudentDashboard
          user={user!}
          books={books}
          initialTab={initialTab}
          onNavigate={navigate}
          onLogout={handleLogout}
          onUserUpdated={setUser}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      ));
    }

    if (path === '/teacher') {
      return renderAuthGate('TEACHER', () => (
        <TeacherDashboard
          user={user!}
          onNavigate={navigate}
          onLogout={handleLogout}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      ));
    }

    if (path === '/admin') {
      return renderAuthGate('ADMIN', () => (
        <AdminDashboard
          user={user!}
          onNavigate={navigate}
          onLogout={handleLogout}
          onRefreshCatalog={refreshCatalog}
          onToast={showToast}
        />
      ));
    }

    return (
      <HomePage
        books={books}
        summary={summary}
        onNavigate={navigate}
        onSearchCatalog={handleSearchCatalog}
        onToast={showToast}
      />
    );
  };

  return (
    <AppErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#F9FAF6] text-[#1F2421]">
        <TopNav currentPath={path} user={user} onNavigate={navigate} onLogout={handleLogout} />
        <div className="flex-1">{renderRoute()}</div>
        <Footer onNavigate={navigate} />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </AppErrorBoundary>
  );
}
