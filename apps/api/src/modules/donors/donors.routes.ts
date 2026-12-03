import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  availabilitySchema,
  fcmTokenSchema,
  locationSchema,
  upsertProfileSchema,
} from './donors.schemas.js';
import { listDonorAlerts } from '../requests/requests.service.js';
import * as donorHome from './donorHome.service.js';
import * as donors from './donors.service.js';

/** /api/donors — every route acts on the logged-in donor's own profile ("me"). */
export function createDonorRouter() {
  const router = Router();
  router.use(requireAuth, requireRole('DONOR'));

  // requireAuth guarantees req.user in every handler below.

  router.get('/me', async (req, res) => {
    res.json({ profile: await donors.getProfile(req.user!.id) });
  });

  router.put('/me', async (req, res) => {
    const input = upsertProfileSchema.parse(req.body);
    res.json({ profile: await donors.upsertProfile(req.user!.id, input) });
  });

  router.put('/me/location', async (req, res) => {
    const point = locationSchema.parse(req.body);
    res.json({ profile: await donors.setLocation(req.user!.id, point) });
  });

  router.put('/me/availability', async (req, res) => {
    const { isAvailable } = availabilitySchema.parse(req.body);
    res.json({ profile: await donors.setAvailability(req.user!.id, isAvailable) });
  });

  router.put('/me/fcm-token', async (req, res) => {
    const { token } = fcmTokenSchema.parse(req.body);
    await donors.setFcmToken(req.user!.id, token);
    res.status(204).end();
  });

  router.get('/me/alerts', async (req, res) => {
    res.json({ alerts: await listDonorAlerts(req.user!) });
  });

  router.get('/me/donations', async (req, res) => {
    res.json({ donations: await donors.listDonations(req.user!.id) });
  });

  // Home screen: open requests nearby this donor could help with, and their impact + activity.
  router.get('/me/nearby', async (req, res) => {
    res.json({ nearby: await donorHome.getNearbyNeed(req.user!.id) });
  });

  router.get('/me/stats', async (req, res) => {
    res.json({ stats: await donorHome.getDonorStats(req.user!.id) });
  });

  return router;
}
