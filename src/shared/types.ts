export type AccountRole = 'STUDENT' | 'TEACHER' | 'ADMIN';
export type AccountStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REJECTED';

export type BookCondition = 'New' | 'Like New' | 'Good' | 'Fair';
export type BookAvailabilityStatus =
  | 'PENDING_APPROVAL'
  | 'AVAILABLE'
  | 'BORROWED'
  | 'EXCHANGED'
  | 'REJECTED';

export type DonationApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type BorrowRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETURN_REQUESTED'
  | 'RETURNED';
export type ReturnStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';
export type ExchangeStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';

export const BOOK_CATEGORIES = [
  'Computer Science',
  'Natural Sciences',
  'Architecture & Design',
  'History & Humanities',
  'Literature & Fiction',
  'Mathematics',
  'Economics & Policy',
  'Philosophy',
] as const;

export type BookCategory = (typeof BOOK_CATEGORIES)[number];

export interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  studentId?: string;
  employeeId?: string;
  accountRole: AccountRole;
  accountStatus: AccountStatus;
  createdAt: string;
  isDemoContributor?: boolean;
}

export interface BookRecord {
  id: string;
  title: string;
  author: string;
  isbn: string;
  category: string;
  description: string;
  coverImageUrl: string;
  coverTone?: 'forest' | 'sage' | 'slate' | 'sand';
  condition: BookCondition;
  availabilityStatus: BookAvailabilityStatus;
  ownerId: string;
  ownerName: string;
  availableForExchange: boolean;
  popular?: boolean;
  createdAt: string;
}

export interface DonationRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  donorId: string;
  donorName: string;
  approvalStatus: DonationApprovalStatus;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
}

export interface BorrowRequestRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  studentId: string;
  studentName: string;
  status: BorrowRequestStatus;
  requestedAt: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  dueDate?: string;
  returnedAt?: string;
}

export interface ReturnRecord {
  id: string;
  borrowRequestId: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  returnStatus: ReturnStatus;
  requestedAt: string;
  confirmedBy?: string;
  confirmedByName?: string;
  returnedAt?: string;
}

export interface ExchangeRecord {
  id: string;
  offeredBookId: string;
  offeredBookTitle: string;
  requestedBookId: string;
  requestedBookTitle: string;
  requesterId: string;
  requesterName: string;
  ownerId: string;
  ownerName: string;
  note?: string;
  status: ExchangeStatus;
  reviewedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface ActivityLogRecord {
  id: string;
  userId: string;
  userName: string;
  userRole: AccountRole | 'SYSTEM';
  action: string;
  description: string;
  timestamp: string;
}

export interface BookReviewRecord {
  id: string;
  bookId: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface AuthBootstrapStatus {
  adminConfigured: boolean;
  canClaimAdmin: boolean;
  firebaseConnected: false;
  storageMode: 'local-express-json';
}

export interface DashboardSummary {
  totalUsers: number;
  totalStudents: number;
  totalTeachers: number;
  pendingTeachers: number;
  totalBooks: number;
  availableBooks: number;
  borrowedBooks: number;
  pendingDonations: number;
  totalDonations: number;
  pendingBorrowRequests: number;
  totalBorrowedRecords: number;
  pendingReturns: number;
  overdueBooks: number;
  totalExchanges: number;
  pendingExchanges: number;
}
