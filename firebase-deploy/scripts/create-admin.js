/**
 * Secure Initial Admin Bootstrap Script (Run ONLY on a trusted server/terminal)
 * Usage:
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json
 *   export ADMIN_EMAIL="admin@yourcollege.edu"
 *   export ADMIN_NAME="Head Administrator"
 *   node scripts/create-admin.js
 */
const admin = require('firebase-admin');

if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_NAME) {
  console.error('Set ADMIN_EMAIL and ADMIN_NAME environment variables before running.');
  process.exit(1);
}

admin.initializeApp();

async function main() {
  const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
  const displayName = process.env.ADMIN_NAME.trim();
  const user = await admin.auth().getUserByEmail(email);

  await admin.auth().setCustomUserClaims(user.uid, { role: 'ADMIN' });
  await admin.firestore().collection('users').doc(user.uid).set(
    {
      fullName: displayName,
      email,
      employeeId: 'ADM-001',
      accountRole: 'ADMIN',
      accountStatus: 'ACTIVE',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await admin.firestore().collection('activityLogs').add({
    userId: user.uid,
    action: 'ADMIN_BOOTSTRAPPED',
    description: `Admin custom claims assigned to ${email} via Admin SDK script.`,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
  });

  console.log(`Assigned ADMIN custom claims to ${email} (uid: ${user.uid}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
