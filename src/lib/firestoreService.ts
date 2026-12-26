import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase.ts';
import type {
  AccountRole,
  AccountStatus,
  ActivityLogRecord,
  BookRecord,
  BookReviewRecord,
  BorrowRequestRecord,
  DashboardSummary,
  DonationRecord,
  ExchangeRecord,
  NotificationRecord,
  ReturnRecord,
  UserRecord,
} from '../shared/types.ts';
import { computeDueDate, isBorrowOverdue } from '../shared/libraryRules.ts';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

async function writeActivityLog(
  actor: Pick<UserRecord, 'id' | 'fullName' | 'accountRole'>,
  action: string,
  description: string
) {
  if (!auth.currentUser) return;
  const logId = makeId('log');
  try {
    await setDoc(doc(db, 'activityLogs', logId), {
      userId: auth.currentUser.uid,
      userName: actor.fullName.slice(0, 120),
      userRole: actor.accountRole,
      action: action.slice(0, 80),
      description: description.slice(0, 400),
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit log write
  }
}

async function createNotification(userId: string, title: string, message: string) {
  if (!auth.currentUser || !userId || userId.startsWith('demo-donor-')) return;
  const notifId = makeId('notif');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      userId,
      title: title.slice(0, 120),
      message: message.slice(0, 400),
      isRead: false,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking notification write
  }
}

// --- User Profile & Auth Onboarding ---
export async function fetchUserProfile(uid: string): Promise<UserRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<UserRecord, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
}

export async function ensureAdminOrGetProfile(firebaseUser: User): Promise<UserRecord | null> {
  const existing = await fetchUserProfile(firebaseUser.uid);
  if (existing) return existing;

  // Auto-provision bootstrap admin profile on first verified sign-in
  if (
    firebaseUser.emailVerified &&
    firebaseUser.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL
  ) {
    const now = new Date().toISOString();
    const adminData = {
      fullName: (firebaseUser.displayName || 'Library Administrator').slice(0, 120),
      email: firebaseUser.email.toLowerCase(),
      employeeId: 'ADM-001',
      accountRole: 'ADMIN' as AccountRole,
      accountStatus: 'ACTIVE' as AccountStatus,
      createdAt: now,
    };
    try {
      await setDoc(doc(db, 'users', firebaseUser.uid), adminData);
      const profile: UserRecord = { id: firebaseUser.uid, ...adminData };
      await writeActivityLog(profile, 'ADMIN_INITIALIZED', `Admin profile initialized for ${adminData.email}.`);
      return profile;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
    }
  }
  return null;
}

export async function createOnboardingProfile(
  firebaseUser: User,
  input: {
    roleType: 'STUDENT' | 'TEACHER';
    fullName: string;
    studentId?: string;
    employeeId?: string;
  }
): Promise<UserRecord> {
  const now = new Date().toISOString();
  const email = (firebaseUser.email || '').toLowerCase();
  const payload =
    input.roleType === 'STUDENT'
      ? {
          fullName: input.fullName.trim().slice(0, 120),
          email,
          studentId: (input.studentId || '').trim().toUpperCase().slice(0, 40),
          accountRole: 'STUDENT' as AccountRole,
          accountStatus: 'ACTIVE' as AccountStatus,
          createdAt: now,
        }
      : {
          fullName: input.fullName.trim().slice(0, 120),
          email,
          employeeId: (input.employeeId || '').trim().toUpperCase().slice(0, 40),
          accountRole: 'TEACHER' as AccountRole,
          accountStatus: 'PENDING' as AccountStatus,
          createdAt: now,
        };

  try {
    await setDoc(doc(db, 'users', firebaseUser.uid), payload);
    const created: UserRecord = { id: firebaseUser.uid, ...payload };
    await writeActivityLog(
      created,
      input.roleType === 'STUDENT' ? 'STUDENT_REGISTERED' : 'TEACHER_REQUESTED',
      input.roleType === 'STUDENT'
        ? `Student registered (${payload.studentId}).`
        : `Teacher account request submitted (${payload.employeeId}).`
    );
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
  }
}

