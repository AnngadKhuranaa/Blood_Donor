import type { Role } from '../generated/prisma/enums.js';

export interface AuthUser {
  id: string;
  role: Role;
  hospitalId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: AuthUser;
    }
  }
}
