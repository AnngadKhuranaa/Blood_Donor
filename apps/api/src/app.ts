import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { originCheck } from './middleware/originCheck.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createDonorRouter } from './modules/donors/donors.routes.js';
import { createAdminRouter } from './modules/hospitals/admin.routes.js';
import { createHospitalRouter } from './modules/hospitals/hospitals.routes.js';
import { createRequestRouter } from './modules/requests/requests.routes.js';
import { createResponseRouter } from './modules/responses/responses.routes.js';
import { healthRouter } from './routes/health.js';

/** Builds the Express app without listening, so tests can use it with Supertest. */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // In production we sit behind exactly one proxy (Azure Container Apps ingress). Trusting it makes
  // req.ip the real client IP, so rate limits are per user, not one shared bucket for everyone.
  if (env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(pinoHttp({ logger }));
  // credentials: true lets the browser send the auth cookies cross-origin (web :3001 -> api :4000).
  // Only works with explicit origins, never '*'.
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(originCheck(env.CORS_ORIGIN));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter());
  app.use('/api/donors', createDonorRouter());
  app.use('/api/hospitals', createHospitalRouter());
  app.use('/api/hospital', createDashboardRouter());
  app.use('/api/admin', createAdminRouter());
  app.use('/api', createRequestRouter());
  app.use('/api', createResponseRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
