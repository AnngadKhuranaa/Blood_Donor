import { Router } from 'express';
import { RATE_LIMITS } from '../../config/rules.js';
import { limiter } from '../../middleware/rateLimit.js';
import { listHospitalsQuerySchema, registerHospitalSchema } from './hospitals.schemas.js';
import * as hospitals from './hospitals.service.js';

/**
 * /api/hospitals — public. Registration has to be open: HOSPITAL_STAFF sign-up needs a
 * hospitalId to exist first. Nothing here is trusted until an admin verifies it.
 */
export function createHospitalRouter() {
  const router = Router();
  const registerLimiter = limiter(
    RATE_LIMITS.HOSPITAL_REGISTER.WINDOW_MS,
    RATE_LIMITS.HOSPITAL_REGISTER.MAX,
  );

  router.post('/', registerLimiter, async (req, res) => {
    const input = registerHospitalSchema.parse(req.body);
    res.status(201).json({ hospital: await hospitals.registerHospital(input) });
  });

  router.get('/', async (req, res) => {
    const query = listHospitalsQuerySchema.parse(req.query);
    res.json({ hospitals: await hospitals.listVerifiedHospitals(query) });
  });

  return router;
}
