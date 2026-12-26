import { useEffect, useState, type FormEvent } from 'react';
import { Bell, BookOpen, LogOut } from 'lucide-react';
import type {
  BookRecord,
  BorrowRequestRecord,
  DonationRecord,
  ExchangeRecord,
  NotificationRecord,
  UserRecord,
} from '../shared/types.ts';
import { getDaysRemaining, isBorrowOverdue } from '../shared/libraryRules.ts';
import { formatShortDate } from '../lib/api.ts';
import {
  fetchStudentData,
  markNotificationReadInFirestore,
  requestReturnInFirestore,
  updateOwnProfileName,
} from '../lib/firestoreService.ts';

type StudentTab = 'overview' | 'borrows' | 'donations' | 'exchanges' | 'notifications' | 'profile';

interface StudentDashboardProps {
  user: UserRecord;
  books: BookRecord[];
  initialTab?: StudentTab;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onUserUpdated: (user: UserRecord) => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function StudentDashboard({
  user,
  books,
  initialTab = 'overview',
  onNavigate,
  onLogout,
  onUserUpdated,
  onRefreshCatalog,
  onToast,
}: StudentDashboardProps) {
  const [tab, setTab] = useState<StudentTab>(initialTab);
  const [borrows, setBorrows] = useState<BorrowRequestRecord[]>([]);
  const [donations, setDonations] = useState<DonationRecord[]>([]);
  const [exchanges, setExchanges] = useState<ExchangeRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [profileName, setProfileName] = useState(user.fullName);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = async () => {
    try {
      const res = await fetchStudentData(user.id);
      setBorrows(res.borrowRequests);
      setDonations(res.donations);
      setExchanges(res.exchanges);
      setNotifications(res.notifications);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load dashboard records.');
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const activeBorrows = borrows.filter((b) => b.status === 'APPROVED' || b.status === 'RETURN_REQUESTED');
  const pendingBorrows = borrows.filter((b) => b.status === 'PENDING');
  const unreadNotifs = notifications.filter((n) => !n.isRead);
  const availableCount = books.filter((b) => b.availabilityStatus === 'AVAILABLE').length;

  const handleRequestReturn = async (req: BorrowRequestRecord) => {
    try {
      await requestReturnInFirestore(user, req);
      onToast('success', 'Return request submitted. A teacher will confirm physical handoff.');
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to submit return request.');
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationReadInFirestore(id);
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await Promise.all(unreadNotifs.map((n) => markNotificationReadInFirestore(n.id)));
      await loadData();
    } catch {
      // ignore
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateOwnProfileName(user, profileName);
      onUserUpdated(updated);
      onToast('success', 'Profile updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const navItems: Array<{ id: StudentTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'borrows', label: 'Borrowings & Returns' },
    { id: 'donations', label: 'My Donations' },
    { id: 'exchanges', label: 'My Exchanges' },
    { id: 'notifications', label: `Notifications (${unreadNotifs.length})` },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <div className="mx-auto max-w-[1280px] px-6 py-8 flex flex-col lg:flex-row gap-8">
      {/* Sidebar */}
      <aside className="lg:w-60 shrink-0">
        <div className="pb-5 border-b border-[#E2E7E2]">
          <p className="text-xs text-[#555F59]">Student Workspace</p>
          <p className="mt-1 font-display text-lg font-semibold text-[#1F2421] truncate">{user.fullName}</p>
          <p className="text-xs font-mono text-[#555F59] mt-0.5">{user.studentId || user.email}</p>
        </div>
        <nav aria-label="Student Dashboard" className="mt-4 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`text-left px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#555F59] hover:bg-[#E7F0EA] hover:text-[#1B4332]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-6 pt-5 border-t border-[#E2E7E2] hidden lg:flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/books')}
            className="flex items-center gap-2 text-sm text-[#1B4332] font-medium hover:underline underline-offset-4"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Explore Books
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/donate')}
            className="text-left text-sm text-[#555F59] hover:text-[#1B4332]"
          >
            Donate a Book
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 flex items-center gap-2 text-sm text-[#B91C1C] hover:underline underline-offset-4"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2E7E2]">
          <div>
            <h1 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
              Welcome back, {user.fullName.split(' ')[0]}
            </h1>
            <p className="mt-1 text-sm text-[#555F59]">
              Track borrowed books, due dates, donations, and peer exchanges in one place.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/donate')}
              className="px-4 py-2 rounded-lg border border-[#D4DDD6] bg-white text-sm font-medium text-[#1F2421] hover:bg-[#F1F6F2] whitespace-nowrap"
            >
              Donate Book
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/books')}
              className="px-4 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] whitespace-nowrap"
            >
              Explore Books
            </button>
          </div>
        </div>

        {tab === 'overview' && (
          <div className="mt-6 space-y-8">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {[
                { label: 'Available books', value: availableCount },
                { label: 'Currently borrowed', value: activeBorrows.length },
                { label: 'Pending borrow requests', value: pendingBorrows.length },
                { label: 'My donated books', value: donations.length },
                { label: 'My exchange requests', value: exchanges.length },
                { label: 'Unread notifications', value: unreadNotifs.length },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-white border border-[#E2E7E2] p-5">
                  <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{stat.value}</p>
                  <p className="mt-1 text-xs text-[#555F59]">{stat.label}</p>
                </div>
              ))}
            </div>

            <div>
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">Active loans & reminders</h2>
              {activeBorrows.length === 0 ? (
                <p className="mt-3 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-6">
                  You have no active borrowed books. Visit Explore Books to request your next read.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                      <tr>
                        <th className="px-4 py-3 font-medium">Book</th>
                        <th className="px-4 py-3 font-medium">Due date</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E7E2]">
                      {activeBorrows.map((req) => {
                        const overdue = isBorrowOverdue(req);
                        const daysLeft = getDaysRemaining(req.dueDate);
                        return (
                          <tr key={req.id} className="hover:bg-[#F9FAF6]">
                            <td className="px-4 py-3 font-medium text-[#1F2421]">{req.bookTitle}</td>
                            <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59]">
                              {formatShortDate(req.dueDate)}
                              {daysLeft !== null && (
                                <span className={`ml-2 ${overdue ? 'text-[#B91C1C] font-semibold' : 'text-[#555F59]'}`}>
                                  ({overdue ? 'Overdue' : `${daysLeft}d left`})
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs font-medium">
                              {req.status === 'RETURN_REQUESTED' ? 'Return pending confirmation' : overdue ? 'Overdue' : 'Borrowed'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {req.status === 'APPROVED' && (
                                <button
                                  type="button"
                                  onClick={() => handleRequestReturn(req)}
                                  className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                                >
                                  Request Return
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">Recent notifications</h2>
              {notifications.length === 0 ? (
                <p className="mt-3 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-6">
                  No notifications yet.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                  {notifications.slice(0, 4).map((n) => (
                    <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#1F2421]">{n.title}</p>
                        <p className="mt-0.5 text-xs text-[#555F59]">{n.message}</p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#555F59] shrink-0">
                        {formatShortDate(n.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'borrows' && (
          <div className="mt-6">
            <h2 className="font-display text-xl font-semibold text-[#1F2421]">Borrowing history & returns</h2>
            {borrows.length === 0 ? (
              <p className="mt-4 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-8">
                You have not requested any books yet.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Book</th>
                      <th className="px-4 py-3 font-medium">Requested</th>
                      <th className="px-4 py-3 font-medium">Due date</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7E2]">
                    {borrows.map((req) => (
                      <tr key={req.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#1F2421]">{req.bookTitle}</p>
                          <p className="text-xs text-[#555F59]">{req.bookAuthor}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59]">
                          {formatShortDate(req.requestedAt)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59]">
                          {formatShortDate(req.dueDate)}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#1F2421]">
                          {req.status.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {req.status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() => handleRequestReturn(req)}
                              className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                            >
                              Request Return
                            </button>
                          )}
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
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">My donated books</h2>
              <button
                type="button"
                onClick={() => onNavigate('/donate')}
                className="text-sm font-medium text-[#1B4332] underline underline-offset-4"
              >
                New donation
              </button>
            </div>
            {donations.length === 0 ? (
              <p className="mt-4 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-8">
                You have not donated any books yet.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                {donations.map((don) => (
                  <div key={don.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#1F2421]">{don.bookTitle}</p>
                      <p className="text-xs text-[#555F59] mt-0.5">
                        Submitted <span className="font-mono tabular-nums">{formatShortDate(don.createdAt)}</span>
                        {don.reviewedByName && ` · Reviewed by ${don.reviewedByName}`}
                      </p>
                      {don.reviewNote && <p className="text-xs text-[#555F59] mt-1">Note: {don.reviewNote}</p>}
                    </div>
                    <span className={`text-xs font-semibold ${
                      don.approvalStatus === 'APPROVED' ? 'text-[#1B4332]' : don.approvalStatus === 'REJECTED' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                    }`}>
                      {don.approvalStatus}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'exchanges' && (
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#1F2421]">My exchanges</h2>
              <button
                type="button"
                onClick={() => onNavigate('/exchange')}
                className="text-sm font-medium text-[#1B4332] underline underline-offset-4"
              >
                Open exchange board
              </button>
            </div>
            {exchanges.length === 0 ? (
              <p className="mt-4 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-8">
                No exchange requests yet.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                {exchanges.map((exc) => (
                  <div key={exc.id} className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#1F2421]">{exc.offeredBookTitle} ↔ {exc.requestedBookTitle}</p>
                      <p className="text-xs text-[#555F59] mt-0.5">
                        {exc.requesterName} → {exc.ownerName} · <span className="font-mono tabular-nums">{formatShortDate(exc.createdAt)}</span>
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#1B4332]">{exc.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'notifications' && (
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#1F2421] flex items-center gap-2">
                <Bell className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                Notifications
              </h2>
              {unreadNotifs.length > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-sm font-medium text-[#1B4332] underline underline-offset-4"
                >
                  Mark all as read
                </button>
              )}
            </div>
            {notifications.length === 0 ? (
              <p className="mt-4 text-sm text-[#555F59] rounded-xl bg-white border border-[#E2E7E2] p-8">
                All caught up. Updates on donations, loans, and due dates will appear here.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                {notifications.map((n) => (
                  <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-70' : ''}`}>
                    <div>
                      <p className="text-sm font-semibold text-[#1F2421]">{n.title}</p>
                      <p className="text-xs text-[#555F59] mt-1">{n.message}</p>
                      <p className="text-xs font-mono tabular-nums text-[#7A857E] mt-1">{formatShortDate(n.createdAt)}</p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="text-xs font-medium text-[#1B4332] underline underline-offset-4 shrink-0"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="mt-6 max-w-lg">
            <h2 className="font-display text-xl font-semibold text-[#1F2421]">Account profile</h2>
            <form onSubmit={handleSaveProfile} className="mt-4 rounded-xl bg-white border border-[#E2E7E2] p-6 space-y-4">
              <div>
                <label htmlFor="prof-name" className="block text-sm font-medium text-[#1F2421] mb-1.5">Full name</label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm pt-2 border-t border-[#E2E7E2]">
                <div>
                  <p className="text-xs text-[#555F59]">Role (Firestore rule-enforced)</p>
                  <p className="font-semibold text-[#1F2421] mt-0.5">{user.accountRole}</p>
                </div>
                <div>
                  <p className="text-xs text-[#555F59]">Status</p>
                  <p className="font-semibold text-[#1B4332] mt-0.5">{user.accountStatus}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-[#555F59]">Email</p>
                  <p className="font-medium text-[#1F2421] mt-0.5">{user.email}</p>
                </div>
              </div>
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
