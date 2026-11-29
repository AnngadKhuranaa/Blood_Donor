import { Router } from 'express';
import { z } from 'zod';
import { STAFF_SETTABLE } from '../../domain/responseStatus.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import * as responses from './responses.service.js';

const idParam = z.object({ id: z.uuid() });
const statusBody = z.object({ status: z.enum(STAFF_SETTABLE) });

/**
 * Mounted at /api (paths from SPEC section 8 span /requests and /responses).
 * Per-route middleware so unmatched /api paths still 404. requireAuth guarantees req.user.
 */
export function createResponseRouter() {
  const router = Router();
  const donor = [requireAuth, requireRole('DONOR')];

  router.post('/requests/:id/accept', ...donor, async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json({ request: await responses.acceptRequest(req.user!, id) });
  });

  router.post('/requests/:id/decline', ...donor, async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json({ response: await responses.declineRequest(req.user!, id) });
  });

  router.post('/responses/:id/status', requireAuth, requireRole('HOSPITAL_STAFF'), async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { status } = statusBody.parse(req.body);
    res.json(await responses.setResponseStatus(req.user!, id, status));
  });

  return router;
}