export async function updateOwnProfileName(user: UserRecord, fullName: string): Promise<UserRecord> {
  const cleanName = fullName.trim().slice(0, 120);
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', user.id), { fullName: cleanName, updatedAt: now });
    return { ...user, fullName: cleanName };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${user.id}`);
  }
}

// --- Public Books & Reviews ---
export async function fetchPublicBooks(): Promise<Array<BookRecord & { avgRating?: number; reviewCount?: number }>> {
  try {
    const [booksSnap, reviewsSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'books'),
          where('availabilityStatus', 'in', ['AVAILABLE', 'BORROWED', 'EXCHANGED']),
          limit(100)
        )
      ),
      getDocs(query(collection(db, 'reviews'), limit(200))),
    ]);

    const reviewsByBook = new Map<string, number[]>();
    reviewsSnap.forEach((docSnap) => {
      const r = docSnap.data() as BookReviewRecord;
      const list = reviewsByBook.get(r.bookId) || [];
      list.push(r.rating);
      reviewsByBook.set(r.bookId, list);
    });

    return booksSnap.docs
      .map((d) => {
        const data = d.data() as Omit<BookRecord, 'id'>;
        const ratings = reviewsByBook.get(d.id) || [];
        const avgRating =
          ratings.length > 0
            ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
            : 0;
        return { id: d.id, ...data, avgRating, reviewCount: ratings.length };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'books');
  }
}

export async function fetchBookDetail(bookId: string): Promise<{
  book: BookRecord & { avgRating?: number; reviewCount?: number };
  reviews: BookReviewRecord[];
}> {
  try {
    const [bookSnap, reviewsSnap] = await Promise.all([
      getDoc(doc(db, 'books', bookId)),
      getDocs(query(collection(db, 'reviews'), where('bookId', '==', bookId), limit(50))),
    ]);
    if (!bookSnap.exists()) {
      throw new Error('Book not found.');
    }
    const reviews = reviewsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BookReviewRecord, 'id'>) }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1))
        : 0;
    return {
      book: { id: bookSnap.id, ...(bookSnap.data() as Omit<BookRecord, 'id'>), avgRating, reviewCount: reviews.length },
      reviews,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `books/${bookId}`);
  }
}

export async function addBookReview(user: UserRecord, bookId: string, rating: number, comment: string): Promise<void> {
  const reviewId = makeId('rev');
  try {
    await setDoc(doc(db, 'reviews', reviewId), {
      bookId,
      userId: user.id,
      userName: user.fullName.slice(0, 120),
      rating: Math.round(rating),
      comment: comment.trim().slice(0, 400),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reviews/${reviewId}`);
  }
}

