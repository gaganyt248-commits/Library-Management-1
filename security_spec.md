# Firestore Security Specification — Library Management

## 1. Data Invariants
1. Users cannot self-assign `ADMIN` or active `TEACHER` roles during registration (only the verified bootstrap admin email `gaganfact248@gmail.com` may initialize an `ADMIN` document).
2. Users cannot modify their own `accountRole`, `accountStatus`, `email`, or `createdAt`.
3. Teachers cannot approve their own donations (`donorId != request.auth.uid`).
4. Donations always begin with `approvalStatus == 'PENDING'` and linked books with `availabilityStatus == 'PENDING_APPROVAL'`.
5. Borrow requests always begin with `status == 'PENDING'` targeting an `AVAILABLE` book and `studentId == request.auth.uid`.
6. Once a donation reaches `APPROVED`/`REJECTED`, a borrow request reaches `RETURNED`/`REJECTED`, or an exchange reaches `ACCEPTED`/`REJECTED`/`CANCELLED`, it is terminally locked.
7. `activityLogs` are append-only and readable strictly by admins.
8. `users` documents (containing email/IDs) are readable only by their owner, an admin, or an active teacher viewing student records.
9. All document IDs match `^[a-zA-Z0-9_\-]+$` and are bounded to 128 chars.
10. All string fields enforce explicit `.size()` bounds and server-validated `request.time` timestamps.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Student creating `/users/{uid}` with `accountRole: "ADMIN"` -> DENIED.
2. Unverified email spoofing `gaganfact248@gmail.com` with `email_verified: false` -> DENIED.
3. Student updating `/users/{uid}` with `accountRole: "TEACHER"` -> DENIED.
4. Student adding ghost field `{ isVerified: true }` on `/users/{uid}` -> DENIED.
5. Student reading another user's `/users/{otherUid}` -> DENIED.
6. Pending teacher approving a donation in `/donations/{id}` -> DENIED.
7. Active teacher approving their own donation -> DENIED.
8. Student creating `/borrowRequests/{id}` with `status: "APPROVED"` -> DENIED.
9. Student creating `/borrowRequests/{id}` for a `BORROWED` book -> DENIED.
10. Unauthenticated user listing `/borrowRequests` or `/activityLogs` -> DENIED.
11. Suspended user creating `/donations/{id}` or `/reviews/{id}` -> DENIED.
12. Invalid 1.5KB junk document ID in `/books/{junkId}` -> DENIED.
