import { useEffect, useState } from 'react';
import { Download, LogOut } from 'lucide-react';
import type {
  BookRecord,
  BorrowRequestRecord,
  DashboardSummary,
  DonationRecord,
  ExchangeRecord,
  NotificationRecord,
  ReturnRecord,
  UserRecord,
} from '../shared/types.ts';
import { buildCsvReport } from '../shared/libraryRules.ts';
import { downloadCsvFile, formatShortDate } from '../lib/api.ts';
import {
  confirmReturnInFirestore,
  fetchMyNotifications,
  fetchStaffOverview,
  reviewBorrowInFirestore,
  reviewDonationInFirestore,
} from '../lib/firestoreService.ts';

type TeacherTab =
  | 'overview'
  | 'donations'
  | 'borrows'
  | 'returns'
  | 'overdue'
  | 'inventory'
  | 'exchanges'
  | 'students'
  | 'notifications';

interface StaffOverviewResponse {
  summary: DashboardSummary;
  donations: DonationRecord[];
  borrowRequests: Array<BorrowRequestRecord & { isOverdue?: boolean }>;
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
  books: BookRecord[];
  students: UserRecord[];
}

interface TeacherDashboardProps {
  user: UserRecord;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function TeacherDashboard({ user, onNavigate, onLogout, onRefreshCatalog, onToast }: TeacherDashboardProps) {
  const [tab, setTab] = useState<TeacherTab>('overview');
  const [data, setData] = useState<StaffOverviewResponse | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const loadData = async () => {
    try {
      const [overview, notif] = await Promise.all([
        fetchStaffOverview(),
        fetchMyNotifications(user.id),
      ]);
      setData(overview);
      setNotifications(notif);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load teacher dashboard.');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const reviewDonation = async (don: DonationRecord, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await reviewDonationInFirestore(user, don, decision);
      onToast('success', `Donation ${decision.toLowerCase()}.`);
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not review donation.');
    }
  };

  const reviewBorrow = async (req: BorrowRequestRecord, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await reviewBorrowInFirestore(user, req, decision);
      onToast('success', `Borrow request ${decision.toLowerCase()}.`);
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not process borrow request.');
    }
  };

  const confirmReturn = async (ret: ReturnRecord) => {
    try {
      await confirmReturnInFirestore(user, ret);
      onToast('success', 'Physical return confirmed. Book is now available again.');
      await loadData();
      await onRefreshCatalog();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to confirm return.');
    }
  };

  const exportReport = () => {
    if (!data) return;
    const csv = buildCsvReport(
      ['Book Title', 'Borrower', 'Status', 'Requested At', 'Due Date', 'Returned At'],
      data.borrowRequests.map((r) => [
        r.bookTitle,
        r.studentName,
        r.status,
        r.requestedAt.slice(0, 10),
        r.dueDate ? r.dueDate.slice(0, 10) : '',
        r.returnedAt ? r.returnedAt.slice(0, 10) : '',
      ])
    );
    downloadCsvFile('library-management-activity-report.csv', csv);
    onToast('success', 'Library activity report downloaded.');
  };

