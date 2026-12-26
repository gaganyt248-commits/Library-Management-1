import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvReport,
  canApproveDonation,
  canModifyUserRole,
  canModifyUserStatus,
  canRequestBorrow,
  canUserAccessDashboard,
  computeDueDate,
  filterCatalogBooks,
  isBorrowOverdue,
  isSafeImageUrl,
  resolvePostLoginRoute,
  validateBookInput,
  validateStudentRegistration,
} from './libraryRules.ts';
import type { BookRecord, BorrowRequestRecord } from './types.ts';

test('student registration validates required fields and password match', () => {
  const bad = validateStudentRegistration({
    fullName: 'A',
    email: 'invalid',
    studentId: '12',
    password: 'short',
    confirmPassword: 'other',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.fullName);
  assert.ok(bad.errors.email);
  assert.ok(bad.errors.studentId);
  assert.ok(bad.errors.password);
  assert.ok(bad.errors.confirmPassword);

  const ok = validateStudentRegistration({
    fullName: 'Aarav Nair',
    email: 'aarav@college.edu',
    studentId: '1RV23CS014',
    password: 'StrongPassword1!',
    confirmPassword: 'StrongPassword1!',
  });
  assert.equal(ok.valid, true);
});

test('security case 1 & 2: student cannot access admin or teacher dashboards', () => {
  const student = { accountRole: 'STUDENT' as const, accountStatus: 'ACTIVE' as const };
  assert.equal(canUserAccessDashboard(student, 'STUDENT').allowed, true);
  assert.deepEqual(canUserAccessDashboard(student, 'TEACHER'), { allowed: false, reason: 'FORBIDDEN' });
  assert.deepEqual(canUserAccessDashboard(student, 'ADMIN'), { allowed: false, reason: 'FORBIDDEN' });
});

test('security case 3: student cannot change their role to admin', () => {
  const student = { id: 'u1', accountRole: 'STUDENT' as const, accountStatus: 'ACTIVE' as const };
  assert.equal(canModifyUserRole(student, student, 'ADMIN').allowed, false);
  assert.equal(canModifyUserRole(student, student, 'TEACHER').allowed, false);
});

test('security case 4: pending teacher is routed to pending page and blocked from teacher tools', () => {
  const pendingTeacher = { accountRole: 'TEACHER' as const, accountStatus: 'PENDING' as const };
  assert.equal(resolvePostLoginRoute(pendingTeacher), '/pending-approval');
  assert.deepEqual(canUserAccessDashboard(pendingTeacher, 'TEACHER'), { allowed: false, reason: 'PENDING' });
});

test('security case 5: teacher cannot modify or suspend admin accounts', () => {
  const teacher = { id: 't1', accountRole: 'TEACHER' as const, accountStatus: 'ACTIVE' as const };
  const admin = { id: 'a1', accountRole: 'ADMIN' as const };
  assert.equal(canModifyUserRole(teacher, admin, 'STUDENT').allowed, false);
  assert.equal(canModifyUserStatus(teacher, admin, 'SUSPENDED').allowed, false);
  assert.equal(canModifyUserRole(teacher, teacher, 'ADMIN').allowed, false);
});

test('security case 6: unauthenticated user is denied access to protected dashboards', () => {
  assert.deepEqual(canUserAccessDashboard(null, 'STUDENT'), { allowed: false, reason: 'UNAUTHENTICATED' });
  assert.deepEqual(canUserAccessDashboard(undefined, 'ADMIN'), { allowed: false, reason: 'UNAUTHENTICATED' });
});

test('security case 7: suspended account is restricted everywhere', () => {
  const suspended = { accountRole: 'STUDENT' as const, accountStatus: 'SUSPENDED' as const };
  assert.equal(resolvePostLoginRoute(suspended), '/access-restricted');
  assert.deepEqual(canUserAccessDashboard(suspended, 'STUDENT'), { allowed: false, reason: 'SUSPENDED' });
});

test('security case 8: duplicate and borrowed book requests are rejected', () => {
  const existing: Array<Pick<BorrowRequestRecord, 'bookId' | 'studentId' | 'status'>> = [
    { bookId: 'b1', studentId: 's1', status: 'PENDING' },
  ];
  const dup = canRequestBorrow({ availabilityStatus: 'AVAILABLE' }, existing, 'b1', 's1');
  assert.equal(dup.allowed, false);
  assert.equal(dup.code, 409);

  const alreadyBorrowed = canRequestBorrow({ availabilityStatus: 'BORROWED' }, [], 'b1', 's2');
  assert.equal(alreadyBorrowed.allowed, false);
  assert.equal(alreadyBorrowed.code, 409);

  const ok = canRequestBorrow({ availabilityStatus: 'AVAILABLE' }, existing, 'b1', 's2');
  assert.equal(ok.allowed, true);
});

test('security case 9: student and self-donating teacher cannot approve own donations', () => {
  assert.equal(canApproveDonation({ id: 's1', accountRole: 'STUDENT', accountStatus: 'ACTIVE' }, 's2'), false);
  assert.equal(canApproveDonation({ id: 't1', accountRole: 'TEACHER', accountStatus: 'ACTIVE' }, 't1'), false);
  assert.equal(canApproveDonation({ id: 't1', accountRole: 'TEACHER', accountStatus: 'ACTIVE' }, 's1'), true);
});

test('security case 10: unsafe image URLs and malformed book inputs are rejected', () => {
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('/src/assets/images/../../etc/passwd'), false);
  assert.equal(isSafeImageUrl('/src/assets/images/cover.jpg'), true);
  assert.equal(isSafeImageUrl('https://example.org/cover.jpg'), true);

  const invalid = validateBookInput({
    title: 'X',
    author: 'Y',
    isbn: '123',
    category: '',
    description: 'short',
    condition: 'Broken',
    coverImageUrl: 'javascript:evil()',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.coverImageUrl);
});

test('due date computation, overdue detection, filtering, and CSV formula escaping', () => {
  const approvedAt = '2026-01-01T00:00:00.000Z';
  const dueDate = computeDueDate(approvedAt, 14);
  assert.equal(dueDate, '2026-01-15T00:00:00.000Z');

  const req: BorrowRequestRecord = {
    id: 'r1',
    bookId: 'b1',
    bookTitle: 'Test Book',
    bookAuthor: 'Author',
    studentId: 's1',
    studentName: 'Student',
    status: 'APPROVED',
    requestedAt: approvedAt,
    dueDate,
  };
  assert.equal(isBorrowOverdue(req, '2026-01-10T00:00:00.000Z'), false);
  assert.equal(isBorrowOverdue(req, '2026-01-20T00:00:00.000Z'), true);

  const books: BookRecord[] = [
    {
      id: 'b1',
      title: 'Flora of the Canopy',
      author: 'Elena Vance',
      isbn: '9780143127741',
      category: 'Natural Sciences',
      description: 'Field guide to temperate forests.',
      coverImageUrl: '',
      condition: 'Good',
      availabilityStatus: 'AVAILABLE',
      ownerId: 'u1',
      ownerName: 'Elena Vance',
      availableForExchange: true,
      createdAt: approvedAt,
    },
    {
      id: 'b2',
      title: 'Pending Draft',
      author: 'Unknown',
      isbn: '9780143127742',
      category: 'Philosophy',
      description: 'Pending review book.',
      coverImageUrl: '',
      condition: 'Fair',
      availabilityStatus: 'PENDING_APPROVAL',
      ownerId: 'u1',
      ownerName: 'Elena Vance',
      availableForExchange: false,
      createdAt: approvedAt,
    },
  ];
  assert.equal(filterCatalogBooks(books, {}).length, 1);
  assert.equal(filterCatalogBooks(books, { query: 'canopy' }).length, 1);
  assert.equal(filterCatalogBooks(books, { category: 'Philosophy' }).length, 0);

  const csv = buildCsvReport(['Title', 'Note'], [['=SUM(A1:A2)', 'Safe "quote"']]);
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'));
  assert.ok(csv.includes('"Safe ""quote"""'));
});
