import { useEffect, useState } from 'react';
import { Download, LogOut, Trash2 } from 'lucide-react';
import type {
  ActivityLogRecord,
  BookRecord,
  BorrowRequestRecord,
  DashboardSummary,
  DonationRecord,
  ExchangeRecord,
  ReturnRecord,
  UserRecord,
} from '../shared/types.ts';
import { buildCsvReport } from '../shared/libraryRules.ts';
import { downloadCsvFile, formatShortDate } from '../lib/api.ts';
import { firebaseConfig } from '../lib/firebase.ts';
import {
  adminDeleteBookInFirestore,
  adminUpdateUserRoleInFirestore,
  adminUpdateUserStatusInFirestore,
  fetchAdminOverview,
  reviewDonationInFirestore,
  seedSampleCatalogInFirestore,
} from '../lib/firestoreService.ts';
import { ConfirmDialog } from './Layout.tsx';

type AdminTab =
  | 'overview'
  | 'teachers'
  | 'users'
  | 'books'
  | 'donations'
  | 'transactions'
  | 'messages'
  | 'logs';

interface AdminOverviewResponse {
  summary: DashboardSummary;
  users: UserRecord[];
  books: BookRecord[];
  donations: DonationRecord[];
  borrowRequests: Array<BorrowRequestRecord & { isOverdue?: boolean }>;
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
  activityLogs: ActivityLogRecord[];
  contactMessages: Array<{ id: string; name: string; email: string; subject: string; message: string; createdAt: string }>;
  categoryCounts: Record<string, number>;
}

interface AdminDashboardProps {
  user: UserRecord;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function AdminDashboard({ user, onNavigate, onLogout, onRefreshCatalog, onToast }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [confirmDeleteBook, setConfirmDeleteBook] = useState<BookRecord | null>(null);
  const [seeding, setSeeding] = useState(false);

  const loadData = async () => {
    try {
      const overview = await fetchAdminOverview();
      setData(overview);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load admin console.');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const handleSeedCatalog = async () => {
    setSeeding(true);
    try {
      const count = await seedSampleCatalogInFirestore(user);
      onToast('success', `Seeded ${count} sample books into Firestore.`);
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to seed sample catalog.');
    } finally {
      setSeeding(false);
    }
  };

  const updateUserStatus = async (targetId: string, status: UserRecord['accountStatus']) => {
    try {
      await adminUpdateUserStatusInFirestore(user, targetId, status);
      onToast('success', `Account status updated to ${status}.`);
      await loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update status.');
    }
  };

  const updateUserRole = async (targetId: string, role: 'STUDENT' | 'TEACHER') => {
    try {
      await adminUpdateUserRoleInFirestore(user, targetId, role);
      onToast('success', `Role updated to ${role}.`);
      await loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update role.');
    }
  };

  const reviewDonation = async (don: DonationRecord, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await reviewDonationInFirestore(user, don, decision);
      onToast('success', `Donation ${decision.toLowerCase()}.`);
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to review donation.');
    }
  };

  const deleteBook = async () => {
    if (!confirmDeleteBook) return;
    try {
      await adminDeleteBookInFirestore(user, confirmDeleteBook);
      onToast('success', `Removed "${confirmDeleteBook.title}".`);
      setConfirmDeleteBook(null);
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to remove book.');
      setConfirmDeleteBook(null);
    }
  };

  const exportLogsCsv = () => {
    if (!data) return;
    const csv = buildCsvReport(
      ['Timestamp', 'Actor', 'Role', 'Action', 'Description'],
      data.activityLogs.map((l) => [l.timestamp, l.userName, l.userRole, l.action, l.description])
    );
    downloadCsvFile('library-management-audit-logs.csv', csv);
    onToast('success', 'System audit logs exported.');
  };

  const pendingTeachers = data?.users.filter((u) => u.accountRole === 'TEACHER' && u.accountStatus === 'PENDING') ?? [];
  const maxCategoryCount = Math.max(1, ...Object.values(data?.categoryCounts ?? { a: 1 }));

  const navItems: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview & Analytics' },
    { id: 'teachers', label: `Teacher Approvals (${pendingTeachers.length})` },
    { id: 'users', label: 'Manage Users' },
    { id: 'books', label: 'All Books' },
    { id: 'donations', label: 'Donations' },
    { id: 'transactions', label: 'Borrows & Exchanges' },
    { id: 'messages', label: `Inquiries (${data?.contactMessages.length ?? 0})` },
    { id: 'logs', label: 'Activity Logs' },
  ];

