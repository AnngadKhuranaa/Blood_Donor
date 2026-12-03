import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import * as dashboard from './dashboard.service.js';

/**
 * /api/hospital/* dashboard aggregates for HOSPITAL_STAFF. Scoped to the staff member's own
 * hospital via the token, so there is no input to validate. Per-route middleware (no
 * router.use) so /api/hospital/requests, served by the request router, is untouched.
 */
export function createDashboardRouter() {
  const router = Router();
  const staff = [requireAuth, requireRole('HOSPITAL_STAFF')];

  router.get('/overview', ...staff, async (req, res) => {
    res.json({ overview: await dashboard.getOverview(req.user!) });
  });

  router.get('/donor-density', ...staff, async (req, res) => {
    res.json({ density: await dashboard.getDonorDensity(req.user!) });
  });

  return router;
}
