import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import {
  BOOK_CATEGORIES,
  type BookCondition,
  type BookRecord,
  type ExchangeRecord,
  type UserRecord,
} from '../shared/types.ts';
import { VALID_CONDITIONS, validateBookInput } from '../shared/libraryRules.ts';
import { formatShortDate } from '../lib/api.ts';
import {
  createExchangeInFirestore,
  fetchStudentData,
  respondExchangeInFirestore,
  submitDonation,
  toggleBookExchangeInFirestore,
} from '../lib/firestoreService.ts';
import { BookCover } from './BookCover.tsx';

interface DonatePageProps {
  user: UserRecord | null;
  onNavigate: (path: string) => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function DonatePage({ user, onNavigate, onRefreshCatalog, onToast }: DonatePageProps) {
  const [form, setForm] = useState({
    title: '',
    author: '',
    isbn: '',
    category: BOOK_CATEGORIES[0] as string,
    description: '',
    condition: 'Good' as BookCondition,
    availableForExchange: false,
    coverImageUrl: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  if (!user) {
    return (
      <main className="mx-auto max-w-[640px] px-6 py-20 text-center">
        <h1 className="font-display text-3xl font-semibold text-[#1F2421]">Donate a book</h1>
        <p className="mt-3 text-sm text-[#555F59]">
          Please sign in with an active student, teacher, or administrator account to submit a book donation for review.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/login')}
          className="mt-6 px-6 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225]"
        >
          Sign In to Donate
        </button>
      </main>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    const validation = validateBookInput(form);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setError('Please correct the highlighted fields.');
      return;
    }
    setSubmitting(true);
    try {
      await submitDonation(user, form);
      onToast('success', 'Donation saved to Firestore! Status is Pending until reviewed by a teacher.');
      await onRefreshCatalog();
      setForm({
        title: '',
        author: '',
        isbn: '',
        category: BOOK_CATEGORIES[0],
        description: '',
        condition: 'Good',
        availableForExchange: false,
        coverImageUrl: '',
      });
      onNavigate(user.accountRole === 'STUDENT' ? '/student' : user.accountRole === 'TEACHER' ? '/teacher' : '/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit donation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-[960px] px-6 py-12">
      <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#1F2421]">
        Donate a book
      </h1>
      <p className="mt-2 text-sm text-[#555F59] max-w-2xl">
        Every submitted book enters Pending review in Firestore. Once approved by a teacher or library manager, it becomes visible in the public catalog.
      </p>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-8 rounded-2xl bg-white border border-[#E2E7E2] p-7 space-y-5">
          {error && (
            <div role="alert" className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B]">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="don-title" className="block text-sm font-medium text-[#1F2421] mb-1.5">Book title</label>
              <input
                id="don-title"
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
              />
              {fieldErrors.title && <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.title}</p>}
            </div>
            <div>
              <label htmlFor="don-author" className="block text-sm font-medium text-[#1F2421] mb-1.5">Author</label>
              <input
                id="don-author"
                type="text"
                required
                value={form.author}
                onChange={(e) => setForm({ ...form, author: e.target.value })}
                className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
              />
              {fieldErrors.author && <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.author}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="don-isbn" className="block text-sm font-medium text-[#1F2421] mb-1.5">ISBN</label>
              <input
                id="don-isbn"
                type="text"
                required
                placeholder="978-0-14-312774-1"
                value={form.isbn}
                onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm font-mono focus:border-[#1B4332] focus:bg-white focus:outline-none"
              />
              {fieldErrors.isbn && <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.isbn}</p>}
            </div>
            <div>
              <label htmlFor="don-category" className="block text-sm font-medium text-[#1F2421] mb-1.5">Category</label>
              <select
                id="don-category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
              >
                {BOOK_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="don-condition" className="block text-sm font-medium text-[#1F2421] mb-1.5">Condition</label>
              <select
                id="don-condition"
                value={form.condition}
                onChange={(e) => setForm({ ...form, condition: e.target.value as BookCondition })}
                className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
              >
                {VALID_CONDITIONS.map((cond) => <option key={cond} value={cond}>{cond}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="don-desc" className="block text-sm font-medium text-[#1F2421] mb-1.5">Description</label>
            <textarea
              id="don-desc"
              rows={4}
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Briefly describe the edition, contents, and any highlights or notes inside..."
              className="w-full rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] p-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
            />
            {fieldErrors.description && <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.description}</p>}
          </div>

          <div>
            <label htmlFor="don-cover-url" className="block text-sm font-medium text-[#1F2421] mb-1.5">
              Cover image URL (optional HTTPS link; leave blank for a clothbound cover)
            </label>
            <input
              id="don-cover-url"
              type="url"
              placeholder="https://example.org/book-cover.jpg"
              value={form.coverImageUrl}
              onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })}
              className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
            />
            {fieldErrors.coverImageUrl && <p className="mt-1 text-xs text-[#B91C1C]">{fieldErrors.coverImageUrl}</p>}
          </div>

          <label className="flex items-start gap-3 text-sm text-[#3B423E] cursor-pointer">
            <input
              type="checkbox"
              checked={form.availableForExchange}
              onChange={(e) => setForm({ ...form, availableForExchange: e.target.checked })}
              className="mt-1 h-4 w-4 accent-[#1B4332]"
            />
            <span>Also list this book as available for peer-to-peer book exchange after approval.</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
          >
            {submitting ? 'Submitting Donation...' : 'Submit Donation for Review'}
          </button>
        </form>

        <aside className="lg:col-span-4 rounded-2xl bg-[#F1F6F2] border border-[#E2E7E2] p-5">
          <p className="text-xs font-medium text-[#555F59] mb-3">Catalog card preview</p>
          <BookCover
            book={{
              title: form.title || 'Your Book Title',
              author: form.author || 'Author Name',
              category: form.category,
              coverImageUrl: form.coverImageUrl,
              coverTone: 'forest',
            }}
          />
          <p className="mt-4 text-xs leading-relaxed text-[#555F59]">
            Donor: <span className="text-[#1F2421] font-medium">{user.fullName}</span><br />
            Initial status: <span className="text-[#B45309] font-medium">Pending Approval</span>
          </p>
        </aside>
      </div>
    </main>
  );
}

interface ExchangePageProps {
  books: BookRecord[];
  user: UserRecord | null;
  onNavigate: (path: string) => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function ExchangePage({ books, user, onNavigate, onRefreshCatalog, onToast }: ExchangePageProps) {
  const [exchanges, setExchanges] = useState<ExchangeRecord[]>([]);
  const [myBooks, setMyBooks] = useState<BookRecord[]>([]);
  const [requestedBookId, setRequestedBookId] = useState<string>('');
  const [offeredBookId, setOfferedBookId] = useState<string>('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadExchangeData = async () => {
    if (!user || user.accountStatus !== 'ACTIVE') return;
    try {
      const res = await fetchStudentData(user.id);
      setExchanges(res.exchanges);
      setMyBooks(res.myBooks.filter((b) => b.availabilityStatus === 'AVAILABLE'));
    } catch {
      // Quietly handle if unauthorized
    }
  };

  useEffect(() => {
    loadExchangeData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const exchangeListings = books.filter(
    (b) => b.availabilityStatus === 'AVAILABLE' && b.availableForExchange
  );

  const handleToggleListing = async (book: BookRecord) => {
    try {
      await toggleBookExchangeInFirestore(book.id, !book.availableForExchange);
      onToast('success', book.availableForExchange ? 'Removed from exchange list.' : 'Listed for exchange.');
      await onRefreshCatalog();
      await loadExchangeData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update exchange status.');
    }
  };

  const handleCreateExchange = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onNavigate('/login');
      return;
    }
    const offered = myBooks.find((b) => b.id === offeredBookId);
    const requested = exchangeListings.find((b) => b.id === requestedBookId);
    if (!offered || !requested) {
      onToast('error', 'Select both the book you offer and the book you want.');
      return;
    }
    setSubmitting(true);
    try {
      await createExchangeInFirestore(user, offered, requested, note);
      setNote('');
      setRequestedBookId('');
      setOfferedBookId('');
      onToast('success', 'Exchange proposal saved to Firestore.');
      await loadExchangeData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not send exchange request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (exc: ExchangeRecord, decision: 'ACCEPTED' | 'REJECTED' | 'CANCELLED') => {
    if (!user) return;
    try {
      await respondExchangeInFirestore(user, exc, decision);
      onToast('success', `Exchange ${decision.toLowerCase()}.`);
      await onRefreshCatalog();
      await loadExchangeData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update exchange.');
    }
  };

  const othersListings = exchangeListings.filter((b) => !user || b.ownerId !== user.id);

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#1F2421]">
            Book Exchange
          </h1>
          <p className="mt-2 text-sm text-[#555F59]">
            Swap approved books directly with other readers and track every exchange request.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/donate')}
          className="px-4 py-2 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] self-start md:self-auto"
        >
          Add a Book to Exchange
        </button>
      </div>

      <section className="mt-10">
        <h2 className="font-display text-2xl font-semibold text-[#1F2421]">Available for swap</h2>
        {exchangeListings.length === 0 ? (
          <div className="mt-4 rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">
            No books are currently marked for exchange.
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {exchangeListings.map((book) => {
              const isMine = user && book.ownerId === user.id;
              return (
                <div key={book.id} className="rounded-xl bg-white border border-[#E2E7E2] p-4 flex flex-col">
                  <button type="button" onClick={() => onNavigate(`/books/${book.id}`)} className="text-left group">
                    <BookCover book={book} />
                    <p className="mt-3 text-xs text-[#555F59]">{book.category} · {book.condition}</p>
                    <h3 className="mt-1 font-display text-base font-semibold text-[#1F2421] group-hover:text-[#1B4332] line-clamp-2">
                      {book.title}
                    </h3>
                  </button>
                  <p className="mt-1 text-xs text-[#555F59]">Owner: {book.ownerName}</p>
                  <div className="mt-auto pt-3">
                    {isMine ? (
                      <button
                        type="button"
                        onClick={() => handleToggleListing(book)}
                        className="w-full py-2 text-xs font-medium rounded-lg border border-[#D4DDD6] text-[#555F59] hover:bg-[#F1F6F2]"
                      >
                        Unlist from Exchange
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!user) {
                            onNavigate('/login');
                            return;
                          }
                          setRequestedBookId(book.id);
                          document.getElementById('exchange-proposal-form')?.scrollIntoView({ behavior: 'smooth' });
                        }}
                        className="w-full py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143225]"
                      >
                        Request Exchange
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {user && user.accountStatus === 'ACTIVE' && (
        <section id="exchange-proposal-form" className="mt-14 pt-10 border-t border-[#E2E7E2] grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5 rounded-2xl bg-white border border-[#E2E7E2] p-6">
            <h2 className="font-display text-xl font-semibold text-[#1F2421] flex items-center gap-2">
              <ArrowLeftRight className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
              Propose a swap
            </h2>
            {myBooks.length === 0 ? (
              <p className="mt-3 text-sm text-[#555F59]">
                You do not have an approved available book to offer yet. Donate a book first so teachers can verify it for exchange.
              </p>
            ) : (
              <form onSubmit={handleCreateExchange} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="exc-want" className="block text-sm font-medium text-[#1F2421] mb-1">
                    Book you want
                  </label>
                  <select
                    id="exc-want"
                    required
                    value={requestedBookId}
                    onChange={(e) => setRequestedBookId(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3 text-sm focus:border-[#1B4332] focus:outline-none"
                  >
                    <option value="">Select a listing...</option>
                    {othersListings.map((b) => (
                      <option key={b.id} value={b.id}>{b.title} ({b.ownerName})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exc-offer" className="block text-sm font-medium text-[#1F2421] mb-1">
                    Your book to offer
                  </label>
                  <select
                    id="exc-offer"
                    required
                    value={offeredBookId}
                    onChange={(e) => setOfferedBookId(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3 text-sm focus:border-[#1B4332] focus:outline-none"
                  >
                    <option value="">Select one of your books...</option>
                    {myBooks.map((b) => (
                      <option key={b.id} value={b.id}>{b.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exc-note" className="block text-sm font-medium text-[#1F2421] mb-1">
                    Note (optional)
                  </label>
                  <textarea
                    id="exc-note"
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Preferred handoff time or condition details..."
                    className="w-full rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] p-3 text-sm focus:border-[#1B4332] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
                >
                  {submitting ? 'Sending...' : 'Send Exchange Proposal'}
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7">
            <h2 className="font-display text-xl font-semibold text-[#1F2421]">Your exchange requests</h2>
            {exchanges.length === 0 ? (
              <div className="mt-4 rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">
                No exchange requests yet.
              </div>
            ) : (
              <div className="mt-4 divide-y divide-[#E2E7E2] rounded-xl bg-white border border-[#E2E7E2]">
                {exchanges.map((exc) => {
                  const isOwner = exc.ownerId === user.id;
                  return (
                    <div key={exc.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[#1F2421]">
                          {exc.offeredBookTitle} ↔ {exc.requestedBookTitle}
                        </p>
                        <p className="mt-1 text-xs text-[#555F59]">
                          From {exc.requesterName} to {exc.ownerName}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatShortDate(exc.createdAt)}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className={exc.status === 'ACCEPTED' ? 'text-[#1B4332] font-medium' : exc.status === 'PENDING' ? 'text-[#B45309] font-medium' : 'text-[#555F59]'}>
                            {exc.status}
                          </span>
                        </p>
                        {exc.note && <p className="mt-1 text-xs text-[#555F59]">{exc.note}</p>}
                      </div>
                      {exc.status === 'PENDING' && (
                        <div className="flex items-center gap-2 shrink-0">
                          {isOwner || user.accountRole === 'ADMIN' || user.accountRole === 'TEACHER' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRespond(exc, 'ACCEPTED')}
                                className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white text-xs font-medium hover:bg-[#143225]"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRespond(exc, 'REJECTED')}
                                className="px-3 py-1.5 rounded-md border border-[#D4DDD6] text-xs font-medium text-[#1F2421] hover:bg-[#F1F6F2]"
                              >
                                Decline
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRespond(exc, 'CANCELLED')}
                              className="px-3 py-1.5 rounded-md border border-[#D4DDD6] text-xs font-medium text-[#555F59] hover:bg-[#F1F6F2]"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