export async function submitContactMessage(input: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<void> {
  const msgId = makeId('msg');
  try {
    await setDoc(doc(db, 'contactMessages', msgId), {
      name: input.name.trim().slice(0, 100),
      email: input.email.trim().slice(0, 160),
      subject: (input.subject.trim() || 'Library Inquiry').slice(0, 120),
      message: input.message.trim().slice(0, 1000),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `contactMessages/${msgId}`);
  }
}

// --- One-time Admin Catalog Seeding (<= 8 books) ---
export async function seedSampleCatalogInFirestore(adminUser: UserRecord): Promise<number> {
  const daysAgo = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString();
  };

  const samples: Array<Omit<BookRecord, 'id'>> = [
    {
      title: 'Flora of the Temperate Canopy',
      author: 'Dr. Clara Henderson',
      isbn: '978-0-14-312774-1',
      category: 'Natural Sciences',
      description: 'An illustrated field compendium documenting woodland ecosystems, seasonal foliage shifts, and native understory plants.',
      coverImageUrl: '/src/assets/images/cover_botany_field_guide_1798298756110.jpg',
      coverTone: 'sage',
      condition: 'Like New',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(20),
    },
    {
      title: 'Quiet Arches: Daylight in Civic Spaces',
      author: 'Henrik Solberg',
      isbn: '978-0-262-04512-4',
      category: 'Architecture & Design',
      description: 'A visual study of natural daylighting in public libraries, cloisters, and reading halls across Northern Europe and Japan.',
      coverImageUrl: '/src/assets/images/cover_architecture_light_1798298757445.jpg',
      coverTone: 'sand',
      condition: 'New',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: false,
      popular: true,
      createdAt: daysAgo(16),
    },
    {
      title: 'Algorithmic Foundations for Systems',
      author: 'Sanjay Kulkarni & M. Sato',
      isbn: '978-0-262-04630-5',
      category: 'Computer Science',
      description: 'Undergraduate text covering graph optimization, amortized analysis, randomized data structures, and memory-aware implementation.',
      coverImageUrl: '/src/assets/images/cover_algorithms_modern_1798298757323.jpg',
      coverTone: 'forest',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(12),
    },
    {
      title: 'A History Anthology: Routes & Commons',
      author: 'Miriam Al-Mansoor',
      isbn: '978-0-19-872341-0',
      category: 'History & Humanities',
      description: 'Primary-source readings tracing maritime trade networks, public archives, civic guilds, and shared knowledge centers.',
      coverImageUrl: '/src/assets/images/cover_world_history_1798298756564.jpg',
      coverTone: 'slate',
      condition: 'Like New',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(10),
    },
    {
      title: 'Geometry of Linear Transformations',
      author: 'Thomas Lindholm',
      isbn: '978-0-691-17823-3',
      category: 'Mathematics',
      description: 'Builds intuition around vector spaces, eigenvalues, orthogonal projections, and singular value decomposition.',
      coverImageUrl: '',
      coverTone: 'forest',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: true,
      popular: false,
      createdAt: daysAgo(7),
    },
    {
      title: 'The Cedar House Notebooks',
      author: 'Hannah Gallagher',
      isbn: '978-1-594-20512-2',
      category: 'Literature & Fiction',
      description: 'A quiet literary novel spanning three generations of bookbinders restoring a coastal town lending library.',
      coverImageUrl: '',
      coverTone: 'sand',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: adminUser.id,
      ownerName: adminUser.fullName,
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(4),
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const [idx, book] of samples.entries()) {
      const id = `seed-book-${idx + 1}`;
      batch.set(doc(db, 'books', id), book);
      batch.set(doc(db, 'donations', `seed-don-${idx + 1}`), {
        bookId: id,
        bookTitle: book.title,
        donorId: adminUser.id,
        donorName: adminUser.fullName,
        approvalStatus: 'APPROVED',
        reviewedBy: adminUser.id,
        reviewedByName: adminUser.fullName,
        reviewedAt: daysAgo(2),
        createdAt: book.createdAt,
      });
    }
    await batch.commit();
    await writeActivityLog(adminUser, 'CATALOG_SEEDED', `Seeded ${samples.length} sample books into Firestore.`);
    return samples.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'books');
  }
}

