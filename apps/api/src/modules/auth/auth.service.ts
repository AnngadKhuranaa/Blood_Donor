import bcrypt from 'bcryptjs';
import { env } from '../../config/env.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../types/express.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from './tokens.js';

/** Fields safe to return to the client. */
const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  hospitalId: true,
  createdAt: true,
} as const satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

interface Session {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

// Compared against when the email doesn't exist, so login takes the same time either way
// (prevents discovering registered emails via response timing).
const DUMMY_HASH = bcrypt.hashSync('pulse-dummy-password', env.BCRYPT_ROUNDS);

function issueSession(user: PublicUser, tokenVersion: number): Session {
  const authUser: AuthUser = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  return {
    user,
    accessToken: signAccessToken(authUser),
    refreshToken: signRefreshToken(user.id, tokenVersion),
  };
}

export async function register(input: RegisterInput): Promise<Session> {
  if (input.hospitalId) {
    const hospital = await prisma.hospital.findUnique({
      where: { id: input.hospitalId },
      select: { id: true },
    });
    if (!hospital) throw AppError.badRequest('Hospital not found');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  try {
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash,
        role: input.role,
        hospitalId: input.hospitalId ?? null,
      },
      select: { ...publicUserSelect, tokenVersion: true },
    });
    const { tokenVersion, ...publicUser } = user;
    return issueSession(publicUser, tokenVersion);
  } catch (err) {
    // Unique violation on email (also covers two concurrent sign-ups with the same email).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw AppError.conflict('Email is already registered');
    }
    throw err;
  }
}

export async function login(input: LoginInput): Promise<Session> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    select: { ...publicUserSelect, passwordHash: true, tokenVersion: true },
  });

  const ok = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw AppError.unauthorized('Invalid email or password');

  const { passwordHash: _hash, tokenVersion, ...publicUser } = user;
  return issueSession(publicUser, tokenVersion);
}

/** Rotates both tokens. Fails if the refresh token was revoked by logout. */
export async function refresh(refreshToken: string | undefined): Promise<Session> {
  const payload = refreshToken ? verifyRefreshToken(refreshToken) : null;
  if (!payload) throw AppError.unauthorized('Invalid refresh token');

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { ...publicUserSelect, tokenVersion: true },
  });
  if (!user || user.tokenVersion !== payload.tokenVersion) {
    throw AppError.unauthorized('Session expired, please log in again');
  }

  const { tokenVersion, ...publicUser } = user;
  return issueSession(publicUser, tokenVersion);
}

/** Revokes all of the user's refresh tokens. Idempotent; never throws for a bad token. */
export async function logout(refreshToken: string | undefined): Promise<void> {
  const payload = refreshToken ? verifyRefreshToken(refreshToken) : null;
  if (!payload) return;
  await prisma.user.updateMany({
    where: { id: payload.userId, tokenVersion: payload.tokenVersion },
    data: { tokenVersion: { increment: 1 } },
  });
}

/** The current user; staff also get their hospital (console header, verification banner). */
export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...publicUserSelect,
      hospital: { select: { id: true, name: true, city: true, verificationStatus: true } },
    },
  });
  if (!user) throw AppError.unauthorized('User no longer exists');
  return user;
}
