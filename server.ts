import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type { AccountRole, AccountStatus } from './src/shared/types.ts';
import {
  canApproveDonation,
  canModifyUserRole,
  canModifyUserStatus,
  canRequestBorrow,
  computeDueDate,
  filterCatalogBooks,
  isBorrowOverdue,
  resolvePostLoginRoute,
  validateBookInput,
  validateEmail,
  validateStudentRegistration,
  validateTeacherRegistration,
} from './src/shared/libraryRules.ts';
import {
  extractBearerToken,
  hashPassword,
  saveValidatedImageUpload,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  withBookLock,
} from './src/server/security.ts';
import {
  addActivityLog,
  addNotification,
  computeDashboardSummary,
  getDb,
  hasAdminAccount,
  notifyRole,
  saveDb,
  toPublicUser,
  type StoredUser,
} from './src/server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const DIST_DIR = path.resolve(process.cwd(), 'dist');

interface AuthedRequest extends Request {
  authUser?: StoredUser;
}

function getAuthenticatedUser(req: Request): StoredUser | null {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const db = getDb();
  const user = db.users.find((u) => u.id === payload.uid);
  if (!user || user.isDemoContributor) return null;
  return user;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireActive(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.accountStatus === 'PENDING') {
    res.status(403).json({ error: 'Your account is awaiting administrator approval.', code: 'PENDING_APPROVAL' });
    return;
  }
  if (req.authUser.accountStatus === 'SUSPENDED' || req.authUser.accountStatus === 'REJECTED') {
    res.status(403).json({ error: 'Your account access has been restricted.', code: 'ACCOUNT_SUSPENDED' });
    return;
  }
  next();
}

function requireRole(...allowedRoles: AccountRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.accountRole)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.', code: 'FORBIDDEN' });
      return;
    }
    next();
  };
}