// --- Donations ---
export async function submitDonation(
  user: UserRecord,
  input: {
    title: string;
    author: string;
    isbn: string;
    category: string;
    description: string;
    condition: BookRecord['condition'];
    coverImageUrl: string;
    availableForExchange: boolean;
  }
): Promise<void> {
  const bookId = makeId('book');
  const donationId = makeId('don');
  const now = new Date().toISOString();
  const tones: Array<'forest' | 'sage' | 'slate' | 'sand'> = ['forest', 'sage', 'slate', 'sand'];
  const coverTone = tones[Math.floor(Math.random() * tones.length)];

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'books', bookId), {
      title: input.title.trim().slice(0, 160),
      author: input.author.trim().slice(0, 120),
      isbn: input.isbn.trim().slice(0, 30),
      category: input.category.trim().slice(0, 80),
      description: input.description.trim().slice(0, 500),
      coverImageUrl: input.coverImageUrl.trim().slice(0, 400),
      coverTone,
      condition: input.condition,
      availabilityStatus: 'PENDING_APPROVAL',
      ownerId: user.id,
      ownerName: user.fullName.slice(0, 120),
      availableForExchange: Boolean(input.availableForExchange),
      createdAt: now,
    });
    batch.set(doc(db, 'donations', donationId), {
      bookId,
      bookTitle: input.title.trim().slice(0, 160),
      donorId: user.id,
      donorName: user.fullName.slice(0, 120),
      approvalStatus: 'PENDING',
      createdAt: now,
    });
    await batch.commit();
    await createNotification(user.id, 'Donation Submitted', `"${input.title}" is awaiting teacher review.`);
    await writeActivityLog(user, 'DONATION_SUBMITTED', `Submitted donation "${input.title}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'donations');
  }
}

export async function reviewDonationInFirestore(
  actor: UserRecord,
  donation: DonationRecord,
  decision: 'APPROVED' | 'REJECTED'
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const donRef = doc(db, 'donations', donation.id);
      const bookRef = doc(db, 'books', donation.bookId);
      const donSnap = await tx.get(donRef);
      if (!donSnap.exists() || donSnap.data().approvalStatus !== 'PENDING') {
        throw new Error('This donation has already been reviewed.');
      }
      tx.update(donRef, {
        approvalStatus: decision,
        reviewedBy: actor.id,
        reviewedByName: actor.fullName,
        reviewedAt: now,
      });
      tx.update(bookRef, {
        availabilityStatus: decision === 'APPROVED' ? 'AVAILABLE' : 'REJECTED',
        updatedAt: now,
      });
    });
    await createNotification(
      donation.donorId,
      decision === 'APPROVED' ? 'Donation Approved' : 'Donation Not Approved',
      decision === 'APPROVED'
        ? `"${donation.bookTitle}" is now live in the library catalog.`
        : `"${donation.bookTitle}" was not approved.`
    );
    await writeActivityLog(actor, `DONATION_${decision}`, `${decision} donation "${donation.bookTitle}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `donations/${donation.id}`);
  }
}

// --- Atomic Borrowing & Returns ---
export async function requestBorrowInFirestore(user: UserRecord, book: BookRecord): Promise<void> {
  const reqId = makeId('brw');
  try {
    // Check duplicate active request first
    const existing = await getDocs(
      query(
        collection(db, 'borrowRequests'),
        where('studentId', '==', user.id),
        where('bookId', '==', book.id),
        limit(5)
      )
    );
    const hasActive = existing.docs.some((d) =>
      ['PENDING', 'APPROVED', 'RETURN_REQUESTED'].includes(d.data().status)
    );
    if (hasActive) {
      throw new Error('You already have an active borrowing request for this book.');
    }
    await setDoc(doc(db, 'borrowRequests', reqId), {
      bookId: book.id,
      bookTitle: book.title.slice(0, 160),
      bookAuthor: book.author.slice(0, 120),
      studentId: user.id,
      studentName: user.fullName.slice(0, 120),
      status: 'PENDING',
      requestedAt: new Date().toISOString(),
    });
    await createNotification(user.id, 'Borrow Request Sent', `Your request for "${book.title}" is pending staff approval.`);
    await writeActivityLog(user, 'BORROW_REQUESTED', `Requested to borrow "${book.title}".`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('already have an active')) throw error;
    handleFirestoreError(error, OperationType.CREATE, `borrowRequests/${reqId}`);
  }
}

