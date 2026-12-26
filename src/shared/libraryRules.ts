import type {
  AccountRole,
  AccountStatus,
  BookCondition,
  BookRecord,
  BorrowRequestRecord,
  UserRecord,
} from './types.ts';

export const VALID_CONDITIONS: BookCondition[] = ['New', 'Like New', 'Good', 'Fair'];
export const BORROW_LOAN_DAYS = 14;
export const MAX_TEXT_LENGTH = 500;
export const MAX_TITLE_LENGTH = 160;
export const MAX_COVER_BYTES = 2 * 1024 * 1024; // 2 MB

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function isSafeImageUrl(url: string | undefined | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildCsvReport(headers: string[], rows: Array<Array<string | number | undefined | null>>): string {
  const head = headers.map(sanitizeCsvCell).join(',');
  const body = rows.map((row) => row.map(sanitizeCsvCell).join(',')).join('\n');
  return body ? `${head}\n${body}` : head;
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function validateStudentRegistration(input: {
  fullName: string;
  email: string;
  studentId: string;
  password: string;
  confirmPassword: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.fullName || input.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }
  if (!validateEmail(input.email)) {
    errors.email = 'Enter a valid college email address.';
  }
  if (!input.studentId || input.studentId.trim().length < 4) {
    errors.studentId = 'Enter a valid USN or Student ID.';
  }
  if (!input.password || input.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateTeacherRegistration(input: {
  fullName: string;
  email: string;
  employeeId: string;
  password: string;
  confirmPassword: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.fullName || input.fullName.trim().length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  }
  if (!validateEmail(input.email)) {
    errors.email = 'Enter a valid official college email address.';
  }
  if (!input.employeeId || input.employeeId.trim().length < 3) {
    errors.employeeId = 'Enter a valid Employee ID.';
  }
  if (!input.password || input.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateBookInput(input: {
  title: string;
  author: string;
  isbn: string;
  category: string;
  description: string;
  condition: string;
  coverImageUrl?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.title || input.title.trim().length < 2 || input.title.trim().length > MAX_TITLE_LENGTH) {
    errors.title = `Book title must be between 2 and ${MAX_TITLE_LENGTH} characters.`;
  }
  if (!input.author || input.author.trim().length < 2 || input.author.trim().length > 120) {
    errors.author = 'Author name must be at least 2 characters.';
  }
  const cleanIsbn = (input.isbn || '').replace(/[^0-9Xx-]/g, '');
  if (!cleanIsbn || cleanIsbn.replace(/-/g, '').length < 10 || cleanIsbn.replace(/-/g, '').length > 13) {
    errors.isbn = 'Enter a valid 10- or 13-digit ISBN.';
  }
  if (!input.category || input.category.trim().length < 2) {
    errors.category = 'Select a book category.';
  }
  if (!input.description || input.description.trim().length < 10 || input.description.trim().length > MAX_TEXT_LENGTH) {
    errors.description = `Description must be between 10 and ${MAX_TEXT_LENGTH} characters.`;
  }
  if (!VALID_CONDITIONS.includes(input.condition as BookCondition)) {
    errors.condition = 'Select a valid book condition.';
  }
  if (!isSafeImageUrl(input.coverImageUrl)) {
    errors.coverImageUrl = 'Cover image must be a valid HTTP(S) URL or uploaded image path.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function computeDueDate(approvedAtIso: string, loanDays = BORROW_LOAN_DAYS): string {
  const d = new Date(approvedAtIso);
  d.setUTCDate(d.getUTCDate() + loanDays);
  return d.toISOString();
}

export function isBorrowOverdue(record: BorrowRequestRecord, nowIso = new Date().toISOString()): boolean {
  if (record.status !== 'APPROVED' && record.status !== 'RETURN_REQUESTED') return false;
  if (!record.dueDate) return false;
  return new Date(record.dueDate).getTime() < new Date(nowIso).getTime();
}

export function getDaysRemaining(dueDateIso: string | undefined, nowIso = new Date().toISOString()): number | null {
  if (!dueDateIso) return null;
  const diffMs = new Date(dueDateIso).getTime() - new Date(nowIso).getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export function canUserAccessDashboard(
  user: Pick<UserRecord, 'accountRole' | 'accountStatus'> | null | undefined,
  requiredArea: 'STUDENT' | 'TEACHER' | 'ADMIN'
): { allowed: boolean; reason?: 'UNAUTHENTICATED' | 'PENDING' | 'SUSPENDED' | 'FORBIDDEN' } {
  if (!user) return { allowed: false, reason: 'UNAUTHENTICATED' };
  if (user.accountStatus === 'PENDING') return { allowed: false, reason: 'PENDING' };
  if (user.accountStatus === 'SUSPENDED' || user.accountStatus === 'REJECTED') {
    return { allowed: false, reason: 'SUSPENDED' };
  }
  if (requiredArea === 'ADMIN' && user.accountRole !== 'ADMIN') {
    return { allowed: false, reason: 'FORBIDDEN' };
  }
  if (requiredArea === 'TEACHER' && user.accountRole !== 'TEACHER' && user.accountRole !== 'ADMIN') {
    return { allowed: false, reason: 'FORBIDDEN' };
  }
  return { allowed: true };
}

export function canApproveDonation(
  actor: Pick<UserRecord, 'id' | 'accountRole' | 'accountStatus'> | null | undefined,
  donorId: string
): boolean {
  if (!actor || actor.accountStatus !== 'ACTIVE') return false;
  if (actor.accountRole !== 'TEACHER' && actor.accountRole !== 'ADMIN') return false;
  // Teachers cannot self-approve their own donations; admins may only review non-self unless needed
  if (actor.accountRole === 'TEACHER' && actor.id === donorId) return false;
  return true;
}

export function canModifyUserRole(
  actor: Pick<UserRecord, 'id' | 'accountRole' | 'accountStatus'> | null | undefined,
  target: Pick<UserRecord, 'id' | 'accountRole'>,
  nextRole: AccountRole
): { allowed: boolean; message?: string } {
  if (!actor || actor.accountStatus !== 'ACTIVE') {
    return { allowed: false, message: 'Account is not active.' };
  }
  if (actor.accountRole !== 'ADMIN') {
    return { allowed: false, message: 'Only administrators can change account roles.' };
  }
  if (actor.id === target.id && nextRole !== 'ADMIN') {
    return { allowed: false, message: 'Administrators cannot remove their own admin role.' };
  }
  if (target.accountRole === 'ADMIN' && nextRole !== 'ADMIN') {
    return { allowed: false, message: 'Admin privileges cannot be revoked from this panel.' };
  }
  if (nextRole === 'ADMIN') {
    return { allowed: false, message: 'Admin accounts cannot be assigned through public or standard role switches.' };
  }
  return { allowed: true };
}

export function canModifyUserStatus(
  actor: Pick<UserRecord, 'id' | 'accountRole' | 'accountStatus'> | null | undefined,
  target: Pick<UserRecord, 'id' | 'accountRole'>,
  nextStatus: AccountStatus
): { allowed: boolean; message?: string } {
  if (!actor || actor.accountStatus !== 'ACTIVE' || actor.accountRole !== 'ADMIN') {
    return { allowed: false, message: 'Only active administrators can update account status.' };
  }
  if (actor.id === target.id && nextStatus === 'SUSPENDED') {
    return { allowed: false, message: 'You cannot suspend your own administrator account.' };
  }
  if (target.accountRole === 'ADMIN' && nextStatus === 'SUSPENDED') {
    return { allowed: false, message: 'Administrator accounts cannot be suspended.' };
  }
  return { allowed: true };
}

export function resolvePostLoginRoute(user: Pick<UserRecord, 'accountRole' | 'accountStatus'>): string {
  if (user.accountStatus === 'PENDING') return '/pending-approval';
  if (user.accountStatus === 'SUSPENDED' || user.accountStatus === 'REJECTED') {
    return '/access-restricted';
  }
  if (user.accountRole === 'ADMIN') return '/admin';
  if (user.accountRole === 'TEACHER') return '/teacher';
  return '/student';
}

export function filterCatalogBooks(
  books: BookRecord[],
  options: {
    query?: string;
    category?: string;
    availability?: 'ALL' | 'AVAILABLE' | 'BORROWED' | 'EXCHANGE';
    includePending?: boolean;
  }
): BookRecord[] {
  const q = (options.query ?? '').trim().toLowerCase();
  const cat = options.category && options.category !== 'ALL' ? options.category : null;
  const avail = options.availability ?? 'ALL';

  return books.filter((book) => {
    if (!options.includePending && (book.availabilityStatus === 'PENDING_APPROVAL' || book.availabilityStatus === 'REJECTED')) {
      return false;
    }
    if (cat && book.category !== cat) return false;
    if (avail === 'AVAILABLE' && book.availabilityStatus !== 'AVAILABLE') return false;
    if (avail === 'BORROWED' && book.availabilityStatus !== 'BORROWED') return false;
    if (avail === 'EXCHANGE' && !book.availableForExchange) return false;
    if (q) {
      const hay = `${book.title} ${book.author} ${book.isbn} ${book.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function canRequestBorrow(
  book: Pick<BookRecord, 'availabilityStatus'> | undefined,
  existingRequests: Array<Pick<BorrowRequestRecord, 'bookId' | 'studentId' | 'status'>>,
  bookId: string,
  studentId: string
): { allowed: boolean; code?: number; message?: string } {
  if (!book) return { allowed: false, code: 404, message: 'Book not found.' };
  if (book.availabilityStatus !== 'AVAILABLE') {
    return { allowed: false, code: 409, message: 'This book is not currently available for borrowing.' };
  }
  const hasDuplicate = existingRequests.some(
    (req) =>
      req.bookId === bookId &&
      req.studentId === studentId &&
      (req.status === 'PENDING' || req.status === 'APPROVED' || req.status === 'RETURN_REQUESTED')
  );
  if (hasDuplicate) {
    return { allowed: false, code: 409, message: 'You already have an active borrowing request for this book.' };
  }
  return { allowed: true };
}
