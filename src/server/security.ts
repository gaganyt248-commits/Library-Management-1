import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AccountRole } from '../shared/types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export interface SessionPayload {
  uid: string;
  role: AccountRole;
  iat: number;
  exp: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionToken(uid: string, role: AccountRole): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid,
    role,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.uid || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

const bookLocks = new Map<string, Promise<unknown>>();

export async function withBookLock<T>(bookId: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = bookLocks.get(bookId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  bookLocks.set(bookId, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (bookLocks.get(bookId) === next) {
      bookLocks.delete(bookId);
    }
  }
}

export function saveValidatedImageUpload(
  dataUrl: string,
  uploadsDir: string
): { ok: true; publicUrl: string } | { ok: false; error: string } {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    return { ok: false, error: 'Only PNG, JPEG, or WebP image files are allowed.' };
  }
  const mime = match[1];
  const base64 = match[2];
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    return { ok: false, error: 'Cover image must be under 2 MB.' };
  }

  let ext = '.jpg';
  if (mime === 'image/png') {
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    if (!isPng) return { ok: false, error: 'Invalid PNG image content.' };
    ext = '.png';
  } else if (mime === 'image/jpeg') {
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isJpeg) return { ok: false, error: 'Invalid JPEG image content.' };
    ext = '.jpg';
  } else if (mime === 'image/webp') {
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isWebp) return { ok: false, error: 'Invalid WebP image content.' };
    ext = '.webp';
  }

  fs.mkdirSync(uploadsDir, { recursive: true });
  const fileName = `${crypto.randomUUID()}${ext}`;
  const resolvedBase = path.resolve(uploadsDir);
  const resolvedTarget = path.resolve(uploadsDir, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return { ok: false, error: 'Invalid upload destination.' };
  }
  fs.writeFileSync(resolvedTarget, buffer);
  return { ok: true, publicUrl: `/uploads/${fileName}` };
}