export async function reviewBorrowInFirestore(
  actor: UserRecord,
  req: BorrowRequestRecord,
  decision: 'APPROVED' | 'REJECTED'
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const reqRef = doc(db, 'borrowRequests', req.id);
      const bookRef = doc(db, 'books', req.bookId);
      const [reqSnap, bookSnap] = await Promise.all([tx.get(reqRef), tx.get(bookRef)]);
      if (!reqSnap.exists() || reqSnap.data().status !== 'PENDING') {
        throw new Error('This borrowing request has already been processed.');
      }
      if (decision === 'APPROVED') {
        if (!bookSnap.exists() || bookSnap.data().availabilityStatus !== 'AVAILABLE') {
          throw new Error('This book was already borrowed by another student.');
        }
        tx.update(bookRef, { availabilityStatus: 'BORROWED', updatedAt: now });
        tx.update(reqRef, {
          status: 'APPROVED',
          approvedBy: actor.id,
          approvedByName: actor.fullName,
          approvedAt: now,
          dueDate: computeDueDate(now, 14),
        });
      } else {
        tx.update(reqRef, {
          status: 'REJECTED',
          approvedBy: actor.id,
          approvedByName: actor.fullName,
          approvedAt: now,
        });
      }
    });
    await createNotification(
      req.studentId,
      decision === 'APPROVED' ? 'Borrow Request Approved' : 'Borrow Request Declined',
      decision === 'APPROVED'
        ? `"${req.bookTitle}" is approved. Return due in 14 days.`
        : `Your request for "${req.bookTitle}" was declined.`
    );
    await writeActivityLog(actor, `BORROW_${decision}`, `${decision} borrow request for "${req.bookTitle}".`);
  } catch (error) {
    if (error instanceof Error && (error.message.includes('already been') || error.message.includes('already borrowed'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `borrowRequests/${req.id}`);
  }
}

export async function requestReturnInFirestore(user: UserRecord, req: BorrowRequestRecord): Promise<void> {
  const retId = makeId('ret');
  const now = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'borrowRequests', req.id), { status: 'RETURN_REQUESTED' });
    batch.set(doc(db, 'returns', retId), {
      borrowRequestId: req.id,
      bookId: req.bookId,
      bookTitle: req.bookTitle,
      studentId: user.id,
      studentName: user.fullName,
      returnStatus: 'PENDING',
      requestedAt: now,
    });
    await batch.commit();
    await writeActivityLog(user, 'RETURN_REQUESTED', `Submitted return request for "${req.bookTitle}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `returns/${retId}`);
  }
}

export async function confirmReturnInFirestore(actor: UserRecord, ret: ReturnRecord): Promise<void> {
  const now = new Date().toISOString();
  try {
    await runTransaction(db, async (tx) => {
      const retRef = doc(db, 'returns', ret.id);
      const retSnap = await tx.get(retRef);
      if (!retSnap.exists() || retSnap.data().returnStatus !== 'PENDING') {
        throw new Error('This return has already been confirmed.');
      }
      tx.update(retRef, {
        returnStatus: 'CONFIRMED',
        confirmedBy: actor.id,
        confirmedByName: actor.fullName,
        returnedAt: now,
      });
      tx.update(doc(db, 'borrowRequests', ret.borrowRequestId), {
        status: 'RETURNED',
        returnedAt: now,
      });
      tx.update(doc(db, 'books', ret.bookId), {
        availabilityStatus: 'AVAILABLE',
        updatedAt: now,
      });
    });
    await createNotification(ret.studentId, 'Return Confirmed', `Physical return of "${ret.bookTitle}" is confirmed.`);
    await writeActivityLog(actor, 'RETURN_CONFIRMED', `Confirmed return of "${ret.bookTitle}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `returns/${ret.id}`);
  }
}

// --- Exchanges ---
export async function toggleBookExchangeInFirestore(bookId: string, availableForExchange: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'books', bookId), {
      availableForExchange,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `books/${bookId}`);
  }
}

export async function createExchangeInFirestore(
  user: UserRecord,
  offered: BookRecord,
  requested: BookRecord,
  note: string
): Promise<void> {
  const id = makeId('exc');
  try {
    await setDoc(doc(db, 'exchanges', id), {
      offeredBookId: offered.id,
      offeredBookTitle: offered.title,
      requestedBookId: requested.id,
      requestedBookTitle: requested.title,
      requesterId: user.id,
      requesterName: user.fullName,
      ownerId: requested.ownerId,
      ownerName: requested.ownerName,
      note: note.trim().slice(0, 280),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    });
    await createNotification(requested.ownerId, 'New Exchange Request', `${user.fullName} offered "${offered.title}" for "${requested.title}".`);
    await writeActivityLog(user, 'EXCHANGE_REQUESTED', `Proposed swap "${offered.title}" ↔ "${requested.title}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `exchanges/${id}`);
  }
}

export async function respondExchangeInFirestore(
  actor: UserRecord,
  exc: ExchangeRecord,
  decision: 'ACCEPTED' | 'REJECTED' | 'CANCELLED'
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'exchanges', exc.id), {
      status: decision,
      reviewedBy: actor.id,
      updatedAt: now,
    });
    await createNotification(exc.requesterId, `Exchange ${decision}`, `Your exchange request for "${exc.requestedBookTitle}" was ${decision.toLowerCase()}.`);
    await writeActivityLog(actor, `EXCHANGE_${decision}`, `Exchange "${exc.offeredBookTitle}" ↔ "${exc.requestedBookTitle}" marked ${decision}.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `exchanges/${exc.id}`);
  }
}

