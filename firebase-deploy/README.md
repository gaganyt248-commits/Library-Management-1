# Firebase Deployment & Security Guide — Library Management

Live Firebase provisioning was declined during app generation, so the running preview uses the built-in Express backend (`server.ts`) with `scrypt` password hashing, HMAC Bearer session tokens, server-side RBAC, and atomic per-book borrow locks (`data/library-db.json`).

Use the files in this folder when you are ready to deploy to your own Firebase project.

## 1. Prerequisites
- Install Firebase CLI: `npm install -g firebase-tools`
- Authenticate: `firebase login`
- Enable **Authentication (Email/Password)**, **Cloud Firestore**, **Firebase Storage**, and **Cloud Functions** in the Firebase Console.

## 2. Deploy Rules, Indexes, Functions & Hosting
```bash
cd firebase-deploy
npm --prefix functions install
firebase use <YOUR_FIREBASE_PROJECT_ID>
firebase deploy --only firestore:rules,firestore:indexes,storage,functions
npm --prefix .. run build
firebase deploy --only hosting
```

## 3. Create the First Admin Account Securely
1. Create the administrator user inside **Firebase Console -> Authentication -> Users**.
2. Run the trusted bootstrap script using Application Default Credentials (never commit service account keys):
```bash
export GOOGLE_APPLICATION_CREDENTIALS=/secure/path/service-account.json
export ADMIN_EMAIL="admin@yourcollege.edu"
export ADMIN_NAME="Chief Librarian"
node scripts/create-admin.js
```
3. Have the admin sign out and sign back in so the client receives the updated `role: "ADMIN"` custom claim.

## 4. Security Testing Checklist
Verify all 10 cases using the Firebase Emulator Suite (`firebase emulators:start`) and `@firebase/rules-unit-testing`:
1. Student tries reading/updating admin-only documents (`activityLogs`) -> DENIED.
2. Student attempts teacher workflow callables (`reviewDonation`, `approveBorrowRequest`) -> `permission-denied`.
3. Student tries updating their own `users/{uid}.accountRole` to `ADMIN` -> DENIED.
4. Pending teacher (`accountStatus == 'PENDING'`) invokes teacher callables -> `permission-denied`.
5. Active teacher invokes `adminUpdateAccount` on an `ADMIN` user -> `permission-denied`.
6. Unauthenticated request reads `borrowRequests`, `users`, or `donations` -> DENIED.
7. Suspended user attempts creating a `borrowRequest` or `donation` -> DENIED.
8. Two simultaneous `approveBorrowRequest` calls on the same `bookId` -> Firestore transaction commits the first and aborts the second.
9. Student or donating teacher attempts approving their own donation -> `permission-denied`.
10. Unauthenticated user or wrong-UID upload to `book-covers/{uid}/file.jpg` -> DENIED by `storage.rules`.
