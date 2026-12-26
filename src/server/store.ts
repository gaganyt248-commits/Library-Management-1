import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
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
import { isBorrowOverdue } from '../shared/libraryRules.ts';
import { hashPassword } from './security.ts';

export interface StoredUser extends UserRecord {
  passwordHash: string;
}

export interface ContactMessageRecord {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface LibraryDatabase {
  users: StoredUser[];
  books: BookRecord[];
  donations: DonationRecord[];
  borrowRequests: BorrowRequestRecord[];
  returns: ReturnRecord[];
  exchanges: ExchangeRecord[];
  notifications: NotificationRecord[];
  activityLogs: ActivityLogRecord[];
  reviews: BookReviewRecord[];
  contactMessages: ContactMessageRecord[];
  adminClaimed: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'library-db.json');

function seedInitialDatabase(): LibraryDatabase {
  const now = new Date('2026-12-01T09:00:00.000Z').toISOString();
  const daysAgo = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString();
  };

  // Demo non-privileged contributors (no hardcoded login passwords)
  const demoUsers: StoredUser[] = [
    {
      id: 'demo-donor-elena',
      fullName: 'Elena Vance',
      email: 'elena.vance@library.demo',
      studentId: 'DEMO-ST-101',
      accountRole: 'STUDENT',
      accountStatus: 'ACTIVE',
      isDemoContributor: true,
      passwordHash: '',
      createdAt: daysAgo(45),
    },
    {
      id: 'demo-donor-marcus',
      fullName: 'Marcus Chen',
      email: 'marcus.chen@library.demo',
      studentId: 'DEMO-ST-102',
      accountRole: 'STUDENT',
      accountStatus: 'ACTIVE',
      isDemoContributor: true,
      passwordHash: '',
      createdAt: daysAgo(38),
    },
    {
      id: 'demo-donor-priya',
      fullName: 'Priya Menon',
      email: 'priya.menon@library.demo',
      studentId: 'DEMO-ST-103',
      accountRole: 'STUDENT',
      accountStatus: 'ACTIVE',
      isDemoContributor: true,
      passwordHash: '',
      createdAt: daysAgo(30),
    },
  ];

  const books: BookRecord[] = [
    {
      id: 'book-botany-canopy',
      title: 'Flora of the Temperate Canopy',
      author: 'Dr. Clara Henderson',
      isbn: '978-0-14-312774-1',
      category: 'Natural Sciences',
      description:
        'An illustrated field compendium documenting deciduous and evergreen woodland ecosystems, seasonal foliage shifts, and native understory plants for ecology students.',
      coverImageUrl: '/src/assets/images/cover_botany_field_guide_1798298756110.jpg',
      coverTone: 'sage',
      condition: 'Like New',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-elena',
      ownerName: 'Elena Vance',
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(24),
    },
    {
      id: 'book-architecture-light',
      title: 'Quiet Arches: Daylight in Civic Spaces',
      author: 'Henrik Solberg',
      isbn: '978-0-262-04512-4',
      category: 'Architecture & Design',
      description:
        'A visual study of natural daylighting in public libraries, cloisters, and reading halls across Northern Europe and Japan, with measured floor plans and section drawings.',
      coverImageUrl: '/src/assets/images/cover_architecture_light_1798298757445.jpg',
      coverTone: 'sand',
      condition: 'New',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-marcus',
      ownerName: 'Marcus Chen',
      availableForExchange: false,
      popular: true,
      createdAt: daysAgo(19),
    },
    {
      id: 'book-algorithms-modern',
      title: 'Algorithmic Foundations for Systems',
      author: 'Sanjay Kulkarni & M. Sato',
      isbn: '978-0-262-04630-5',
      category: 'Computer Science',
      description:
        'Comprehensive undergraduate text covering graph optimization, amortized analysis, randomized data structures, and practical memory-aware implementation notes.',
      coverImageUrl: '/src/assets/images/cover_algorithms_modern_1798298757323.jpg',
      coverTone: 'forest',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-priya',
      ownerName: 'Priya Menon',
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(15),
    },
    {
      id: 'book-world-history',
      title: 'A History Anthology: Routes & Commons',
      author: 'Miriam Al-Mansoor',
      isbn: '978-0-19-872341-0',
      category: 'History & Humanities',
      description:
        'Primary-source readings tracing maritime trade networks, public archives, civic guilds, and shared knowledge centers from antiquity through the early modern era.',
      coverImageUrl: '/src/assets/images/cover_world_history_1798298756564.jpg',
      coverTone: 'slate',
      condition: 'Like New',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-elena',
      ownerName: 'Elena Vance',
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(12),
    },
    {
      id: 'book-linear-algebra',
      title: 'Geometry of Linear Transformations',
      author: 'Thomas Lindholm',
      isbn: '978-0-691-17823-3',
      category: 'Mathematics',
      description:
        'Builds intuition around vector spaces, eigenvalues, orthogonal projections, and singular value decomposition with worked engineering exercises.',
      coverImageUrl: '',
      coverTone: 'forest',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-marcus',
      ownerName: 'Marcus Chen',
      availableForExchange: true,
      popular: false,
      createdAt: daysAgo(9),
    },
    {
      id: 'book-public-economics',
      title: 'Commons, Policy, and Shared Cities',
      author: 'Nadia Okafor',
      isbn: '978-0-674-97562-1',
      category: 'Economics & Policy',
      description:
        'Examines how municipalities sustain libraries, transit, parks, and open educational resources through participatory budgeting and community governance.',
      coverImageUrl: '',
      coverTone: 'sage',
      condition: 'Like New',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-priya',
      ownerName: 'Priya Menon',
      availableForExchange: false,
      popular: false,
      createdAt: daysAgo(7),
    },
    {
      id: 'book-letters-meadow',
      title: 'The Cedar House Notebooks',
      author: 'Hannah Gallagher',
      isbn: '978-1-594-20512-2',
      category: 'Literature & Fiction',
      description:
        'A quiet literary novel spanning three generations of bookbinders restoring a coastal town lending library after a winter storm.',
      coverImageUrl: '',
      coverTone: 'sand',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-elena',
      ownerName: 'Elena Vance',
      availableForExchange: true,
      popular: true,
      createdAt: daysAgo(5),
    },
    {
      id: 'book-ethics-reading',
      title: 'Moral Reasoning in Digital Society',
      author: 'Prof. David Alvarez',
      isbn: '978-0-300-22148-0',
      category: 'Philosophy',
      description:
        'Introduces classical and contemporary ethical frameworks applied to privacy, shared information, academic integrity, and civic responsibility.',
      coverImageUrl: '',
      coverTone: 'slate',
      condition: 'New',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'demo-donor-marcus',
      ownerName: 'Marcus Chen',
      availableForExchange: false,
      popular: false,
      createdAt: daysAgo(3),
    },
  ];

