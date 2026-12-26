const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();
const auth = admin.auth();

async function assertRole(request, allowedRoles) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const role = request.auth.token.role;
  const userSnap = await db.collection('users').doc(request.auth.uid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'User profile not found.');
  }
  const user = userSnap.data();
  if (user.accountStatus !== 'ACTIVE') {
    throw new HttpsError('permission-denied', 'Account is not active.');
  }
  if (!allowedRoles.includes(role)) {
    throw new HttpsError('permission-denied', 'Insufficient permissions.');
  }
  return { uid: request.auth.uid, user, role };
}

async function logAction(actorUid, action, description) {
  await db.collection('activityLogs').add({
    userId: actorUid,
    action,
    description,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });
}

// Trusted student registration: assigns STUDENT custom claim strictly on server
exports.registerStudentProfile = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { fullName, studentId } = request.data || {};
  if (!fullName || String(fullName).trim().length < 2 || !studentId || String(studentId).trim().length < 4) {
    throw new HttpsError('invalid-argument', 'Valid full name and student ID are required.');
  }
  const uid = request.auth.uid;
  await auth.setCustomUserClaims(uid, { role: 'STUDENT' });
  await db.collection('users').doc(uid).set({
    fullName: String(fullName).trim().slice(0, 120),
    email: request.auth.token.email || '',
    studentId: String(studentId).trim().toUpperCase().slice(0, 40),
    accountRole: 'STUDENT',
    accountStatus: 'ACTIVE',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await logAction(uid, 'STUDENT_REGISTERED', `Student profile created (${studentId}).`);
  return { ok: true, role: 'STUDENT', status: 'ACTIVE' };
});

// Trusted teacher request: always PENDING until admin approval
exports.submitTeacherRegistration = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { fullName, employeeId } = request.data || {};
  if (!fullName || String(fullName).trim().length < 2 || !employeeId || String(employeeId).trim().length < 3) {
    throw new HttpsError('invalid-argument', 'Valid full name and employee ID are required.');
  }
  const uid = request.auth.uid;
  await auth.setCustomUserClaims(uid, { role: 'TEACHER_PENDING' });
  await db.collection('users').doc(uid).set({
    fullName: String(fullName).trim().slice(0, 120),
    email: request.auth.token.email || '',
    employeeId: String(employeeId).trim().toUpperCase().slice(0, 40),
    accountRole: 'TEACHER',
    accountStatus: 'PENDING',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await logAction(uid, 'TEACHER_REQUESTED', `Teacher request submitted (${employeeId}).`);
  return { ok: true, role: 'TEACHER', status: 'PENDING' };
});

// Admin-only teacher approval / account status management
exports.adminUpdateAccount = onCall(async (request) => {
  const { uid: adminUid } = await assertRole(request, ['ADMIN']);
  const { targetUid, nextRole, nextStatus } = request.data || {};
  if (!targetUid) throw new HttpsError('invalid-argument', 'targetUid is required.');

  const targetRef = db.collection('users').doc(targetUid);
  const targetSnap = await targetRef.get();
  if (!targetSnap.exists) throw new HttpsError('not-found', 'Target user not found.');
  const target = targetSnap.data();

  if (target.accountRole === 'ADMIN' || nextRole === 'ADMIN') {
    throw new HttpsError('permission-denied', 'Admin role cannot be modified via this callable.');
  }

  const finalRole = nextRole || target.accountRole;
  const finalStatus = nextStatus || target.accountStatus;
  if (!['STUDENT', 'TEACHER'].includes(finalRole)) {
    throw new HttpsError('invalid-argument', 'Invalid target role.');
  }
  if (!['ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED'].includes(finalStatus)) {
    throw new HttpsError('invalid-argument', 'Invalid account status.');
  }

  await targetRef.update({ accountRole: finalRole, accountStatus: finalStatus });
  const claimRole = finalRole === 'TEACHER' && finalStatus === 'ACTIVE' ? 'TEACHER' : finalRole === 'TEACHER' ? 'TEACHER_PENDING' : 'STUDENT';
  await auth.setCustomUserClaims(targetUid, { role: claimRole });
  await logAction(adminUid, 'ADMIN_USER_UPDATE', `Set ${targetUid} to ${finalRole}/${finalStatus}.`);
  return { ok: true };
});

