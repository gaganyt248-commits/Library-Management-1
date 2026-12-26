import { useState, type FormEvent } from 'react';
import { ArrowRight, Search, Star } from 'lucide-react';
import { BOOK_CATEGORIES, type BookRecord } from '../shared/types.ts';
import { BookCover } from './BookCover.tsx';
import { submitContactMessage } from '../lib/firestoreService.ts';

export type EnrichedBook = BookRecord & { avgRating?: number; reviewCount?: number };

interface HomePageProps {
  books: EnrichedBook[];
  summary: { totalBooks: number; availableBooks: number; totalDonated: number; exchangeListings: number };
  onNavigate: (path: string) => void;
  onSearchCatalog: (query: string, category?: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_library_reading_room_1798298756586.jpg';
const EXCHANGE_IMAGE = '/src/assets/images/community_book_exchange_1798298759108.jpg';

export function HomePage({ books, summary, onNavigate, onSearchCatalog, onToast }: HomePageProps) {
  const [heroQuery, setHeroQuery] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', subject: '', message: '' });
  const [sending, setSending] = useState(false);
  const [contactSent, setContactSent] = useState(false);

  const popularBooks = books.filter((b) => b.popular).slice(0, 4);
  const recentBooks = [...books]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 4);

  const handleHeroSearch = (e: FormEvent) => {
    e.preventDefault();
    onSearchCatalog(heroQuery.trim());
  };

  const handleContactSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      await submitContactMessage(contact);
      setContact({ name: '', email: '', subject: '', message: '' });
      setContactSent(true);
      onToast('success', 'Your message has been saved in Firestore for the library coordinators.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <main>
      {/* Hero Split */}
      <section className="mx-auto max-w-[1200px] px-6 pt-12 pb-10 lg:pt-16 lg:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <h1 className="font-display text-[clamp(2.25rem,4.2vw,3.6rem)] font-semibold leading-[1.08] tracking-tight text-[#1F2421]">
              A World of Books, Shared by Everyone.
            </h1>
            <p className="mt-5 text-base lg:text-lg leading-relaxed text-[#555F59] max-w-xl">
              Discover, Borrow, Donate and Exchange Books in Your Community.
            </p>

            <form onSubmit={handleHeroSearch} className="mt-8 flex flex-col sm:flex-row gap-3 max-w-xl" role="search">
              <div className="relative flex-1">
                <label htmlFor="hero-search" className="sr-only">
                  Search books by title, author, or ISBN
                </label>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#555F59]" aria-hidden="true" />
                <input
                  id="hero-search"
                  type="search"
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  placeholder="Search title, author, or ISBN..."
                  className="w-full h-12 rounded-lg border border-[#D4DDD6] bg-white pl-10 pr-4 text-sm text-[#1F2421] placeholder:text-[#7A857E] focus:border-[#1B4332] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="h-12 px-6 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
              >
                Explore Books
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[#555F59]">
              <button
                type="button"
                onClick={() => onNavigate('/donate')}
                className="font-medium text-[#1B4332] underline underline-offset-4 hover:text-[#143225]"
              >
                Donate your books
              </button>
              <span aria-hidden="true" className="hidden sm:inline text-[#CBD4CD]">·</span>
              <button
                type="button"
                onClick={() => onNavigate('/exchange')}
                className="hover:text-[#1B4332]"
              >
                Browse exchanges
              </button>
              <span aria-hidden="true" className="hidden sm:inline text-[#CBD4CD]">·</span>
              <button
                type="button"
                onClick={() => onNavigate('/register/student')}
                className="hover:text-[#1B4332]"
              >
                Join as student
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[280px] lg:min-h-[420px] overflow-hidden rounded-2xl bg-[#E7F0EA]">
              <img
                src={HERO_IMAGE}
                alt="Sunlit public library reading room with oak bookshelves and green lamps"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-width slim KPI strip */}
        <div className="mt-10 pt-8 border-t border-[#E2E7E2] grid grid-cols-2 md:grid-cols-4 gap-6">
          <div>
            <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{summary.totalBooks}</p>
            <p className="mt-1 text-sm text-[#555F59]">Catalogued volumes</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{summary.availableBooks}</p>
            <p className="mt-1 text-sm text-[#555F59]">Ready to borrow</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{summary.totalDonated}</p>
            <p className="mt-1 text-sm text-[#555F59]">Approved donations</p>
          </div>
          <div>
            <p className="font-mono text-2xl font-medium tabular-nums text-[#1B4332]">{summary.exchangeListings}</p>
            <p className="mt-1 text-sm text-[#555F59]">Open for exchange</p>
          </div>
        </div>
      </section>

      {/* Book Categories */}
      <section className="mx-auto max-w-[1200px] px-6 py-14 border-t border-[#E2E7E2]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
              Browse by subject
            </h2>
            <p className="mt-2 text-sm text-[#555F59]">
              Explore textbooks, field guides, humanities, and literature contributed by readers.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/books')}
            className="text-sm font-medium text-[#1B4332] hover:underline underline-offset-4 self-start sm:self-auto"
          >
            View full catalog
          </button>
        </div>

        <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
          {BOOK_CATEGORIES.map((category) => {
            const count = books.filter((b) => b.category === category).length;
            return (
              <button
                key={category}
                type="button"
                onClick={() => onSearchCatalog('', category)}
                className="group text-left rounded-xl bg-white border border-[#E2E7E2] p-5 hover:border-[#1B4332]/50 hover:bg-[#F1F6F2] transition-colors"
              >
                <p className="font-medium text-sm text-[#1F2421] group-hover:text-[#1B4332]">
                  {category}
                </p>
                <p className="mt-2 text-xs font-mono tabular-nums text-[#555F59]">
                  {count} {count === 1 ? 'book' : 'books'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Popular Books */}
      <section className="mx-auto max-w-[1200px] px-6 py-14 border-t border-[#E2E7E2]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
              Popular books
            </h2>
            <p className="mt-2 text-sm text-[#555F59]">
              Frequently requested titles available across campus study groups.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/books')}
            className="text-sm font-medium text-[#1B4332] hover:underline underline-offset-4 self-start sm:self-auto"
          >
            See all available
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {(popularBooks.length > 0 ? popularBooks : books.slice(0, 4)).map((book) => (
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
                <h3 className="mt-1.5 font-display text-base font-semibold leading-snug text-[#1F2421] group-hover:text-[#1B4332] line-clamp-2">
                  {book.title}
                </h3>
                <p className="mt-1 text-sm text-[#555F59] truncate">{book.author}</p>
                <div className="mt-auto pt-3 flex items-center justify-between text-xs border-t border-[#F1F6F2]">
                  <span className={book.availabilityStatus === 'AVAILABLE' ? 'font-medium text-[#1B4332]' : 'text-[#B45309] font-medium'}>
                    {book.availabilityStatus === 'AVAILABLE' ? 'Available' : 'Borrowed'}
                  </span>
                  {book.avgRating ? (
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#555F59]">
                      <Star className="h-3.5 w-3.5 fill-[#1B4332] text-[#1B4332]" aria-hidden="true" />
                      {book.avgRating}
                    </span>
                  ) : (
                    <span className="text-[#7A857E]">No reviews</span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recently Donated Books */}
      <section className="bg-[#F1F6F2] border-y border-[#E2E7E2]">
        <div className="mx-auto max-w-[1200px] px-6 py-14">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
                Recently donated
              </h2>
              <p className="mt-2 text-sm text-[#555F59]">
                Fresh additions reviewed by teachers and placed into circulation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/donate')}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-[#1B4332]/25 text-[#1B4332] hover:bg-white transition-colors self-start sm:self-auto"
            >
              Contribute a book
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            {recentBooks.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => onNavigate(`/books/${book.id}`)}
                className="group text-left flex gap-5 rounded-xl bg-white border border-[#E2E7E2] p-4 hover:border-[#1B4332]/40 transition-colors"
              >
                <div className="w-24 shrink-0">
                  <BookCover book={book} />
                </div>
                <div className="flex flex-col min-w-0">
                  <p className="text-xs text-[#555F59]">
                    {book.category}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Donated by {book.ownerName}
                  </p>
                  <h3 className="mt-1 font-display text-lg font-semibold text-[#1F2421] group-hover:text-[#1B4332] truncate">
                    {book.title}
                  </h3>
                  <p className="text-sm text-[#555F59]">{book.author}</p>
                  <p className="mt-2 text-sm text-[#555F59] line-clamp-2 leading-relaxed">
                    {book.description}
                  </p>
                  <p className="mt-auto pt-2 text-xs font-medium text-[#1B4332]">
                    {book.availableForExchange ? 'Available to borrow or exchange' : 'Available to borrow'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="mx-auto max-w-[1200px] px-6 py-16">
        <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
          How it works
        </h2>
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {[
            {
              num: '01.',
              title: 'Create a verified account',
              text: 'Students register with their USN and college email for immediate access. Teachers request accounts that are activated after admin review.',
            },
            {
              num: '02.',
              title: 'Browse and request',
              text: 'Search the catalog by title, author, category, or ISBN. Submit a borrowing request for any available copy with instant duplicate protection.',
            },
            {
              num: '03.',
              title: 'Staff approval & due dates',
              text: 'Teachers review donations and borrowing requests. Approved loans reserve the copy atomically and assign a 14-day return date.',
            },
            {
              num: '04.',
              title: 'Return or exchange',
              text: 'Submit return requests when finished so staff can confirm physical handoff, or propose book-for-book exchanges with peers.',
            },
          ].map((step) => (
            <div key={step.num} className="pt-5 border-t border-[#CBD4CD]">
              <p className="font-mono text-sm font-medium text-[#1B4332]">{step.num}</p>
              <h3 className="mt-2 font-display text-lg font-semibold text-[#1F2421]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#555F59]">{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Donate & Exchange Feature Split */}
      <section className="mx-auto max-w-[1200px] px-6 pb-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch rounded-2xl bg-[#1B4332] text-[#F5F7F2] overflow-hidden">
          <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-center">
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white">
              Donate your books. Keep them in circulation.
            </h2>
            <p className="mt-4 text-sm lg:text-base leading-relaxed text-[#D8E5DD]">
              Pass along finished textbooks, reference manuals, or favorite novels. Every submitted donation is reviewed by a library manager before joining the public catalog so condition details and availability stay trustworthy.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/donate')}
                className="px-5 py-2.5 rounded-lg bg-white text-[#1B4332] text-sm font-medium hover:bg-[#E7F0EA] transition-colors"
              >
                Donate a Book
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/exchange')}
                className="px-5 py-2.5 rounded-lg border border-white/30 text-white text-sm font-medium hover:bg-white/10 transition-colors"
              >
                Explore Exchanges
              </button>
            </div>
          </div>
          <div className="lg:col-span-6 min-h-[260px]">
            <img
              src={EXCHANGE_IMAGE}
              alt="Students exchanging hardcover books across a wooden library table"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* About Us & Contact Us */}
      <section id="about" className="border-t border-[#E2E7E2] bg-white">
        <div className="mx-auto max-w-[1200px] px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5">
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#1F2421]">
              About Library Management
            </h2>
            <p className="mt-4 text-sm lg:text-base leading-relaxed text-[#555F59]">
              Built for academic and neighborhood communities, Library Management connects readers directly with teachers and administrators who steward the shared collection.
            </p>
            <p className="mt-4 text-sm lg:text-base leading-relaxed text-[#555F59]">
              Every role—Student, Teacher / Library Manager, and Administrator—operates under strict server-enforced permissions so borrowing histories remain private, concurrent loans never collide, and every catalog decision leaves an auditable record.
            </p>
            <div className="mt-8 pt-6 border-t border-[#E2E7E2] text-sm text-[#555F59] space-y-1.5">
              <p className="font-semibold text-[#1F2421]">Library Coordinator Desk</p>
              <p>Main Reading Hall, North Quadrangle</p>
              <p>Monday – Saturday · 09:00 – 18:00</p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <h3 className="font-display text-2xl font-semibold text-[#1F2421]">Contact us</h3>
            <p className="mt-2 text-sm text-[#555F59]">
              Questions about donations, damaged copies, or faculty verification? Send a message below.
            </p>
            {contactSent ? (
              <div className="mt-6 rounded-xl bg-[#F1F6F2] border border-[#CBD4CD] p-6 text-sm text-[#1B4332]">
                <p className="font-semibold">Message received</p>
                <p className="mt-1 text-[#555F59]">
                  Thank you for writing in. Our administrators can review your note in the dashboard inbox.
                </p>
                <button
                  type="button"
                  onClick={() => setContactSent(false)}
                  className="mt-4 text-sm font-medium text-[#1B4332] underline underline-offset-4"
                >
                  Send another message
                </button>
              </div>
            ) : (
              <form onSubmit={handleContactSubmit} className="mt-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-name" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                      Full name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={contact.name}
                      onChange={(e) => setContact({ ...contact, name: e.target.value })}
                      className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                      Email address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={contact.email}
                      onChange={(e) => setContact({ ...contact, email: e.target.value })}
                      className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="contact-subject" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                    Subject
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    value={contact.subject}
                    onChange={(e) => setContact({ ...contact, subject: e.target.value })}
                    placeholder="Donation inquiry, faculty access, or book feedback"
                    className="w-full h-11 rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="contact-message" className="block text-sm font-medium text-[#1F2421] mb-1.5">
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    minLength={10}
                    rows={4}
                    value={contact.message}
                    onChange={(e) => setContact({ ...contact, message: e.target.value })}
                    className="w-full rounded-lg border border-[#D4DDD6] bg-[#F9FAF6] p-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  className="px-6 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-medium hover:bg-[#143225] disabled:opacity-60 transition-colors"
                >
                  {sending ? 'Sending...' : 'Send Message'}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
