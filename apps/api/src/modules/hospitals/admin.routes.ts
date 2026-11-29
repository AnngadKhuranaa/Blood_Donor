import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { adminListQuerySchema, idParamSchema } from './hospitals.schemas.js';
import * as hospitals from './hospitals.service.js';

/** /api/admin — ADMIN only. */
export function createAdminRouter() {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN'));

  router.get('/hospitals', async (req, res) => {
    const { status } = adminListQuerySchema.parse(req.query);
    res.json({ hospitals: await hospitals.listHospitalsByStatus(status) });
  });

  router.post('/hospitals/:id/verify', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ hospital: await hospitals.setVerificationStatus(id, 'VERIFIED') });
  });

  router.post('/hospitals/:id/reject', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json({ hospital: await hospitals.setVerificationStatus(id, 'REJECTED') });
  });

  return router;
}
