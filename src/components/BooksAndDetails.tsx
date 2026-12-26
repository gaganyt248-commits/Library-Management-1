import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Search, Star } from 'lucide-react';
import { BOOK_CATEGORIES, type BookReviewRecord, type UserRecord } from '../shared/types.ts';
import { filterCatalogBooks } from '../shared/libraryRules.ts';
import { BookCover } from './BookCover.tsx';
import { formatShortDate } from '../lib/api.ts';
import { addBookReview, fetchBookDetail, requestBorrowInFirestore } from '../lib/firestoreService.ts';
import type { EnrichedBook } from './HomePage.tsx';

interface ExploreBooksProps {
  books: EnrichedBook[];
  initialQuery?: string;
  initialCategory?: string;
  onNavigate: (path: string) => void;
}

export function ExploreBooksPage({ books, initialQuery = '', initialCategory = 'ALL', onNavigate }: ExploreBooksProps) {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);
  const [availability, setAvailability] = useState<'ALL' | 'AVAILABLE' | 'BORROWED' | 'EXCHANGE'>('ALL');

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setCategory(initialCategory || 'ALL');
  }, [initialCategory]);

  const filtered = (filterCatalogBooks(books, { query, category, availability }) as EnrichedBook[]).sort(
    (a, b) => Number(Boolean(b.coverImageUrl)) - Number(Boolean(a.coverImageUrl))
  );

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-12">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#1F2421]">
            Explore Books
          </h1>
          <p className="mt-2 text-sm text-[#555F59]">
            Browse approved library holdings, check real-time availability, and open any volume to borrow or review.
          </p>
        </div>
        <p className="text-sm font-mono tabular-nums text-[#555F59]">
          {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
        </p>
      </div>

      {/* Filters toolbar */}
      <div className="mt-8 pb-6 border-b border-[#E2E7E2] flex flex-col lg:flex-row lg:items-center gap-4">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="catalog-search" className="sr-only">
            Search by title, author, or ISBN
          </label>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#555F59]" aria-hidden="true" />
          <input
            id="catalog-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, author, or ISBN..."
            className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-white pl-10 pr-4 text-sm focus:border-[#1B4332] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="catalog-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="catalog-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-11 rounded-lg border border-[#D4DDD6] bg-white pl-3.5 pr-8 text-sm text-[#1F2421] focus:border-[#1B4332] focus:outline-none"
            >
              <option value="ALL">All Categories</option>
              {BOOK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E7F0EA]" role="group" aria-label="Availability filter">
            {(
              [
                ['ALL', 'All'],
                ['AVAILABLE', 'Available'],
                ['BORROWED', 'Borrowed'],
                ['EXCHANGE', 'Exchange'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setAvailability(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  availability === val ? 'bg-white text-[#1B4332] shadow-sm' : 'text-[#555F59] hover:text-[#1F2421]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-16 text-center py-12 rounded-xl bg-white border border-[#E2E7E2]">
          <h2 className="font-display text-xl font-semibold text-[#1F2421]">No matching books</h2>
          <p className="mt-2 text-sm text-[#555F59]">
            Try clearing your search, choosing a different category, or seeding sample books from the Admin dashboard.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('ALL');
              setAvailability('ALL');
            }}
            className="mt-5 px-4 py-2 text-sm font-medium rounded-lg bg-[#1B4332] text-white hover:bg-[#143225]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {filtered.map((book) => (
            <button
              key={book.id}
              type="button"
              onClick={() => onNavigate(`/books/${book.id}`)}
              className="group text-left flex flex-col rounded-xl bg-white border border-[#E2E7E2] p-4 transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#1B4332]/40"
            >
              <BookCover book={book} />
              <div className="mt-4 flex-1 flex flex-col">
                <p className="text-xs text-[#555F59] truncate">
                  {book.category}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {book.condition}
                </p>
                <h2 className="mt-1.5 font-display text-base font-semibold leading-snug text-[#1F2421] group-hover:text-[#1B4332] line-clamp-2">
                  {book.title}
                </h2>
                <p className="mt-1 text-sm text-[#555F59] truncate">{book.author}</p>
                <div className="mt-auto pt-3 flex items-center justify-between text-xs border-t border-[#F1F6F2]">
                  <span className={book.availabilityStatus === 'AVAILABLE' ? 'font-medium text-[#1B4332]' : 'font-medium text-[#B45309]'}>
                    {book.availabilityStatus === 'AVAILABLE' ? 'Available' : 'Borrowed'}
                  </span>
                  {book.availableForExchange && (
                    <span className="text-[#52796F]">Exchangeable</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}

interface BookDetailsProps {
  bookId: string;
  user: UserRecord | null;
  onNavigate: (path: string) => void;
  onRefreshCatalog: () => Promise<void>;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function BookDetailsPage({ bookId, user, onNavigate, onRefreshCatalog, onToast }: BookDetailsProps) {
  const [book, setBook] = useState<EnrichedBook | null>(null);
  const [reviews, setReviews] = useState<BookReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [borrowing, setBorrowing] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadBook = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBookDetail(bookId);
      setBook(res.book);
      setReviews(res.reviews);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load book details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  const handleBorrow = async () => {
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (!book) return;
    setBorrowing(true);
    try {
      await requestBorrowInFirestore(user, book);
      onToast('success', 'Borrow request saved to Firestore. A teacher will review and assign a due date.');
      await onRefreshCatalog();
      await loadBook();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not submit borrow request.');
    } finally {
      setBorrowing(false);
    }
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onNavigate('/login');
      return;
    }
    setSubmittingReview(true);
    try {
      await addBookReview(user, bookId, rating, comment);
      setComment('');
      setRating(5);
      onToast('success', 'Review published.');
      await loadBook();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-[1100px] px-6 py-16">
        <div className="animate-pulse grid grid-cols-1 md:grid-cols-12 gap-10">
          <div className="md:col-span-4 aspect-[3/4] rounded-xl bg-[#E7F0EA]" />
          <div className="md:col-span-8 space-y-4">
            <div className="h-8 w-2/3 rounded bg-[#E7F0EA]" />
            <div className="h-5 w-1/3 rounded bg-[#E7F0EA]" />
            <div className="h-24 w-full rounded bg-[#E7F0EA]" />
          </div>
        </div>
      </main>
    );
  }

  if (error || !book) {
    return (
      <main className="mx-auto max-w-[1100px] px-6 py-16">
        <button
          type="button"
          onClick={() => onNavigate('/books')}
          className="inline-flex items-center gap-2 text-sm text-[#555F59] hover:text-[#1B4332]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to catalog
        </button>
        <div className="mt-8 rounded-xl bg-white border border-[#E2E7E2] p-10 text-center">
          <h1 className="font-display text-2xl font-semibold text-[#1F2421]">Book unavailable</h1>
          <p className="mt-2 text-sm text-[#555F59]">{error || 'This book could not be found.'}</p>
        </div>
      </main>
    );
  }

  const canBorrow = book.availabilityStatus === 'AVAILABLE' && (!user || user.accountStatus === 'ACTIVE');

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-12">
      <button
        type="button"
        onClick={() => onNavigate('/books')}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#555F59] hover:text-[#1B4332]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Explore Books
      </button>

      <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-10">
        <div className="md:col-span-4">
          <BookCover book={book} />
        </div>

        <div className="md:col-span-8 flex flex-col">
          <p className="text-sm text-[#555F59]">
            {book.category}
            <span className="mx-2" aria-hidden="true">·</span>
            {book.condition}
            <span className="mx-2" aria-hidden="true">·</span>
            <span className="font-mono text-xs tabular-nums">ISBN {book.isbn}</span>
          </p>
          <h1 className="mt-2 font-display text-3xl lg:text-4xl font-semibold text-[#1F2421]">
            {book.title}
          </h1>
          <p className="mt-2 text-lg text-[#555F59]">by {book.author}</p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className={book.availabilityStatus === 'AVAILABLE' ? 'font-semibold text-[#1B4332]' : 'font-semibold text-[#B45309]'}>
              Status: {book.availabilityStatus.replace(/_/g, ' ')}
            </span>
            <span aria-hidden="true" className="text-[#CBD4CD]">·</span>
            <span className="text-[#555F59]">Donated by {book.ownerName}</span>
            {book.avgRating ? (
              <>
                <span aria-hidden="true" className="text-[#CBD4CD]">·</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#1F2421]">
                  <Star className="h-4 w-4 fill-[#1B4332] text-[#1B4332]" aria-hidden="true" />
                  {book.avgRating} ({book.reviewCount})
                </span>
              </>
            ) : null}
          </div>

          <p className="mt-6 text-base leading-relaxed text-[#3B423E]">{book.description}</p>

          <div className="mt-8 flex flex-wrap items-center gap-3 pt-6 border-t border-[#E2E7E2]">
            {canBorrow ? (
              <button
                type="button"
                disabled={borrowing}
                onClick={handleBorrow}
                className="px-6 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60 transition-colors"
              >
                {borrowing ? 'Sending Request...' : user ? 'Request to Borrow' : 'Sign In to Borrow'}
              </button>
            ) : (
              <p className="text-sm font-medium text-[#B45309]">
                {book.availabilityStatus === 'BORROWED'
                  ? 'Currently borrowed by another reader.'
                  : book.availabilityStatus === 'PENDING_APPROVAL'
                  ? 'Awaiting teacher donation review.'
                  : 'Your account must be active to request loans.'}
              </p>
            )}

            {book.availableForExchange && book.availabilityStatus === 'AVAILABLE' && (
              <button
                type="button"
                onClick={() => onNavigate('/exchange')}
                className="px-5 py-2.5 rounded-lg border border-[#1B4332]/30 text-[#1B4332] text-sm font-medium hover:bg-[#F1F6F2] transition-colors"
              >
                Propose Exchange
              </button>
            )}
          </div>
          <p className="mt-3 text-xs text-[#555F59]">
            Standard loan duration is 14 days from teacher approval. Return requests are confirmed physically at the library desk.
          </p>
        </div>
      </div>

      {/* Ratings & Reviews */}
      <section className="mt-14 pt-10 border-t border-[#E2E7E2] grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-5">
          <h2 className="font-display text-2xl font-semibold text-[#1F2421]">Reader reviews</h2>
          <p className="mt-1 text-sm text-[#555F59]">
            Share how this edition helped your coursework or reading group.
          </p>

          {user && user.accountStatus === 'ACTIVE' ? (
            <form onSubmit={handleReviewSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="review-rating" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                  Rating
                </label>
                <select
                  id="review-rating"
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="h-11 w-full rounded-lg border border-[#D4DDD6] bg-white px-3 text-sm focus:border-[#1B4332] focus:outline-none"
                >
                  <option value={5}>5 — Essential</option>
                  <option value={4}>4 — Very Helpful</option>
                  <option value={3}>3 — Solid</option>
                  <option value={2}>2 — Fair</option>
                  <option value={1}>1 — Limited</option>
                </select>
              </div>
              <div>
                <label htmlFor="review-comment" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                  Your review
                </label>
                <textarea
                  id="review-comment"
                  rows={3}
                  required
                  minLength={4}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Notes on condition, clarity, or study value..."
                  className="w-full rounded-lg border border-[#D4DDD6] bg-white p-3 text-sm focus:border-[#1B4332] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submittingReview}
                className="px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60"
              >
                {submittingReview ? 'Posting...' : 'Post Review'}
              </button>
            </form>
          ) : (
            <p className="mt-5 text-sm text-[#555F59]">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="font-medium text-[#1B4332] underline underline-offset-4"
              >
                Sign in
              </button>{' '}
              with an active account to add a review.
            </p>
          )}
        </div>

        <div className="lg:col-span-7 space-y-4">
          {reviews.length === 0 ? (
            <div className="rounded-xl bg-white border border-[#E2E7E2] p-8 text-sm text-[#555F59]">
              No reviews yet for this book. Be the first reader to leave a note.
            </div>
          ) : (
            reviews.map((rev) => (
              <div key={rev.id} className="rounded-xl bg-white border border-[#E2E7E2] p-5">
                <div className="flex items-center justify-between gap-4 text-xs text-[#555F59]">
                  <span className="font-semibold text-[#1F2421] text-sm">{rev.userName}</span>
                  <span className="font-mono tabular-nums">{formatShortDate(rev.createdAt)}</span>
                </div>
                <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-mono tabular-nums text-[#1B4332]">
                  {rev.rating} / 5 stars
                </p>
                <p className="mt-2 text-sm leading-relaxed text-[#3B423E]">{rev.comment}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