  return (
    <div className="mx-auto max-w-[1340px] px-6 py-8 flex flex-col lg:flex-row gap-8">
      <aside className="lg:w-64 shrink-0">
        <div className="pb-5 border-b border-[#E2E7E2]">
          <p className="text-xs text-[#555F59]">Administrator Console</p>
          <p className="mt-1 font-display text-lg font-semibold text-[#1F2421] truncate">{user.fullName}</p>
          <p className="text-xs font-mono text-[#555F59] mt-0.5">{user.email}</p>
        </div>
        <nav aria-label="Admin Dashboard" className="mt-4 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`text-left px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id ? 'bg-[#1B4332] text-white' : 'text-[#555F59] hover:bg-[#E7F0EA] hover:text-[#1B4332]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-6 pt-5 border-t border-[#E2E7E2] hidden lg:flex flex-col gap-2">
          <button type="button" onClick={exportLogsCsv} className="flex items-center gap-2 text-sm text-[#1B4332] font-medium hover:underline underline-offset-4">
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Audit Logs
          </button>
          <button type="button" onClick={onLogout} className="mt-2 flex items-center gap-2 text-sm text-[#B91C1C] hover:underline underline-offset-4">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2E7E2]">
          <div>
            <h1 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
              System Administration
            </h1>
            <p className="mt-1 text-sm text-[#555F59]">
              Approve teacher accounts, steward user permissions, monitor catalog health, and audit sensitive actions.
            </p>
          </div>
          <button
            type="button"
            onClick={exportLogsCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] shrink-0 self-start sm:self-auto"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Logs
          </button>
        </div>

        {!data ? (
          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => <div key={i} className="h-24 rounded-xl bg-[#E7F0EA]" />)}
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="mt-6 space-y-8">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {[
                    { label: 'Total users', value: data.summary.totalUsers },
                    { label: 'Students', value: data.summary.totalStudents },
                    { label: 'Active teachers', value: data.summary.totalTeachers },
                    { label: 'Pending teachers', value: data.summary.pendingTeachers },
                    { label: 'Total books', value: data.summary.totalBooks },
                    { label: 'Donations', value: data.summary.totalDonations },
                    { label: 'Borrowed records', value: data.summary.totalBorrowedRecords },
                    { label: 'Exchanges', value: data.summary.totalExchanges },
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl bg-white border border-[#E2E7E2] p-5">
                      <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{stat.value}</p>
                      <p className="mt-1 text-xs text-[#555F59]">{stat.label}</p>
                    </div>
                  ))}
                </div>