  const donations: DonationRecord[] = books.slice(0, 6).map((book, idx) => ({
    id: `donation-seed-${idx + 1}`,
    bookId: book.id,
    bookTitle: book.title,
    donorId: book.ownerId,
    donorName: book.ownerName,
    approvalStatus: 'APPROVED',
    reviewedByName: 'Library Archive (Seed)',
    reviewedAt: daysAgo(20 - idx * 2),
    reviewNote: 'Catalogued as initial community demo collection.',
    createdAt: book.createdAt,
  }));

  const reviews: BookReviewRecord[] = [
    {
      id: 'rev-1',
      bookId: 'book-botany-canopy',
      userId: 'demo-donor-marcus',
      userName: 'Marcus Chen',
      rating: 5,
      comment: 'Remarkably clear leaf taxonomy plates. Essential companion for field lab weekends.',
      createdAt: daysAgo(10),
    },
    {
      id: 'rev-2',
      bookId: 'book-algorithms-modern',
      userId: 'demo-donor-elena',
      userName: 'Elena Vance',
      rating: 5,
      comment: 'The graph chapter and worked proofs helped our study group prepare for finals.',
      createdAt: daysAgo(6),
    },
    {
      id: 'rev-3',
      bookId: 'book-architecture-light',
      userId: 'demo-donor-priya',
      userName: 'Priya Menon',
      rating: 4,
      comment: 'Beautiful section drawings showing how zenithal light transforms reading desks.',
      createdAt: daysAgo(4),
    },
  ];

  return {
    users: demoUsers,
    books,
    donations,
    borrowRequests: [],
    returns: [],
    exchanges: [],
    notifications: [],
    activityLogs: [
      {
        id: 'log-seed-init',
        userId: 'SYSTEM',
        userName: 'System',
        userRole: 'SYSTEM',
        action: 'CATALOG_INITIALIZED',
        description: 'Initialized demo catalog with 8 community books and 3 sample donor profiles.',
        timestamp: now,
      },
    ],
    reviews,
    contactMessages: [],
    adminClaimed: false,
  };
}

let cachedDb: LibraryDatabase | null = null;

