import { Router } from 'express';
import { RATE_LIMITS } from '../../config/rules.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { limiter } from '../../middleware/rateLimit.js';
import {
  createRequestSchema,
  hospitalRequestsQuerySchema,
  rejectRequestSchema,
  requestIdParamSchema,
} from './requests.schemas.js';
import * as requests from './requests.service.js';

/**
 * Mounted at /api because the spec splits these across /requests, /hospital/requests and
 * /family/requests. Middleware is per route (no router.use) so unmatched /api paths still 404.
 * requireAuth guarantees req.user in every handler.
 */
export function createRequestRouter() {
  const router = Router();
  const createLimiter = limiter(RATE_LIMITS.REQUEST_CREATE.WINDOW_MS, RATE_LIMITS.REQUEST_CREATE.MAX, {
    perUser: true,
  });
  const staff = [requireAuth, requireRole('HOSPITAL_STAFF')];

  router.post(
    '/requests',
    requireAuth,
    requireRole('HOSPITAL_STAFF', 'FAMILY'),
    createLimiter,
    async (req, res) => {
      const input = createRequestSchema.parse(req.body);
      res.status(201).json({ request: await requests.createRequest(req.user!, input) });
    },
  );

  router.get('/requests/:id', requireAuth, async (req, res) => {
    const { id } = requestIdParamSchema.parse(req.params);
    res.json({ request: await requests.getRequest(req.user!, id) });
  });

  router.post('/requests/:id/confirm', ...staff, async (req, res) => {
    const { id } = requestIdParamSchema.parse(req.params);
    res.json({ request: await requests.confirmRequest(req.user!, id) });
  });

  router.post('/requests/:id/reject', ...staff, async (req, res) => {
    const { id } = requestIdParamSchema.parse(req.params);
    const { reason } = rejectRequestSchema.parse(req.body);
    res.json({ request: await requests.rejectRequest(req.user!, id, reason) });
  });

  router.post(
    '/requests/:id/cancel',
    requireAuth,
    requireRole('HOSPITAL_STAFF', 'FAMILY'),
    async (req, res) => {
      const { id } = requestIdParamSchema.parse(req.params);
      res.json({ request: await requests.cancelRequest(req.user!, id) });
    },
  );

  router.get('/hospital/requests', ...staff, async (req, res) => {
    const { status } = hospitalRequestsQuerySchema.parse(req.query);
    res.json({ requests: await requests.listHospitalRequests(req.user!, status) });
  });

  router.get('/family/requests', requireAuth, requireRole('FAMILY'), async (req, res) => {
    res.json({ requests: await requests.listFamilyRequests(req.user!) });
  });

  return router;
}