function asString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer(): Promise<void> {
  // Initialize DB early
  getDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Basic security headers for API and responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Safe uploaded image serving with strict path confinement
  app.get('/uploads/:fileName', (req, res) => {
    const fileName = path.basename(String(req.params.fileName || ''));
    if (!/^[a-f0-9-]+\.(?:png|jpg|webp)$/i.test(fileName)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, fileName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  });

  // --- Bootstrap & Auth Routes ---
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const db = getDb();
    const envAdminSet = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
    const adminExists = hasAdminAccount(db);
    res.json({
      adminConfigured: adminExists || envAdminSet,
      canClaimAdmin: !adminExists && !envAdminSet && !db.adminClaimed,
      firebaseConnected: false,
      storageMode: 'local-express-json',
    });
  });

  // One-time atomic first-run admin claim (locks permanently after claim or env var setup)
  app.post('/api/auth/claim-admin', (req, res) => {
    const db = getDb();
    const envAdminSet = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
    if (envAdminSet || hasAdminAccount(db) || db.adminClaimed) {
      res.status(409).json({ error: 'An administrator account has already been configured.' });
      return;
    }
    const fullName = asString(req.body?.fullName, 100);
    const email = asString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!validateEmail(email)) {
      res.status(400).json({ error: 'Enter a valid administrator email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const adminUser: StoredUser = {
      id: `admin-${crypto.randomUUID().slice(0, 10)}`,
      fullName,
      email,
      employeeId: 'ADM-001',
      accountRole: 'ADMIN',
      accountStatus: 'ACTIVE',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    db.users.push(adminUser);
    db.adminClaimed = true;
    addActivityLog(db, adminUser, 'ADMIN_INITIALIZED', `Initial administrator account claimed by ${email}.`);
    saveDb(db);

    const token = signSessionToken(adminUser.id, adminUser.accountRole);
    res.status(201).json({
      token,
      user: toPublicUser(adminUser),
      redirectTo: resolvePostLoginRoute(adminUser),
    });
  });

  app.post('/api/auth/register/student', (req, res) => {
    const input = {
      fullName: asString(req.body?.fullName, 120),
      email: asString(req.body?.email, 160).toLowerCase(),
      studentId: asString(req.body?.studentId, 40).toUpperCase(),
      password: typeof req.body?.password === 'string' ? req.body.password : '',
      confirmPassword: typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '',
    };
    const validation = validateStudentRegistration(input);
    if (!validation.valid) {
      res.status(400).json({ error: 'Please correct the highlighted fields.', fieldErrors: validation.errors });
      return;
    }
    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === input.email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.users.some((u) => u.studentId && u.studentId.toUpperCase() === input.studentId)) {
      res.status(409).json({ error: 'This USN / Student ID is already registered.' });
      return;
    }

    // Strictly ignore any role/status sent by the frontend
    const user: StoredUser = {
      id: `stu-${crypto.randomUUID().slice(0, 10)}`,
      fullName: input.fullName,
      email: input.email,
      studentId: input.studentId,
      accountRole: 'STUDENT',
      accountStatus: 'ACTIVE',
      passwordHash: hashPassword(input.password),
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    addNotification(
      db,
      user.id,
      'Welcome to Library Management',
      'Your student account is active. You can browse, borrow, donate, and exchange books right away.'
    );
    addActivityLog(db, user, 'STUDENT_REGISTERED', `Student registered (${user.studentId}).`);
    saveDb(db);

    const token = signSessionToken(user.id, user.accountRole);
    res.status(201).json({
      token,
      user: toPublicUser(user),
      redirectTo: resolvePostLoginRoute(user),
    });
  });

  app.post('/api/auth/register/teacher', (req, res) => {
    const input = {
      fullName: asString(req.body?.fullName, 120),
      email: asString(req.body?.email, 160).toLowerCase(),
      employeeId: asString(req.body?.employeeId, 40).toUpperCase(),
      password: typeof req.body?.password === 'string' ? req.body.password : '',
      confirmPassword: typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '',
    };
    const validation = validateTeacherRegistration(input);
    if (!validation.valid) {
      res.status(400).json({ error: 'Please correct the highlighted fields.', fieldErrors: validation.errors });
      return;
    }
    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === input.email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    if (db.users.some((u) => u.employeeId && u.employeeId.toUpperCase() === input.employeeId)) {
      res.status(409).json({ error: 'This Employee ID is already registered.' });
      return;
    }

    // Teacher accounts ALWAYS start PENDING until Admin approval
    const user: StoredUser = {
      id: `tch-${crypto.randomUUID().slice(0, 10)}`,
      fullName: input.fullName,
      email: input.email,
      employeeId: input.employeeId,
      accountRole: 'TEACHER',
      accountStatus: 'PENDING',
      passwordHash: hashPassword(input.password),
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    notifyRole(
      db,
      ['ADMIN'],
      'New Teacher Registration',
      `${user.fullName} (${user.employeeId}) submitted a teacher account request awaiting review.`
    );
    addActivityLog(db, user, 'TEACHER_REQUESTED', `Teacher registration pending approval (${user.employeeId}).`);
    saveDb(db);

    const token = signSessionToken(user.id, user.accountRole);
    res.status(201).json({
      token,
      user: toPublicUser(user),
      redirectTo: resolvePostLoginRoute(user),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = asString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Enter both your email and password.' });
      return;
    }
    const db = getDb();
    const user = db.users.find((u) => u.email.toLowerCase() === email && !u.isDemoContributor);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    addActivityLog(db, user, 'USER_SIGNED_IN', `${user.accountRole} signed in (${user.accountStatus}).`);
    saveDb(db);

    const token = signSessionToken(user.id, user.accountRole);
    res.json({
      token,
      user: toPublicUser(user),
      redirectTo: resolvePostLoginRoute(user),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({
      user: toPublicUser(user),
      redirectTo: resolvePostLoginRoute(user),
    });
  });

  app.patch('/api/auth/profile', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    // Intentionally ignore accountRole / accountStatus mutations
    const fullName = asString(req.body?.fullName, 120);
    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    const db = getDb();
    user.fullName = fullName;
    for (const book of db.books) {
      if (book.ownerId === user.id) book.ownerName = fullName;
    }
    addActivityLog(db, user, 'PROFILE_UPDATED', 'Updated profile display name.');
    saveDb(db);
    res.json({ user: toPublicUser(user) });
  });

  // --- Public Catalog & Contact Routes ---
  app.get('/api/public/summary', (_req, res) => {
    const db = getDb();
    const availableBooks = db.books.filter((b) => b.availabilityStatus === 'AVAILABLE');
    res.json({
      totalBooks: db.books.filter((b) => b.availabilityStatus !== 'REJECTED' && b.availabilityStatus !== 'PENDING_APPROVAL').length,
      availableBooks: availableBooks.length,
      totalDonated: db.donations.filter((d) => d.approvalStatus === 'APPROVED').length,
      exchangeListings: db.books.filter((b) => b.availabilityStatus === 'AVAILABLE' && b.availableForExchange).length,
    });
  });

  app.get('/api/books', (req, res) => {
    const db = getDb();
    const query = asString(req.query.q, 120);
    const category = asString(req.query.category, 80) || 'ALL';
    const rawAvail = asString(req.query.availability, 20).toUpperCase();
    const availability = (['ALL', 'AVAILABLE', 'BORROWED', 'EXCHANGE'].includes(rawAvail)
      ? rawAvail
      : 'ALL') as 'ALL' | 'AVAILABLE' | 'BORROWED' | 'EXCHANGE';

    const actor = getAuthenticatedUser(req);
    const includePending =
      req.query.includePending === 'true' &&
      actor !== null &&
      actor.accountStatus === 'ACTIVE' &&
      (actor.accountRole === 'TEACHER' || actor.accountRole === 'ADMIN');

    const books = filterCatalogBooks(db.books, {
      query,
      category,
      availability,
      includePending,
    }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Attach average ratings without exposing private borrower info
    const enriched = books.map((book) => {
      const bookReviews = db.reviews.filter((r) => r.bookId === book.id);
      const avgRating =
        bookReviews.length > 0
          ? Number((bookReviews.reduce((sum, r) => sum + r.rating, 0) / bookReviews.length).toFixed(1))
          : 0;
      return { ...book, avgRating, reviewCount: bookReviews.length };
    });
    res.json({ books: enriched });
  });

  app.get('/api/books/:id', (req, res) => {
    const db = getDb();
    const book = db.books.find((b) => b.id === req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    const actor = getAuthenticatedUser(req);
    const isStaff =
      actor !== null &&
      actor.accountStatus === 'ACTIVE' &&
      (actor.accountRole === 'TEACHER' || actor.accountRole === 'ADMIN');
    const isOwner = actor !== null && actor.id === book.ownerId;
    if ((book.availabilityStatus === 'PENDING_APPROVAL' || book.availabilityStatus === 'REJECTED') && !isStaff && !isOwner) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    const reviews = db.reviews
      .filter((r) => r.bookId === book.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1))
        : 0;
    res.json({ book: { ...book, avgRating, reviewCount: reviews.length }, reviews });
  });

  app.post('/api/books/:id/reviews', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const book = db.books.find((b) => b.id === req.params.id && b.availabilityStatus !== 'REJECTED');
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    const rating = Number(req.body?.rating);
    const comment = asString(req.body?.comment, 400);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Select a rating between 1 and 5 stars.' });
      return;
    }
    if (comment.length < 4) {
      res.status(400).json({ error: 'Write a brief review of at least 4 characters.' });
      return;
    }
    const review = {
      id: `rev-${crypto.randomUUID().slice(0, 10)}`,
      bookId: book.id,
      userId: req.authUser!.id,
      userName: req.authUser!.fullName,
      rating,
      comment,
      createdAt: new Date().toISOString(),
    };
    db.reviews.unshift(review);
    saveDb(db);
    res.status(201).json({ review });
  });

  app.post('/api/public/contact', (req, res) => {
    const name = asString(req.body?.name, 100);
    const email = asString(req.body?.email, 160);
    const subject = asString(req.body?.subject, 120);
    const message = asString(req.body?.message, 1000);
    if (name.length < 2 || !validateEmail(email) || message.length < 10) {
      res.status(400).json({ error: 'Provide your name, a valid email, and a message of at least 10 characters.' });
      return;
    }
    const db = getDb();
    db.contactMessages.unshift({
      id: `msg-${crypto.randomUUID().slice(0, 10)}`,
      name,
      email,
      subject: subject || 'Library Inquiry',
      message,
      createdAt: new Date().toISOString(),
    });
    notifyRole(db, ['ADMIN'], 'New Contact Inquiry', `${name} (${email}) sent a message: ${subject || 'General inquiry'}.`);
    saveDb(db);
    res.status(201).json({ ok: true, message: 'Thank you. Our library coordinators received your message.' });
  });

  // --- Validated Image Upload ---
  app.post('/api/uploads/cover', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const saved = saveValidatedImageUpload(dataUrl, UPLOADS_DIR);
    if (!saved.ok) {
      res.status(400).json({ error: saved.error });
      return;
    }
    res.status(201).json({ coverImageUrl: saved.publicUrl });
  });

  // --- Donations Workflow ---
  app.post('/api/donations', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const input = {
      title: asString(req.body?.title, 160),
      author: asString(req.body?.author, 120),
      isbn: asString(req.body?.isbn, 30),
      category: asString(req.body?.category, 80),
      description: asString(req.body?.description, 500),
      condition: asString(req.body?.condition, 20),
      coverImageUrl: asString(req.body?.coverImageUrl, 400),
    };
    const availableForExchange = Boolean(req.body?.availableForExchange);
    const validation = validateBookInput(input);
    if (!validation.valid) {
      res.status(400).json({ error: 'Please correct the book details.', fieldErrors: validation.errors });
      return;
    }

    const db = getDb();
    const tones: Array<'forest' | 'sage' | 'slate' | 'sand'> = ['forest', 'sage', 'slate', 'sand'];
    const tone = tones[db.books.length % tones.length];
    const now = new Date().toISOString();
    const bookId = `book-${crypto.randomUUID().slice(0, 10)}`;
    const user = req.authUser!;

    // Donations ALWAYS start as PENDING_APPROVAL until reviewed by Teacher/Admin
    const book = {
      id: bookId,
      title: input.title,
      author: input.author,
      isbn: input.isbn,
      category: input.category,
      description: input.description,
      coverImageUrl: input.coverImageUrl,
      coverTone: tone,
      condition: input.condition as 'New' | 'Like New' | 'Good' | 'Fair',
      availabilityStatus: 'PENDING_APPROVAL' as const,
      ownerId: user.id,
      ownerName: user.fullName,
      availableForExchange,
      createdAt: now,
    };
    const donation = {
      id: `don-${crypto.randomUUID().slice(0, 10)}`,
      bookId,
      bookTitle: book.title,
      donorId: user.id,
      donorName: user.fullName,
      approvalStatus: 'PENDING' as const,
      createdAt: now,
    };
    db.books.unshift(book);
    db.donations.unshift(donation);
    addNotification(
      db,
      user.id,
      'Donation Submitted',
      `"${book.title}" has been submitted for teacher review.`
    );
    notifyRole(
      db,
      ['TEACHER', 'ADMIN'],
      'Pending Book Donation',
      `${user.fullName} donated "${book.title}" and it is awaiting review.`
    );
    addActivityLog(db, user, 'DONATION_SUBMITTED', `Submitted donation "${book.title}" (${book.isbn}).`);
    saveDb(db);
    res.status(201).json({ donation, book });
  });

  app.get('/api/my/donations', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const donations = db.donations.filter((d) => d.donorId === req.authUser!.id);
    const books = db.books.filter((b) => b.ownerId === req.authUser!.id);
    res.json({ donations, books });
  });

  app.post(
    '/api/donations/:id/review',
    requireAuth,
    requireActive,
    requireRole('TEACHER', 'ADMIN'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const donation = db.donations.find((d) => d.id === req.params.id);
      if (!donation) {
        res.status(404).json({ error: 'Donation record not found.' });
        return;
      }
      if (!canApproveDonation(req.authUser, donation.donorId)) {
        res.status(403).json({ error: 'You cannot approve your own donation.' });
        return;
      }
      if (donation.approvalStatus !== 'PENDING') {
        res.status(409).json({ error: 'This donation has already been reviewed.' });
        return;
      }
      const decision = asString(req.body?.decision, 20).toUpperCase();
      const note = asString(req.body?.note, 300);
      if (decision !== 'APPROVED' && decision !== 'REJECTED') {
        res.status(400).json({ error: 'Decision must be APPROVED or REJECTED.' });
        return;
      }
      const book = db.books.find((b) => b.id === donation.bookId);
      const now = new Date().toISOString();
      donation.approvalStatus = decision;
      donation.reviewedBy = req.authUser!.id;
      donation.reviewedByName = req.authUser!.fullName;
      donation.reviewedAt = now;
      donation.reviewNote = note;
      if (book) {
        book.availabilityStatus = decision === 'APPROVED' ? 'AVAILABLE' : 'REJECTED';
      }
      addNotification(
        db,
        donation.donorId,
        decision === 'APPROVED' ? 'Donation Approved' : 'Donation Not Approved',
        decision === 'APPROVED'
          ? `Your donation "${donation.bookTitle}" is now live in the library catalog.`
          : `Your donation "${donation.bookTitle}" was not approved.${note ? ` Note: ${note}` : ''}`
      );
      addActivityLog(
        db,
        req.authUser!,
        `DONATION_${decision}`,
        `${decision} donation "${donation.bookTitle}" by ${donation.donorName}.`
      );
      saveDb(db);
      res.json({ donation, book });
    }
  );

  // --- Atomic Borrowing & Return Workflow ---
  app.post('/api/borrows', requireAuth, requireActive, async (req: AuthedRequest, res) => {
    const bookId = asString(req.body?.bookId, 80);
    if (!bookId) {
      res.status(400).json({ error: 'Select a book to borrow.' });
      return;
    }

    const result = await withBookLock(bookId, () => {
      const db = getDb();
      const book = db.books.find((b) => b.id === bookId);
      const check = canRequestBorrow(book, db.borrowRequests, bookId, req.authUser!.id);
      if (!check.allowed || !book) {
        return { status: check.code || 400, body: { error: check.message || 'Cannot borrow book.' } };
      }

      const request = {
        id: `brw-${crypto.randomUUID().slice(0, 10)}`,
        bookId: book.id,
        bookTitle: book.title,
        bookAuthor: book.author,
        studentId: req.authUser!.id,
        studentName: req.authUser!.fullName,
        status: 'PENDING' as const,
        requestedAt: new Date().toISOString(),
      };
      db.borrowRequests.unshift(request);
      addNotification(
        db,
        req.authUser!.id,
        'Borrow Request Sent',
        `Your request for "${book.title}" is pending teacher confirmation.`
      );
      notifyRole(
        db,
        ['TEACHER', 'ADMIN'],
        'New Borrow Request',
        `${req.authUser!.fullName} requested to borrow "${book.title}".`
      );
      addActivityLog(db, req.authUser!, 'BORROW_REQUESTED', `Requested to borrow "${book.title}".`);
      saveDb(db);
      return { status: 201, body: { borrowRequest: request } };
    });

    res.status(result.status).json(result.body);
  });

  app.get('/api/my/borrows', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const borrowRequests = db.borrowRequests.filter((b) => b.studentId === req.authUser!.id);
    const returns = db.returns.filter((r) => r.studentId === req.authUser!.id);
    res.json({ borrowRequests, returns });
  });

  app.post(
    '/api/borrows/:id/review',
    requireAuth,
    requireActive,
    requireRole('TEACHER', 'ADMIN'),
    async (req: AuthedRequest, res) => {
      const dbInit = getDb();
      const targetReq = dbInit.borrowRequests.find((b) => b.id === req.params.id);
      if (!targetReq) {
        res.status(404).json({ error: 'Borrow request not found.' });
        return;
      }

      const result = await withBookLock(targetReq.bookId, () => {
        const db = getDb();
        const borrowRequest = db.borrowRequests.find((b) => b.id === req.params.id);
        if (!borrowRequest) {
          return { status: 404, body: { error: 'Borrow request not found.' } };
        }
        if (borrowRequest.status !== 'PENDING') {
          return { status: 409, body: { error: 'This borrowing request has already been processed.' } };
        }
        const decision = asString(req.body?.decision, 20).toUpperCase();
        if (decision !== 'APPROVED' && decision !== 'REJECTED') {
          return { status: 400, body: { error: 'Decision must be APPROVED or REJECTED.' } };
        }
        const book = db.books.find((b) => b.id === borrowRequest.bookId);
        if (!book) {
          return { status: 404, body: { error: 'Book record no longer exists.' } };
        }

        const now = new Date().toISOString();
        if (decision === 'APPROVED') {
          if (book.availabilityStatus !== 'AVAILABLE') {
            return {
              status: 409,
              body: { error: 'This book was already borrowed by another student.' },
            };
          }
          book.availabilityStatus = 'BORROWED';
          borrowRequest.status = 'APPROVED';
          borrowRequest.approvedBy = req.authUser!.id;
          borrowRequest.approvedByName = req.authUser!.fullName;
          borrowRequest.approvedAt = now;
          borrowRequest.dueDate = computeDueDate(now, 14);

          // Automatically reject competing pending requests for the exact same copy
          for (const other of db.borrowRequests) {
            if (other.id !== borrowRequest.id && other.bookId === book.id && other.status === 'PENDING') {
              other.status = 'REJECTED';
              other.approvedBy = req.authUser!.id;
              other.approvedByName = req.authUser!.fullName;
              other.approvedAt = now;
              addNotification(
                db,
                other.studentId,
                'Book Unavailable',
                `Another borrower was approved for "${book.title}". You can request it once it is returned.`
              );
            }
          }
          addNotification(
            db,
            borrowRequest.studentId,
            'Borrow Request Approved',
            `"${book.title}" is approved for borrowing. Due date: ${borrowRequest.dueDate.slice(0, 10)}.`
          );
        } else {
          borrowRequest.status = 'REJECTED';
          borrowRequest.approvedBy = req.authUser!.id;
          borrowRequest.approvedByName = req.authUser!.fullName;
          borrowRequest.approvedAt = now;
          addNotification(
            db,
            borrowRequest.studentId,
            'Borrow Request Declined',
            `Your request to borrow "${book.title}" was declined.`
          );
        }
        addActivityLog(
          db,
          req.authUser!,
          `BORROW_${decision}`,
          `${decision} borrow request for "${book.title}" (${borrowRequest.studentName}).`
        );
        saveDb(db);
        return { status: 200, body: { borrowRequest, book } };
      });

      res.status(result.status).json(result.body);
    }
  );

  app.post('/api/borrows/:id/return-request', requireAuth, requireActive, async (req: AuthedRequest, res) => {
    const db = getDb();
    const borrowRequest = db.borrowRequests.find((b) => b.id === req.params.id);
    if (!borrowRequest) {
      res.status(404).json({ error: 'Borrowing record not found.' });
      return;
    }
    if (borrowRequest.studentId !== req.authUser!.id) {
      res.status(403).json({ error: 'You can only request returns for your own borrowed books.' });
      return;
    }
    if (borrowRequest.status !== 'APPROVED') {
      res.status(409).json({ error: 'Only currently borrowed books can submit a return request.' });
      return;
    }
    const now = new Date().toISOString();
    borrowRequest.status = 'RETURN_REQUESTED';
    const returnRecord = {
      id: `ret-${crypto.randomUUID().slice(0, 10)}`,
      borrowRequestId: borrowRequest.id,
      bookId: borrowRequest.bookId,
      bookTitle: borrowRequest.bookTitle,
      studentId: req.authUser!.id,
      studentName: req.authUser!.fullName,
      returnStatus: 'PENDING' as const,
      requestedAt: now,
    };
    db.returns.unshift(returnRecord);
    notifyRole(
      db,
      ['TEACHER', 'ADMIN'],
      'Return Awaiting Confirmation',
      `${req.authUser!.fullName} initiated return for "${borrowRequest.bookTitle}".`
    );
    addActivityLog(db, req.authUser!, 'RETURN_REQUESTED', `Submitted return request for "${borrowRequest.bookTitle}".`);
    saveDb(db);
    res.status(201).json({ returnRecord, borrowRequest });
  });

  app.post(
    '/api/returns/:id/confirm',
    requireAuth,
    requireActive,
    requireRole('TEACHER', 'ADMIN'),
    async (req: AuthedRequest, res) => {
      const dbInit = getDb();
      const targetReturn = dbInit.returns.find((r) => r.id === req.params.id);
      if (!targetReturn) {
        res.status(404).json({ error: 'Return record not found.' });
        return;
      }

      const result = await withBookLock(targetReturn.bookId, () => {
        const db = getDb();
        const ret = db.returns.find((r) => r.id === req.params.id);
        if (!ret || ret.returnStatus !== 'PENDING') {
          return { status: 409, body: { error: 'This return has already been confirmed.' } };
        }
        const now = new Date().toISOString();
        ret.returnStatus = 'CONFIRMED';
        ret.confirmedBy = req.authUser!.id;
        ret.confirmedByName = req.authUser!.fullName;
        ret.returnedAt = now;

        const brw = db.borrowRequests.find((b) => b.id === ret.borrowRequestId);
        if (brw) {
          brw.status = 'RETURNED';
          brw.returnedAt = now;
        }
        const book = db.books.find((b) => b.id === ret.bookId);
        if (book) {
          book.availabilityStatus = 'AVAILABLE';
        }
        addNotification(
          db,
          ret.studentId,
          'Return Confirmed',
          `Physical return of "${ret.bookTitle}" is confirmed. Thank you for returning it on time.`
        );
        addActivityLog(
          db,
          req.authUser!,
          'RETURN_CONFIRMED',
          `Confirmed physical return of "${ret.bookTitle}" from ${ret.studentName}.`
        );
        saveDb(db);
        return { status: 200, body: { returnRecord: ret, book } };
      });

      res.status(result.status).json(result.body);
    }
  );

  // --- Book Exchange Workflow ---
  app.patch('/api/books/:id/exchange-toggle', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const book = db.books.find((b) => b.id === req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    const isAdmin = req.authUser!.accountRole === 'ADMIN';
    if (book.ownerId !== req.authUser!.id && !isAdmin) {
      res.status(403).json({ error: 'Only the book owner can change its exchange listing status.' });
      return;
    }
    book.availableForExchange = Boolean(req.body?.availableForExchange);
    saveDb(db);
    res.json({ book });
  });

  app.get('/api/exchanges', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.authUser!;
    const isStaff = user.accountRole === 'TEACHER' || user.accountRole === 'ADMIN';
    const exchanges = isStaff
      ? db.exchanges
      : db.exchanges.filter((e) => e.requesterId === user.id || e.ownerId === user.id);
    res.json({ exchanges });
  });

  app.post('/api/exchanges', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const offeredBookId = asString(req.body?.offeredBookId, 80);
    const requestedBookId = asString(req.body?.requestedBookId, 80);
    const note = asString(req.body?.note, 280);
    if (!offeredBookId || !requestedBookId) {
      res.status(400).json({ error: 'Select both the book you are offering and the book you want.' });
      return;
    }
    if (offeredBookId === requestedBookId) {
      res.status(400).json({ error: 'Offered and requested books must be different.' });
      return;
    }
    const db = getDb();
    const offered = db.books.find((b) => b.id === offeredBookId);
    const requested = db.books.find((b) => b.id === requestedBookId);
    if (!offered || !requested) {
      res.status(404).json({ error: 'One or both selected books could not be found.' });
      return;
    }
    if (offered.ownerId !== req.authUser!.id) {
      res.status(403).json({ error: 'You can only offer a book that you own or donated.' });
      return;
    }
    if (offered.availabilityStatus !== 'AVAILABLE' || requested.availabilityStatus !== 'AVAILABLE') {
      res.status(409).json({ error: 'Both books must be currently available for exchange.' });
      return;
    }
    if (!requested.availableForExchange) {
      res.status(409).json({ error: 'The requested book is not listed for exchange.' });
      return;
    }
    if (requested.ownerId === req.authUser!.id) {
      res.status(400).json({ error: 'You cannot request an exchange with yourself.' });
      return;
    }
    const exchange = {
      id: `exc-${crypto.randomUUID().slice(0, 10)}`,
      offeredBookId: offered.id,
      offeredBookTitle: offered.title,
      requestedBookId: requested.id,
      requestedBookTitle: requested.title,
      requesterId: req.authUser!.id,
      requesterName: req.authUser!.fullName,
      ownerId: requested.ownerId,
      ownerName: requested.ownerName,
      note,
      status: 'PENDING' as const,
      createdAt: new Date().toISOString(),
    };
    db.exchanges.unshift(exchange);
    addNotification(
      db,
      requested.ownerId,
      'New Exchange Request',
      `${req.authUser!.fullName} offered "${offered.title}" for your "${requested.title}".`
    );
    addActivityLog(
      db,
      req.authUser!,
      'EXCHANGE_REQUESTED',
      `Offered "${offered.title}" in exchange for "${requested.title}".`
    );
    saveDb(db);
    res.status(201).json({ exchange });
  });

  app.post('/api/exchanges/:id/respond', requireAuth, requireActive, (req: AuthedRequest, res) => {
    const db = getDb();
    const exchange = db.exchanges.find((e) => e.id === req.params.id);
    if (!exchange) {
      res.status(404).json({ error: 'Exchange request not found.' });
      return;
    }
    const user = req.authUser!;
    const isStaff = user.accountRole === 'TEACHER' || user.accountRole === 'ADMIN';
    const decision = asString(req.body?.decision, 20).toUpperCase();
    if (!['ACCEPTED', 'REJECTED', 'CANCELLED'].includes(decision)) {
      res.status(400).json({ error: 'Invalid exchange decision.' });
      return;
    }
    if (decision === 'CANCELLED') {
      if (exchange.requesterId !== user.id && !isStaff) {
        res.status(403).json({ error: 'Only the requester or staff can cancel this exchange.' });
        return;
      }
    } else if (exchange.ownerId !== user.id && !isStaff) {
      res.status(403).json({ error: 'Only the book owner or library staff can accept or reject this exchange.' });
      return;
    }
    if (exchange.status !== 'PENDING') {
      res.status(409).json({ error: 'This exchange has already been finalized.' });
      return;
    }
    exchange.status = decision as 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
    exchange.reviewedBy = user.id;
    exchange.updatedAt = new Date().toISOString();

    if (decision === 'ACCEPTED') {
      const offered = db.books.find((b) => b.id === exchange.offeredBookId);
      const requested = db.books.find((b) => b.id === exchange.requestedBookId);
      if (offered && requested) {
        const tempOwnerId = offered.ownerId;
        const tempOwnerName = offered.ownerName;
        offered.ownerId = requested.ownerId;
        offered.ownerName = requested.ownerName;
        requested.ownerId = tempOwnerId;
        requested.ownerName = tempOwnerName;
        offered.availableForExchange = false;
        requested.availableForExchange = false;
      }
    }

    addNotification(
      db,
      exchange.requesterId,
      `Exchange ${decision.charAt(0) + decision.slice(1).toLowerCase()}`,
      `Your exchange request for "${exchange.requestedBookTitle}" was ${decision.toLowerCase()}.`
    );
    addActivityLog(
      db,
      user,
      `EXCHANGE_${decision}`,
      `Exchange "${exchange.offeredBookTitle}" ↔ "${exchange.requestedBookTitle}" marked ${decision}.`
    );
    saveDb(db);
    res.json({ exchange });
  });

  // --- Notifications ---
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const notifications = db.notifications
      .filter((n) => n.userId === req.authUser!.id)
      .slice(0, 60);
    res.json({ notifications });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const notif = db.notifications.find((n) => n.id === req.params.id && n.userId === req.authUser!.id);
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    notif.isRead = true;
    saveDb(db);
    res.json({ notification: notif });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    for (const n of db.notifications) {
      if (n.userId === req.authUser!.id) n.isRead = true;
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // --- Teacher / Staff Operations ---
  app.get('/api/staff/overview', requireAuth, requireActive, requireRole('TEACHER', 'ADMIN'), (_req, res) => {
    const db = getDb();
    const nowIso = new Date().toISOString();
    res.json({
      summary: computeDashboardSummary(db),
      donations: db.donations,
      borrowRequests: db.borrowRequests.map((b) => ({ ...b, isOverdue: isBorrowOverdue(b, nowIso) })),
      returns: db.returns,
      exchanges: db.exchanges,
      books: db.books,
      students: db.users
        .filter((u) => u.accountRole === 'STUDENT' && !u.isDemoContributor)
        .map(toPublicUser),
    });
  });

  // --- Admin Operations ---
  app.get('/api/admin/overview', requireAuth, requireActive, requireRole('ADMIN'), (_req, res) => {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const categoryCounts: Record<string, number> = {};
    for (const b of db.books) {
      if (b.availabilityStatus !== 'REJECTED') {
        categoryCounts[b.category] = (categoryCounts[b.category] || 0) + 1;
      }
    }
    res.json({
      summary: computeDashboardSummary(db),
      users: db.users.filter((u) => !u.isDemoContributor).map(toPublicUser),
      books: db.books,
      donations: db.donations,
      borrowRequests: db.borrowRequests.map((b) => ({ ...b, isOverdue: isBorrowOverdue(b, nowIso) })),
      returns: db.returns,
      exchanges: db.exchanges,
      activityLogs: db.activityLogs,
      contactMessages: db.contactMessages,
      categoryCounts,
    });
  });

  app.post('/api/admin/users/:id/status', requireAuth, requireActive, requireRole('ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id && !u.isDemoContributor);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const nextStatus = asString(req.body?.status, 20).toUpperCase() as AccountStatus;
    if (!['ACTIVE', 'SUSPENDED', 'REJECTED', 'PENDING'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }
    const check = canModifyUserStatus(req.authUser, target, nextStatus);
    if (!check.allowed) {
      res.status(403).json({ error: check.message });
      return;
    }
    target.accountStatus = nextStatus;
    addNotification(
      db,
      target.id,
      'Account Status Updated',
      nextStatus === 'ACTIVE'
        ? 'Your account has been approved and activated.'
        : `Your account status has been changed to ${nextStatus}.`
    );
    addActivityLog(
      db,
      req.authUser!,
      `USER_STATUS_${nextStatus}`,
      `Updated ${target.fullName} (${target.email}) status to ${nextStatus}.`
    );
    saveDb(db);
    res.json({ user: toPublicUser(target) });
  });

  app.post('/api/admin/users/:id/role', requireAuth, requireActive, requireRole('ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params.id && !u.isDemoContributor);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const nextRole = asString(req.body?.role, 20).toUpperCase() as AccountRole;
    if (!['STUDENT', 'TEACHER', 'ADMIN'].includes(nextRole)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    const check = canModifyUserRole(req.authUser, target, nextRole);
    if (!check.allowed) {
      res.status(403).json({ error: check.message });
      return;
    }
    target.accountRole = nextRole;
    addNotification(
      db,
      target.id,
      'Permissions Updated',
      `Your account role has been updated to ${nextRole}.`
    );
    addActivityLog(
      db,
      req.authUser!,
      'USER_ROLE_UPDATED',
      `Changed ${target.fullName} (${target.email}) role to ${nextRole}.`
    );
    saveDb(db);
    res.json({ user: toPublicUser(target) });
  });

  app.delete('/api/admin/books/:id', requireAuth, requireActive, requireRole('ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.books.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    const book = db.books[idx];
    if (book.availabilityStatus === 'BORROWED') {
      res.status(409).json({ error: 'Cannot remove a book that is currently borrowed.' });
      return;
    }
    db.books.splice(idx, 1);
    addActivityLog(db, req.authUser!, 'BOOK_REMOVED', `Removed book "${book.title}" (${book.isbn}).`);
    saveDb(db);
    res.json({ ok: true });
  });

  // Catch unknown API routes cleanly
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite dev middleware vs production static assets
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(DIST_DIR);
  if (isProd) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Library Management server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