export function getDb(): LibraryDatabase {
  if (cachedDb) return cachedDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      cachedDb = JSON.parse(raw) as LibraryDatabase;
    } catch {
      cachedDb = seedInitialDatabase();
      saveDb(cachedDb);
    }
  } else {
    cachedDb = seedInitialDatabase();
    saveDb(cachedDb);
  }

  // If ADMIN_INITIAL_PASSWORD is provided via server env, ensure that env-configured admin exists
  const envAdminPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  if (envAdminPassword) {
    const envAdminEmail = (process.env.ADMIN_INITIAL_EMAIL?.trim() || 'admin@librarymanagement.local').toLowerCase();
    const existing = cachedDb.users.find((u) => u.email.toLowerCase() === envAdminEmail);
    const passwordHash = hashPassword(envAdminPassword);
    if (!existing) {
      cachedDb.users.push({
        id: `admin-${crypto.randomUUID().slice(0, 8)}`,
        fullName: 'Library Administrator',
        email: envAdminEmail,
        employeeId: 'ADM-001',
        accountRole: 'ADMIN',
        accountStatus: 'ACTIVE',
        passwordHash,
        createdAt: new Date().toISOString(),
      });
    } else {
      existing.accountRole = 'ADMIN';
      existing.accountStatus = 'ACTIVE';
      existing.passwordHash = passwordHash;
    }
    cachedDb.adminClaimed = true;
    saveDb(cachedDb);
  }

  return cachedDb;
}

export function saveDb(db: LibraryDatabase): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_PATH);
  cachedDb = db;
}

export function toPublicUser(user: StoredUser): UserRecord {
  const { passwordHash: _ignored, ...safe } = user;
  return safe;
}

export function hasAdminAccount(db: LibraryDatabase): boolean {
  return db.users.some((u) => u.accountRole === 'ADMIN');
}

export function addActivityLog(
  db: LibraryDatabase,
  actor: { id: string; fullName: string; accountRole: UserRecord['accountRole'] | 'SYSTEM' },
  action: string,
  description: string
): void {
  db.activityLogs.unshift({
    id: `log-${crypto.randomUUID().slice(0, 10)}`,
    userId: actor.id,
    userName: actor.fullName,
    userRole: actor.accountRole,
    action,
    description,
    timestamp: new Date().toISOString(),
  });
  if (db.activityLogs.length > 500) {
    db.activityLogs = db.activityLogs.slice(0, 500);
  }
}

export function addNotification(
  db: LibraryDatabase,
  userId: string,
  title: string,
  message: string
): void {
  if (!userId || userId.startsWith('demo-donor-')) return;
  db.notifications.unshift({
    id: `notif-${crypto.randomUUID().slice(0, 10)}`,
    userId,
    title,
    message,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
}

export function notifyRole(
  db: LibraryDatabase,
  roles: Array<UserRecord['accountRole']>,
  title: string,
  message: string
): void {
  for (const user of db.users) {
    if (roles.includes(user.accountRole) && user.accountStatus === 'ACTIVE' && !user.isDemoContributor) {
      addNotification(db, user.id, title, message);
    }
  }
}

export function computeDashboardSummary(db: LibraryDatabase): DashboardSummary {
  const nowIso = new Date().toISOString();
  const realUsers = db.users.filter((u) => !u.isDemoContributor);
  return {
    totalUsers: realUsers.length,
    totalStudents: realUsers.filter((u) => u.accountRole === 'STUDENT').length,
    totalTeachers: realUsers.filter((u) => u.accountRole === 'TEACHER' && u.accountStatus === 'ACTIVE').length,
    pendingTeachers: realUsers.filter((u) => u.accountRole === 'TEACHER' && u.accountStatus === 'PENDING').length,
    totalBooks: db.books.filter((b) => b.availabilityStatus !== 'REJECTED').length,
    availableBooks: db.books.filter((b) => b.availabilityStatus === 'AVAILABLE').length,
    borrowedBooks: db.books.filter((b) => b.availabilityStatus === 'BORROWED').length,
    pendingDonations: db.donations.filter((d) => d.approvalStatus === 'PENDING').length,
    totalDonations: db.donations.length,
    pendingBorrowRequests: db.borrowRequests.filter((b) => b.status === 'PENDING').length,
    totalBorrowedRecords: db.borrowRequests.filter(
      (b) => b.status === 'APPROVED' || b.status === 'RETURN_REQUESTED' || b.status === 'RETURNED'
    ).length,
    pendingReturns: db.returns.filter((r) => r.returnStatus === 'PENDING').length,
    overdueBooks: db.borrowRequests.filter((b) => isBorrowOverdue(b, nowIso)).length,
    totalExchanges: db.exchanges.length,
    pendingExchanges: db.exchanges.filter((e) => e.status === 'PENDING').length,
  };
}
