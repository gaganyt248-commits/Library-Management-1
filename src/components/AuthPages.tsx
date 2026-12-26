import { useState, type FormEvent } from 'react';
import { ShieldAlert, Clock, RefreshCw } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { UserRecord } from '../shared/types.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import { createOnboardingProfile, ensureAdminOrGetProfile } from '../lib/firestoreService.ts';

interface LoginPageProps {
  pendingFirebaseUser: User | null;
  onProfileReady: (profile: UserRecord) => void;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}

export function LoginPage({
  pendingFirebaseUser,
  onProfileReady,
  onLogout,
}: LoginPageProps) {
  const [error, setError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Onboarding state for first-time Google sign-in users
  const [roleType, setRoleType] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [fullName, setFullName] = useState(pendingFirebaseUser?.displayName || '');
  const [studentId, setStudentId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const handleGoogleSignIn = async () => {
    setError('');
    setSigningIn(true);
    try {
      const cred = await signInWithGoogle();
      setFullName(cred.user.displayName || '');
      const profile = await ensureAdminOrGetProfile(cred.user);
      if (profile) {
        onProfileReady(profile);
      }
      // If profile is null, App.tsx keeps pendingFirebaseUser set and shows onboarding below
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCompleteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingFirebaseUser) return;
    setError('');
    if (fullName.trim().length < 2) {
      setError('Enter your full name (at least 2 characters).');
      return;
    }
    if (roleType === 'STUDENT' && studentId.trim().length < 4) {
      setError('Enter a valid USN / Student ID.');
      return;
    }
    if (roleType === 'TEACHER' && employeeId.trim().length < 3) {
      setError('Enter a valid Employee ID.');
      return;
    }
    setSavingProfile(true);
    try {
      const created = await createOnboardingProfile(pendingFirebaseUser, {
        roleType,
        fullName,
        studentId,
        employeeId,
      });
      onProfileReady(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete registration.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-14">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-10 items-start">
        <div className="md:col-span-5">
          <h1 className="font-display text-3xl font-semibold text-[#1F2421]">
            Sign in to Library Management
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#555F59]">
            One common sign-in powered by Firebase Authentication and Cloud Firestore. Your role and account status are enforced by Firestore Security Rules before you enter any dashboard.
          </p>
          <div className="mt-8 pt-6 border-t border-[#E2E7E2] space-y-3 text-sm text-[#555F59]">
            <p className="font-semibold text-[#1F2421]">Account types</p>
            <p>
              <span className="font-medium text-[#1F2421]">Students:</span> Immediate catalog borrowing and donation access after entering your USN.
            </p>
            <p>
              <span className="font-medium text-[#1F2421]">Teachers / Managers:</span> Requests begin in Pending status until verified by an administrator.
            </p>
            <p>
              <span className="font-medium text-[#1F2421]">Administrators:</span> Verified administrator accounts are routed automatically to the admin console.
            </p>
          </div>
        </div>

        <div className="md:col-span-7">
          {!pendingFirebaseUser ? (
            <div className="rounded-2xl bg-white border border-[#E2E7E2] p-8">
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">Account sign in</h2>
              <p className="mt-2 text-sm text-[#555F59]">
                Sign in with your verified Google account to access borrowing, donations, exchanges, or staff dashboards.
              </p>

              {error && (
                <div role="alert" className="mt-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="mt-6 w-full h-12 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60 transition-colors flex items-center justify-center gap-3"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.805 10.023h-9.78v3.954h5.616c-.242 1.304-.978 2.408-2.083 3.146v2.616h3.372c1.974-1.817 3.112-4.494 3.112-7.665 0-.695-.064-1.372-.237-2.051Z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.025 22c2.756 0 5.069-.914 6.758-2.473l-3.372-2.616c-.914.614-2.082.976-3.386.976-2.605 0-4.812-1.76-5.598-4.124H2.94v2.699A10.197 10.197 0 0 0 12.025 22Z"
                  />
                  <path
                    fill="currentColor"
                    d="M6.427 13.763a6.126 6.126 0 0 1 0-3.526V7.538H2.94a10.205 10.205 0 0 0 0 8.924l3.487-2.699Z"
                  />
                  <path
                    fill="currentColor"
                    d="M12.025 6.113c1.498 0 2.843.515 3.9 1.525l2.927-2.927C17.087 3.063 14.775 2 12.025 2A10.197 10.197 0 0 0 2.94 7.538l3.487 2.699c.786-2.364 2.993-4.124 5.598-4.124Z"
                  />
                </svg>
                {signingIn ? 'Signing in...' : 'Continue with Google'}
              </button>

              <p className="mt-5 text-xs leading-relaxed text-[#555F59]">
                New accounts are guided through a quick Student or Teacher verification step right after sign-in.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-[#E2E7E2] p-8">
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">Complete your profile</h2>
              <p className="mt-1.5 text-sm text-[#555F59]">
                Signed in as <span className="font-medium text-[#1F2421]">{pendingFirebaseUser.email}</span>.
              </p>

              {error && (
                <div role="alert" className="mt-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
                  {error}
                </div>
              )}

              <form onSubmit={handleCompleteOnboarding} className="mt-6 space-y-4">
                <div className="flex items-center gap-2 p-1 rounded-lg bg-[#E7F0EA]" role="group" aria-label="Registration type">
                  <button
                    type="button"
                    onClick={() => setRoleType('STUDENT')}
                    className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                      roleType === 'STUDENT' ? 'bg-white text-[#1B4332] shadow-sm' : 'text-[#555F59]'
                    }`}
                  >
                    Student Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoleType('TEACHER')}
                    className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                      roleType === 'TEACHER' ? 'bg-white text-[#1B4332] shadow-sm' : 'text-[#555F59]'
                    }`}
                  >
                    Teacher Request
                  </button>
                </div>

                <div>
                  <label htmlFor="onb-name" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                    Full name
                  </label>
                  <input
                    id="onb-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>

                {roleType === 'STUDENT' ? (
                  <div>
                    <label htmlFor="onb-usn" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                      USN / Student ID
                    </label>
                    <input
                      id="onb-usn"
                      type="text"
                      required
                      placeholder="e.g. 1RV23CS042"
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                      className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm font-mono uppercase focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="onb-emp" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                      Employee ID
                    </label>
                    <input
                      id="onb-emp"
                      type="text"
                      required
                      placeholder="e.g. FAC-204"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                      className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm font-mono uppercase focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                    <p className="mt-1.5 text-xs text-[#555F59]">
                      Teacher accounts start with Pending status until an administrator approves your request.
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="flex-1 h-11 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
                  >
                    {savingProfile
                      ? 'Saving...'
                      : roleType === 'STUDENT'
                      ? 'Create Student Profile'
                      : 'Submit Teacher Request'}
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-11 px-4 rounded-lg border border-[#D4DDD6] text-sm font-medium text-[#555F59] hover:bg-[#F1F6F2]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export function PendingApprovalPage({
  user,
  onRefreshSession,
  onLogout,
}: {
  user: UserRecord | null;
  onRefreshSession: () => Promise<void>;
  onLogout: () => void;
}) {
  const [checking, setChecking] = useState(false);

  return (
    <main className="mx-auto max-w-[560px] px-6 py-20 text-center">
      <div className="mx-auto h-12 w-12 rounded-full bg-[#E7F0EA] text-[#1B4332] flex items-center justify-center">
        <Clock className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="mt-5 font-display text-3xl font-semibold text-[#1F2421]">
        Pending administrator approval
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-[#555F59]">
        {user ? `Hello ${user.fullName}. ` : ''}Your teacher / library manager registration is awaiting verification. Library management actions remain blocked by Firestore Security Rules until an administrator approves your account.
      </p>
      <div className="mt-8 flex items-center justify-center gap-3">
        <button
          type="button"
          disabled={checking}
          onClick={async () => {
            setChecking(true);
            await onRefreshSession();
            setChecking(false);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Check Status
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="px-5 py-2.5 rounded-lg border border-[#D4DDD6] bg-white text-sm font-medium text-[#1F2421] hover:bg-[#F1F6F2]"
        >
          Sign Out
        </button>
      </div>
    </main>
  );
}

export function AccessRestrictedPage({
  reason,
  onNavigate,
  onLogout,
}: {
  reason: 'suspended' | 'forbidden';
  onNavigate: (path: string) => void;
  onLogout: () => void;
}) {
  return (
    <main className="mx-auto max-w-[560px] px-6 py-20 text-center">
      <div className="mx-auto h-12 w-12 rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="mt-5 font-display text-3xl font-semibold text-[#1F2421]">
        {reason === 'suspended' ? 'Access restricted' : 'Permission denied'}
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-[#555F59]">
        {reason === 'suspended'
          ? 'Your account is currently suspended or declined. Protected library actions are blocked by Firestore Security Rules.'
          : 'You do not have permission to open this dashboard. Security rules enforce strict separation between Student, Teacher, and Administrator permissions.'}
      </p>
      <div className="mt-8 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/books')}
          className="px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225]"
        >
          Return to Catalog
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="px-5 py-2.5 rounded-lg border border-[#D4DDD6] bg-white text-sm font-medium text-[#1F2421] hover:bg-[#F1F6F2]"
        >
          Sign Out
        </button>
      </div>
    </main>
  );
}