// Donation review (prevents self-approval)
exports.reviewDonation = onCall(async (request) => {
  const { uid: actorUid, role } = await assertRole(request, ['TEACHER', 'ADMIN']);
  const { donationId, decision, note } = request.data || {};
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'Decision must be APPROVED or REJECTED.');
  }
  await db.runTransaction(async (tx) => {
    const donRef = db.collection('donations').doc(donationId);
    const donSnap = await tx.get(donRef);
    if (!donSnap.exists) throw new HttpsError('not-found', 'Donation not found.');
    const don = donSnap.data();
    if (role === 'TEACHER' && don.donorId === actorUid) {
      throw new HttpsError('permission-denied', 'Teachers cannot approve their own donations.');
    }
    if (don.approvalStatus !== 'PENDING') {
      throw new HttpsError('failed-precondition', 'Donation already reviewed.');
    }
    tx.update(donRef, {
      approvalStatus: decision,
      reviewedBy: actorUid,
      reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
      reviewNote: String(note || '').slice(0, 300),
    });
    tx.update(db.collection('books').doc(don.bookId), {
      availabilityStatus: decision === 'APPROVED' ? 'AVAILABLE' : 'REJECTED',
    });
  });
  await logAction(actorUid, `DONATION_${decision}`, `Reviewed donation ${donationId}.`);
  return { ok: true };
});

// Atomic borrow request approval (prevents concurrent double-borrowing)
exports.approveBorrowRequest = onCall(async (request) => {
  const { uid: actorUid } = await assertRole(request, ['TEACHER', 'ADMIN']);
  const { requestId, decision } = request.data || {};
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'Decision must be APPROVED or REJECTED.');
  }
  await db.runTransaction(async (tx) => {
    const reqRef = db.collection('borrowRequests').doc(requestId);
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists) throw new HttpsError('not-found', 'Borrow request not found.');
    const brw = reqSnap.data();
    if (brw.status !== 'PENDING') {
      throw new HttpsError('failed-precondition', 'Request already processed.');
    }
    const bookRef = db.collection('books').doc(brw.bookId);
    const bookSnap = await tx.get(bookRef);
    if (!bookSnap.exists) throw new HttpsError('not-found', 'Book not found.');
    if (decision === 'APPROVED') {
      if (bookSnap.data().availabilityStatus !== 'AVAILABLE') {
        throw new HttpsError('aborted', 'Book is no longer available.');
      }
      const dueDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      tx.update(bookRef, { availabilityStatus: 'BORROWED' });
      tx.update(reqRef, {
        status: 'APPROVED',
        approvedBy: actorUid,
        approvedAt: admin.firestore.FieldValue.serverTimestamp(),
        dueDate: admin.firestore.Timestamp.fromDate(dueDate),
      });
    } else {
      tx.update(reqRef, {
        status: 'REJECTED',
        approvedBy: actorUid,
        approvedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });
  await logAction(actorUid, `BORROW_${decision}`, `Processed borrow request ${requestId}.`);
  return { ok: true };
});

// Physical book return confirmation
exports.confirmBookReturn = onCall(async (request) => {
  const { uid: actorUid } = await assertRole(request, ['TEACHER', 'ADMIN']);
  const { returnId } = request.data || {};
  await db.runTransaction(async (tx) => {
    const retRef = db.collection('returns').doc(returnId);
    const retSnap = await tx.get(retRef);
    if (!retSnap.exists || retSnap.data().returnStatus !== 'PENDING') {
      throw new HttpsError('failed-precondition', 'Return record is not pending.');
    }
    const ret = retSnap.data();
    tx.update(retRef, {
      returnStatus: 'CONFIRMED',
      confirmedBy: actorUid,
      returnedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.update(db.collection('borrowRequests').doc(ret.borrowRequestId), {
      status: 'RETURNED',
      returnedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.update(db.collection('books').doc(ret.bookId), {
      availabilityStatus: 'AVAILABLE',
    });
  });
  await logAction(actorUid, 'RETURN_CONFIRMED', `Confirmed return ${returnId}.`);
  return { ok: true };
});