  const navItems: Array<{ id: TeacherTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'donations', label: `Donations (${data?.summary.pendingDonations ?? 0})` },
    { id: 'borrows', label: `Borrow Requests (${data?.summary.pendingBorrowRequests ?? 0})` },
    { id: 'returns', label: `Returns (${data?.summary.pendingReturns ?? 0})` },
    { id: 'overdue', label: `Overdue (${data?.summary.overdueBooks ?? 0})` },
    { id: 'inventory', label: 'Inventory' },
    { id: 'exchanges', label: 'Exchanges' },
    { id: 'students', label: 'Student History' },
    { id: 'notifications', label: 'Notifications' },
  ];

  const overdueList = data?.borrowRequests.filter((r) => r.isOverdue) ?? [];

  return (
    <div className="mx-auto max-w-[1320px] px-6 py-8 flex flex-col lg:flex-row gap-8">
      <aside className="lg:w-64 shrink-0">
        <div className="pb-5 border-b border-[#E2E7E2]">
          <p className="text-xs text-[#555F59]">Teacher / Library Manager</p>
          <p className="mt-1 font-display text-lg font-semibold text-[#1F2421] truncate">{user.fullName}</p>
          <p className="text-xs font-mono text-[#555F59] mt-0.5">{user.employeeId || user.email}</p>
        </div>
        <nav aria-label="Teacher Dashboard" className="mt-4 flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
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
          <button type="button" onClick={exportReport} className="flex items-center gap-2 text-sm text-[#1B4332] font-medium hover:underline underline-offset-4">
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV Report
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
              Library Manager Console
            </h1>
            <p className="mt-1 text-sm text-[#555F59]">
              Review donations, process borrowing requests atomically, and confirm physical book returns.
            </p>
          </div>
          <button
            type="button"
            onClick={exportReport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] shrink-0 self-start sm:self-auto"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download Report
          </button>
        </div>

        {!data ? (
          <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4 animate-pulse">
            {[1, 2, 3, 4].map((i) => <div key={i} className="h-24 rounded-xl bg-[#E7F0EA]" />)}
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Total books', value: data.summary.totalBooks },
                  { label: 'Available books', value: data.summary.availableBooks },
                  { label: 'Borrowed books', value: data.summary.borrowedBooks },
                  { label: 'Pending donations', value: data.summary.pendingDonations },
                  { label: 'Pending borrows', value: data.summary.pendingBorrowRequests },
                  { label: 'Pending returns', value: data.summary.pendingReturns },
                  { label: 'Overdue books', value: data.summary.overdueBooks },
                  { label: 'Exchange requests', value: data.summary.totalExchanges },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl bg-white border border-[#E2E7E2] p-5">
                    <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{stat.value}</p>
                    <p className="mt-1 text-xs text-[#555F59]">{stat.label}</p>
                  </div>
                ))}
              </div>
            )}

            {tab === 'donations' && (
              <div className="mt-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">Donation review queue</h2>
                {data.donations.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No donation records.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {data.donations.map((don) => (
                      <div key={don.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#1F2421]">{don.bookTitle}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">
                            Donor: {don.donorName} · <span className="font-mono tabular-nums">{formatShortDate(don.createdAt)}</span> · Status: {don.approvalStatus}
                          </p>
                        </div>
                        {don.approvalStatus === 'PENDING' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => reviewDonation(don, 'APPROVED')}
                              className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewDonation(don, 'REJECTED')}
                              className="px-3 py-1.5 rounded-md border border-[#D4DDD6] text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                            >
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

            {tab === 'borrows' && (
              <div className="mt-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">Borrowing requests</h2>
                {data.borrowRequests.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No borrowing requests yet.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                    <table className="w-full text-sm text-left">
                      <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Book</th>
                          <th className="px-4 py-3 font-medium">Student</th>
                          <th className="px-4 py-3 font-medium">Due date</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E7E2]">
                        {data.borrowRequests.map((req) => (
                          <tr key={req.id}>
                            <td className="px-4 py-3 font-medium text-[#1F2421]">{req.bookTitle}</td>
                            <td className="px-4 py-3 text-[#555F59]">{req.studentName}</td>
                            <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59]">{formatShortDate(req.dueDate)}</td>
                            <td className="px-4 py-3 text-xs font-medium">{req.status.replace(/_/g, ' ')}</td>
                            <td className="px-4 py-3 text-right">
                              {req.status === 'PENDING' && (
                                <div className="inline-flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => reviewBorrow(req, 'APPROVED')}
                                    className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => reviewBorrow(req, 'REJECTED')}
                                    className="px-3 py-1.5 rounded-md border border-[#D4DDD6] text-xs font-medium text-[#B91C1C]"
                                  >
                                    Reject
                                  </button>
                                </div>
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

            {tab === 'returns' && (
              <div className="mt-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">Confirm physical returns</h2>
                {data.returns.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No return requests awaiting confirmation.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {data.returns.map((ret) => (
                      <div key={ret.id} className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#1F2421]">{ret.bookTitle}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">
                            Borrower: {ret.studentName} · Requested <span className="font-mono tabular-nums">{formatShortDate(ret.requestedAt)}</span> · {ret.returnStatus}
                          </p>
                        </div>
                        {ret.returnStatus === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => confirmReturn(ret)}
                            className="px-3.5 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                          >
                            Confirm Physical Return
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'overdue' && (
              <div className="mt-6 space-y-3">
                <h2 className="font-display text-xl font-semibold text-[#1F2421]">Overdue books</h2>
                {overdueList.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No overdue books at this time.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {overdueList.map((req) => (
                      <div key={req.id} className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#B91C1C]">{req.bookTitle}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">
                            {req.studentName} · Due <span className="font-mono tabular-nums">{formatShortDate(req.dueDate)}</span>
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#B91C1C]">Overdue</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'inventory' && (
              <div className="mt-6 overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Title</th>
                      <th className="px-4 py-3 font-medium">ISBN</th>
                      <th className="px-4 py-3 font-medium">Category</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7E2]">
                    {data.books.map((b) => (
                      <tr key={b.id} className="hover:bg-[#F9FAF6]">
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => onNavigate(`/books/${b.id}`)} className="font-medium text-[#1F2421] hover:text-[#1B4332] text-left">
                            {b.title}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#555F59]">{b.isbn}</td>
                        <td className="px-4 py-3 text-xs text-[#555F59]">{b.category}</td>
                        <td className="px-4 py-3 text-xs font-medium">{b.availabilityStatus.replace(/_/g, ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'exchanges' && (
              <div className="mt-6">
                {data.exchanges.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No exchange requests logged yet.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {data.exchanges.map((exc) => (
                      <div key={exc.id} className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-[#1F2421]">{exc.offeredBookTitle} ↔ {exc.requestedBookTitle}</p>
                          <p className="text-xs text-[#555F59] mt-0.5">{exc.requesterName} → {exc.ownerName}</p>
                        </div>
                        <span className="text-xs font-semibold text-[#1B4332]">{exc.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'students' && (
              <div className="mt-6">
                {data.students.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No registered student accounts yet.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl bg-white border border-[#E2E7E2]">
                    <table className="w-full text-sm text-left">
                      <thead className="border-b border-[#E2E7E2] text-xs text-[#555F59]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Student</th>
                          <th className="px-4 py-3 font-medium">USN / ID</th>
                          <th className="px-4 py-3 font-medium">Email</th>
                          <th className="px-4 py-3 font-medium text-right">Loans</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E7E2]">
                        {data.students.map((stu) => {
                          const loanCount = data.borrowRequests.filter((r) => r.studentId === stu.id).length;
                          return (
                            <tr key={stu.id}>
                              <td className="px-4 py-3 font-medium text-[#1F2421]">{stu.fullName}</td>
                              <td className="px-4 py-3 font-mono text-xs text-[#555F59]">{stu.studentId || '—'}</td>
                              <td className="px-4 py-3 text-xs text-[#555F59]">{stu.email}</td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{loanCount}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tab === 'notifications' && (
              <div className="mt-6">
                {notifications.length === 0 ? (
                  <p className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">No notifications.</p>
                ) : (
                  <div className="divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-4">
                        <p className="text-sm font-semibold text-[#1F2421]">{n.title}</p>
                        <p className="text-xs text-[#555F59] mt-0.5">{n.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