                {/* Collection Analytics Chart */}
                <div className="rounded-xl bg-white border border-[#E2E7E2] p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold text-[#1F2421]">Books by category</h2>
                    {data.books.length === 0 && (
                      <button
                        type="button"
                        disabled={seeding}
                        onClick={handleSeedCatalog}
                        className="px-4 py-2 rounded-lg bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225] disabled:opacity-60 self-start sm:self-auto"
                      >
                        {seeding ? 'Seeding Catalog...' : 'Seed Sample Catalog (6 Books)'}
                      </button>
                    )}
                  </div>
                  {Object.keys(data.categoryCounts).length === 0 ? (
                    <p className="mt-4 text-sm text-[#555F59]">
                      Your Firestore catalog is currently empty. Use the button above to populate 6 starter books, or review submitted student donations.
                    </p>
                  ) : (
                    <div className="mt-5 space-y-3">
                      {Object.entries(data.categoryCounts)
                        .sort((a, b) => b[1] - a[1])
                        .map(([cat, count]) => (
                          <div key={cat} className="grid grid-cols-12 items-center gap-3 text-sm">
                            <span className="col-span-5 sm:col-span-4 truncate text-[#3B423E]">{cat}</span>
                            <div className="col-span-6 sm:col-span-7 h-2.5 rounded-full bg-[#E7F0EA] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#1B4332] transition-all duration-300"
                                style={{ width: `${Math.round((count / maxCategoryCount) * 100)}%` }}
                              />
                            </div>
                            <span className="col-span-1 text-right font-mono tabular-nums text-xs text-[#555F59]">{count}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-[#F1F6F2] border border-[#CBD4CD] p-5 text-sm text-[#3B423E]">
                  <p className="font-semibold text-[#1B4332]">Connected to Firebase Firestore</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#555F59]">
                    Live persistence is active on Firebase project <span className="font-mono text-[#1F2421]">{firebaseConfig.projectId}</span> using database <span className="font-mono text-[#1F2421]">{firebaseConfig.firestoreDatabaseId}</span>, Google Sign-In authentication, atomic Firestore transactions, and deployed <span className="font-mono text-[#1F2421]">firestore.rules</span>.
                  </p>
                </div>
              </div>
            )}

            {tab === 'teachers' && (
              <div className="mt-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">Pending teacher registrations</h2>
                {pendingTeachers.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">
                    No pending teacher registration requests right now.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {pendingTeachers.map((t) => (
                      <div key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#1F2421]">{t.fullName}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">
                            {t.email} · Employee ID <span className="font-mono">{t.employeeId || '—'}</span> · Requested <span className="font-mono tabular-nums">{formatShortDate(t.createdAt)}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateUserStatus(t.id, 'ACTIVE')}
                            className="px-3.5 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                          >
                            Approve Teacher
                          </button>
                          <button
                            type="button"
                            onClick={() => updateUserStatus(t.id, 'REJECTED')}
                            className="px-3.5 py-1.5 rounded-md border border-[#D4DDD6] text-xs font-medium text-[#B91C1C]"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'users' && (
              <div className="mt-6 overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                    <tr>
                      <th className="px-4 py-3 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7E2]">
                    {data.users.map((u) => {
                      const isAdmin = u.accountRole === 'ADMIN';
                      return (
                        <tr key={u.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#1F2421]">{u.fullName}</p>
                            <p className="text-xs text-[#555F59]">{u.email}</p>
                          </td>
                          <td className="px-4 py-3 text-xs font-medium">{u.accountRole}</td>
                          <td className="px-4 py-3 text-xs font-medium">
                            <span className={u.accountStatus === 'ACTIVE' ? 'text-[#1B4332]' : u.accountStatus === 'PENDING' ? 'text-[#B45309]' : 'text-[#B91C1C]'}>
                              {u.accountStatus}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isAdmin ? (
                              <span className="text-xs text-[#7A857E]">Protected Admin</span>
                            ) : (
                              <div className="inline-flex flex-wrap justify-end gap-2">
                                {u.accountRole === 'STUDENT' ? (
                                  <button
                                    type="button"
                                    onClick={() => updateUserRole(u.id, 'TEACHER')}
                                    className="px-2.5 py-1 rounded border border-[#D4DDD6] text-xs text-[#1B4332] hover:bg-[#F1F6F2]"
                                  >
                                    Promote Teacher
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => updateUserRole(u.id, 'STUDENT')}
                                    className="px-2.5 py-1 rounded border border-[#D4DDD6] text-xs text-[#555F59] hover:bg-[#F1F6F2]"
                                  >
                                    Revoke Teacher
                                  </button>
                                )}
                                {u.accountStatus === 'SUSPENDED' || u.accountStatus === 'REJECTED' || u.accountStatus === 'PENDING' ? (
                                  <button
                                    type="button"
                                    onClick={() => updateUserStatus(u.id, 'ACTIVE')}
                                    className="px-2.5 py-1 rounded bg-[#1B4332] text-white text-xs"
                                  >
                                    Activate
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => updateUserStatus(u.id, 'SUSPENDED')}
                                    className="px-2.5 py-1 rounded border border-[#FECACA] text-[#B91C1C] text-xs hover:bg-[#FEF2F2]"
                                  >
                                    Suspend
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'books' && (
              <div className="mt-6 space-y-4">
                {data.books.length === 0 ? (
                  <div className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-center">
                    <p className="text-sm text-[#555F59]">No books in Firestore yet.</p>
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={handleSeedCatalog}
                      className="mt-4 px-4 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
                    >
                      {seeding ? 'Seeding Catalog...' : 'Seed Sample Catalog (6 Books)'}
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                    <table className="w-full text-sm text-left">
                      <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Title</th>
                          <th className="px-4 py-3 font-medium">ISBN</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E7E2]">
                        {data.books.map((b) => (
                          <tr key={b.id}>
                            <td className="px-4 py-3">
                              <button type="button" onClick={() => onNavigate(`/books/${b.id}`)} className="font-medium text-[#1F2421] hover:text-[#1B4332] text-left">
                                {b.title}
                              </button>
                              <p className="text-xs text-[#555F59]">{b.author} · Donor: {b.ownerName}</p>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-[#555F59]">{b.isbn}</td>
                            <td className="px-4 py-3 text-xs font-medium">{b.availabilityStatus.replace(/_/g, ' ')}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                aria-label={`Remove ${b.title}`}
                                disabled={b.availabilityStatus === 'BORROWED'}
                                onClick={() => setConfirmDeleteBook(b)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#FECACA] text-xs text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'donations' && (
              <div className="mt-6">
                {data.donations.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No donations recorded yet.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {data.donations.map((d) => (
                      <div key={d.id} className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#1F2421]">{d.bookTitle}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">
                            {d.donorName} · {d.approvalStatus} · <span className="font-mono tabular-nums">{formatShortDate(d.createdAt)}</span>
                          </p>
                        </div>
                        {d.approvalStatus === 'PENDING' && (
                          <div className="flex gap-2">
                            <button type="button" onClick={() => reviewDonation(d, 'APPROVED')} className="px-3 py-1 rounded bg-[#1B4332] text-white text-xs">
                              Approve
                            </button>
                            <button type="button" onClick={() => reviewDonation(d, 'REJECTED')} className="px-3 py-1 rounded border border-[#D4DDD6] text-xs text-[#B91C1C]">
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'transactions' && (
              <div className="mt-6 space-y-6">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#1F2421]">Borrowing records</h2>
                  {data.borrowRequests.length === 0 ? (
                    <p className="mt-2 rounded-xl bg-white border border-[#E2E7E2] p-6 text-sm text-[#555F59]">No borrowing transactions yet.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                      {data.borrowRequests.map((r) => (
                        <div key={r.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                          <div>
                            <p className="font-medium text-[#1F2421]">{r.bookTitle}</p>
                            <p className="text-xs text-[#555F59]">{r.studentName} · <span className="font-mono tabular-nums">{formatShortDate(r.requestedAt)}</span></p>
                          </div>
                          <span className="text-xs font-medium">{r.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#1F2421]">Exchanges</h2>
                  {data.exchanges.length === 0 ? (
                    <p className="mt-2 rounded-xl bg-white border border-[#E2E7E2] p-6 text-sm text-[#555F59]">No exchanges yet.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                      {data.exchanges.map((e) => (
                        <div key={e.id} className="p-4 flex items-center justify-between gap-4 text-sm">
                          <p className="font-medium text-[#1F2421]">{e.offeredBookTitle} ↔ {e.requestedBookTitle}</p>
                          <span className="text-xs font-medium">{e.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'messages' && (
              <div className="mt-6 space-y-3">
                {data.contactMessages.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No contact inquiries yet.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {data.contactMessages.map((m) => (
                      <div key={m.id} className="p-5">
                        <div className="flex items-center justify-between text-xs text-[#555F59]">
                          <span className="font-semibold text-[#1F2421] text-sm">{m.subject}</span>
                          <span className="font-mono tabular-nums">{formatShortDate(m.createdAt)}</span>
                        </div>
                        <p className="text-xs text-[#555F59] mt-0.5">{m.name} ({m.email})</p>
                        <p className="text-sm text-[#3B423E] mt-2 leading-relaxed">{m.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'logs' && (
              <div className="mt-6 overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                      <th className="px-4 py-3 font-medium">Actor</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7E2]">
                    {data.activityLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59] whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#1F2421] whitespace-nowrap">
                          {log.userName} ({log.userRole})
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#1B4332] whitespace-nowrap">{log.action}</td>
                        <td className="px-4 py-3 text-xs text-[#555F59]">{log.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(confirmDeleteBook)}
        title="Remove book from catalog"
        message={`Are you sure you want to remove "${confirmDeleteBook?.title ?? ''}" from the library catalog? This action is recorded in the activity log.`}
        confirmLabel="Remove Book"
        destructive
        onConfirm={deleteBook}
        onCancel={() => setConfirmDeleteBook(null)}
      />
    </div>
  );
}