// --- Notifications ---
export async function fetchMyNotifications(uid: string): Promise<NotificationRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'notifications'), where('userId', '==', uid), limit(50)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>) }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationReadInFirestore(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

// --- Student Scoped Fetch ---
export async function fetchStudentData(uid: string) {
  try {
    const [brwSnap, donSnap, bookSnap, excReqSnap, excOwnSnap, notifications] = await Promise.all([
      getDocs(query(collection(db, 'borrowRequests'), where('studentId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'donations'), where('donorId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'books'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'exchanges'), where('requesterId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'exchanges'), where('ownerId', '==', uid), limit(50))),
      fetchMyNotifications(uid),
    ]);

    const excMap = new Map<string, ExchangeRecord>();
    for (const d of [...excReqSnap.docs, ...excOwnSnap.docs]) {
      excMap.set(d.id, { id: d.id, ...(d.data() as Omit<ExchangeRecord, 'id'>) });
    }

    return {
      borrowRequests: brwSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<BorrowRequestRecord, 'id'>) }))
        .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()),
      donations: donSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<DonationRecord, 'id'>) }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      myBooks: bookSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookRecord, 'id'>) })),
      exchanges: [...excMap.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      notifications,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'studentData');
  }
}

// --- Staff & Admin Fetches ---
function buildSummary(
  users: UserRecord[],
  books: BookRecord[],
  donations: DonationRecord[],
  borrowRequests: BorrowRequestRecord[],
  returns: ReturnRecord[],
  exchanges: ExchangeRecord[]
): DashboardSummary {
  const nowIso = new Date().toISOString();
  return {
    totalUsers: users.length,
    totalStudents: users.filter((u) => u.accountRole === 'STUDENT').length,
    totalTeachers: users.filter((u) => u.accountRole === 'TEACHER' && u.accountStatus === 'ACTIVE').length,
    pendingTeachers: users.filter((u) => u.accountRole === 'TEACHER' && u.accountStatus === 'PENDING').length,
    totalBooks: books.filter((b) => b.availabilityStatus !== 'REJECTED').length,
    availableBooks: books.filter((b) => b.availabilityStatus === 'AVAILABLE').length,
    borrowedBooks: books.filter((b) => b.availabilityStatus === 'BORROWED').length,
    pendingDonations: donations.filter((d) => d.approvalStatus === 'PENDING').length,
    totalDonations: donations.length,
    pendingBorrowRequests: borrowRequests.filter((b) => b.status === 'PENDING').length,
    totalBorrowedRecords: borrowRequests.filter((b) => ['APPROVED', 'RETURN_REQUESTED', 'RETURNED'].includes(b.status)).length,
    pendingReturns: returns.filter((r) => r.returnStatus === 'PENDING').length,
    overdueBooks: borrowRequests.filter((b) => isBorrowOverdue(b, nowIso)).length,
    totalExchanges: exchanges.length,
    pendingExchanges: exchanges.filter((e) => e.status === 'PENDING').length,
  };
}

export async function fetchStaffOverview() {
  try {
    const [booksSnap, donSnap, brwSnap, retSnap, excSnap, stuSnap] = await Promise.all([
      getDocs(query(collection(db, 'books'), limit(100))),
      getDocs(query(collection(db, 'donations'), limit(100))),
      getDocs(query(collection(db, 'borrowRequests'), limit(100))),
      getDocs(query(collection(db, 'returns'), limit(100))),
      getDocs(query(collection(db, 'exchanges'), limit(100))),
      getDocs(query(collection(db, 'users'), where('accountRole', '==', 'STUDENT'), limit(100))),
    ]);

    const books = booksSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookRecord, 'id'>) }));
    const donations = donSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DonationRecord, 'id'>) }));
    const nowIso = new Date().toISOString();
    const borrowRequests = brwSnap.docs.map((d) => {
      const rec = { id: d.id, ...(d.data() as Omit<BorrowRequestRecord, 'id'>) };
      return { ...rec, isOverdue: isBorrowOverdue(rec, nowIso) };
    });
    const returns = retSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnRecord, 'id'>) }));
    const exchanges = excSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExchangeRecord, 'id'>) }));
    const students = stuSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserRecord, 'id'>) }));

    return {
      summary: buildSummary(students, books, donations, borrowRequests, returns, exchanges),
      books,
      donations,
      borrowRequests,
      returns,
      exchanges,
      students,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'staffOverview');
  }
}

export async function fetchAdminOverview() {
  try {
    const [usersSnap, booksSnap, donSnap, brwSnap, retSnap, excSnap, logSnap, msgSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'books'), limit(100))),
      getDocs(query(collection(db, 'donations'), limit(100))),
      getDocs(query(collection(db, 'borrowRequests'), limit(100))),
      getDocs(query(collection(db, 'returns'), limit(100))),
      getDocs(query(collection(db, 'exchanges'), limit(100))),
      getDocs(query(collection(db, 'activityLogs'), limit(100))),
      getDocs(query(collection(db, 'contactMessages'), limit(100))),
    ]);

    const users = usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserRecord, 'id'>) }));
    const books = booksSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BookRecord, 'id'>) }));
    const donations = donSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DonationRecord, 'id'>) }));
    const nowIso = new Date().toISOString();
    const borrowRequests = brwSnap.docs.map((d) => {
      const rec = { id: d.id, ...(d.data() as Omit<BorrowRequestRecord, 'id'>) };
      return { ...rec, isOverdue: isBorrowOverdue(rec, nowIso) };
    });
    const returns = retSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnRecord, 'id'>) }));
    const exchanges = excSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExchangeRecord, 'id'>) }));
    const activityLogs = logSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogRecord, 'id'>) }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const contactMessages = msgSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as { name: string; email: string; subject: string; message: string; createdAt: string }),
    }));

    const categoryCounts: Record<string, number> = {};
    for (const b of books) {
      if (b.availabilityStatus !== 'REJECTED') {
        categoryCounts[b.category] = (categoryCounts[b.category] || 0) + 1;
      }
    }

    return {
      summary: buildSummary(users, books, donations, borrowRequests, returns, exchanges),
      users,
      books,
      donations,
      borrowRequests,
      returns,
      exchanges,
      activityLogs,
      contactMessages,
      categoryCounts,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminOverview');
  }
}

export async function adminUpdateUserStatusInFirestore(
  actor: UserRecord,
  targetId: string,
  status: AccountStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetId), {
      accountStatus: status,
      updatedAt: new Date().toISOString(),
    });
    await createNotification(targetId, 'Account Status Updated', `Your account status is now ${status}.`);
    await writeActivityLog(actor, `USER_STATUS_${status}`, `Updated user ${targetId} status to ${status}.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetId}`);
  }
}

export async function adminUpdateUserRoleInFirestore(
  actor: UserRecord,
  targetId: string,
  role: 'STUDENT' | 'TEACHER'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetId), {
      accountRole: role,
      updatedAt: new Date().toISOString(),
    });
    await createNotification(targetId, 'Permissions Updated', `Your role is now ${role}.`);
    await writeActivityLog(actor, 'USER_ROLE_UPDATED', `Updated user ${targetId} role to ${role}.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetId}`);
  }
}

export async function adminDeleteBookInFirestore(actor: UserRecord, book: BookRecord): Promise<void> {
  try {
    await deleteDoc(doc(db, 'books', book.id));
    await writeActivityLog(actor, 'BOOK_REMOVED', `Removed book "${book.title}" (${book.isbn}).`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `books/${book.id}`);
  }
}
