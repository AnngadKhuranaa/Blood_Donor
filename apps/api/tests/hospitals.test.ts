import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { RATE_LIMITS } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { createHospital, loginAs } from './helpers.js';

const AMBALA = { lat: 30.3782, lng: 76.7767 };
const PANCHKULA = { lat: 30.6942, lng: 76.8606 };
const CHANDIGARH = { lat: 30.7333, lng: 76.7794 };

const registration = {
  name: 'Sunrise Hospital',
  address: '12 Mall Road, Ambala Cantt',
  city: 'Ambala',
  phone: '+91 171 2600000',
  licenseNumber: 'hr-amb-0042',
  location: AMBALA,
};

describe('POST /api/hospitals (registration)', () => {
  it('creates a PENDING hospital with its location', async () => {
    const res = await request(createApp()).post('/api/hospitals').send(registration);
    expect(res.status).toBe(201);
    expect(res.body.hospital).toMatchObject({
      name: 'Sunrise Hospital',
      verificationStatus: 'PENDING',
      licenseNumber: 'HR-AMB-0042', // normalised
    });

    const [row] = await prisma.$queryRaw<{ lat: number }[]>`
      SELECT ST_Y("location"::geometry) AS lat FROM "Hospital" WHERE "id" = ${res.body.hospital.id}::uuid
    `;
    expect(row?.lat).toBeCloseTo(AMBALA.lat, 5);
  });

  it('ignores a client-supplied verificationStatus', async () => {
    const res = await request(createApp())
      .post('/api/hospitals')
      .send({ ...registration, verificationStatus: 'VERIFIED' });
    expect(res.body.hospital.verificationStatus).toBe('PENDING');
  });

  it('409 on a duplicate license number (case-insensitive) and leaves no partial row', async () => {
    const app = createApp();
    await request(app).post('/api/hospitals').send(registration).expect(201);
    const res = await request(app)
      .post('/api/hospitals')
      .send({ ...registration, licenseNumber: 'HR-AMB-0042' });
    expect(res.status).toBe(409);
    expect(await prisma.hospital.count()).toBe(1);
  });

  it('requires a location', async () => {
    const res = await request(createApp())
      .post('/api/hospitals')
      .send({ ...registration, location: undefined });
    expect(res.status).toBe(400);
  });

  it(`rate limits after ${RATE_LIMITS.HOSPITAL_REGISTER.MAX} registrations`, async () => {
    const app = createApp();
    for (let i = 0; i < RATE_LIMITS.HOSPITAL_REGISTER.MAX; i++) {
      await request(app)
        .post('/api/hospitals')
        .send({ ...registration, licenseNumber: `LIC-${i}` })
        .expect(201);
    }
    const res = await request(app).post('/api/hospitals').send({ ...registration, licenseNumber: 'LIC-X' });
    expect(res.status).toBe(429);
  });
});

describe('GET /api/hospitals', () => {
  it('lists only VERIFIED hospitals, nearest first, with distance', async () => {
    await createHospital({ name: 'Chandigarh GMCH', location: CHANDIGARH });
    await createHospital({ name: 'Ambala Civil', location: AMBALA });
    await createHospital({ name: 'Panchkula Civil', location: PANCHKULA });
    await createHospital({ name: 'Pending One', status: 'PENDING', location: AMBALA });
    await createHospital({ name: 'Rejected One', status: 'REJECTED', location: AMBALA });

    const res = await request(createApp())
      .get('/api/hospitals')
      .query({ verified: 'true', near: `${AMBALA.lat},${AMBALA.lng}` });

    expect(res.status).toBe(200);
    const names = res.body.hospitals.map((h: { name: string }) => h.name);
    expect(names).toEqual(['Ambala Civil', 'Panchkula Civil', 'Chandigarh GMCH']);

    const [ambala, panchkula, chandigarh] = res.body.hospitals;
    expect(ambala.distanceKm).toBe(0);
    expect(panchkula.distanceKm).toBeGreaterThan(30);
    expect(chandigarh.distanceKm).toBeGreaterThan(panchkula.distanceKm);
    expect(chandigarh.distanceKm).toBeLessThan(45);
    expect(ambala).not.toHaveProperty('licenseNumber');
    expect(ambala.lat).toBeCloseTo(AMBALA.lat, 5);
  });

  it('without near: alphabetical, distanceKm null', async () => {
    await createHospital({ name: 'Zeta', location: AMBALA });
    await createHospital({ name: 'Alpha', location: CHANDIGARH });
    const res = await request(createApp()).get('/api/hospitals');
    expect(res.body.hospitals.map((h: { name: string }) => h.name)).toEqual(['Alpha', 'Zeta']);
    expect(res.body.hospitals[0].distanceKm).toBeNull();
  });

  it('respects limit', async () => {
    await createHospital({ name: 'A', location: AMBALA });
    await createHospital({ name: 'B', location: PANCHKULA });
    const res = await request(createApp()).get('/api/hospitals').query({ near: '30.3782,76.7767', limit: 1 });
    expect(res.body.hospitals).toHaveLength(1);
  });

  it.each(['abc', '30.1', '30,', '95,76', '30,76,1'])('400 for bad near=%s', async (near) => {
    const res = await request(createApp()).get('/api/hospitals').query({ near });
    expect(res.status).toBe(400);
  });

  it('400 for verified=false (unverified hospitals are never public)', async () => {
    const res = await request(createApp()).get('/api/hospitals').query({ verified: 'false' });
    expect(res.status).toBe(400);
  });
});

describe('admin verification', () => {
  it('only ADMIN can use /admin routes', async () => {
    const app = createApp();
    const hospital = await createHospital({ status: 'PENDING' });
    expect((await request(app).get('/api/admin/hospitals')).status).toBe(401);
    const { agent: staff } = await loginAs(app, 'HOSPITAL_STAFF');
    expect((await staff.post(`/api/admin/hospitals/${hospital.id}/verify`)).status).toBe(403);
  });

  it('lists PENDING by default; verify makes the hospital public', async () => {
    const app = createApp();
    const { agent: admin } = await loginAs(app, 'ADMIN');
    const pending = await createHospital({ name: 'New Hospital', status: 'PENDING', location: AMBALA });
    await createHospital({ name: 'Already Verified', location: AMBALA });

    const list = await admin.get('/api/admin/hospitals');
    expect(list.body.hospitals.map((h: { name: string }) => h.name)).toEqual(['New Hospital']);
    expect(list.body.hospitals[0]).toHaveProperty('licenseNumber');

    const res = await admin.post(`/api/admin/hospitals/${pending.id}/verify`);
    expect(res.status).toBe(200);
    expect(res.body.hospital.verificationStatus).toBe('VERIFIED');

    const pub = await request(app).get('/api/hospitals');
    expect(pub.body.hospitals.map((h: { name: string }) => h.name)).toContain('New Hospital');
  });

  it('filters by status', async () => {
    const { agent: admin } = await loginAs(createApp(), 'ADMIN');
    await createHospital({ name: 'R', status: 'REJECTED' });
    await createHospital({ name: 'P', status: 'PENDING' });
    const res = await admin.get('/api/admin/hospitals').query({ status: 'REJECTED' });
    expect(res.body.hospitals.map((h: { name: string }) => h.name)).toEqual(['R']);
  });

  it('reject: PENDING -> REJECTED; a rejected hospital can later be verified', async () => {
    const { agent: admin } = await loginAs(createApp(), 'ADMIN');
    const h = await createHospital({ status: 'PENDING' });

    const rej = await admin.post(`/api/admin/hospitals/${h.id}/reject`);
    expect(rej.body.hospital.verificationStatus).toBe('REJECTED');

    const ver = await admin.post(`/api/admin/hospitals/${h.id}/verify`);
    expect(ver.body.hospital.verificationStatus).toBe('VERIFIED');
  });

  it('409 on illegal transitions (verify twice, reject a verified hospital)', async () => {
    const { agent: admin } = await loginAs(createApp(), 'ADMIN');
    const h = await createHospital({ status: 'VERIFIED' });
    expect((await admin.post(`/api/admin/hospitals/${h.id}/verify`)).status).toBe(409);
    expect((await admin.post(`/api/admin/hospitals/${h.id}/reject`)).status).toBe(409);
  });

  it('two admins verifying at once: exactly one succeeds', async () => {
    const app = createApp();
    const { agent: a1 } = await loginAs(app, 'ADMIN');
    const { agent: a2 } = await loginAs(app, 'ADMIN');
    const h = await createHospital({ status: 'PENDING' });
    const results = await Promise.all([
      a1.post(`/api/admin/hospitals/${h.id}/verify`),
      a2.post(`/api/admin/hospitals/${h.id}/verify`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('404 for an unknown id, 400 for a malformed id', async () => {
    const { agent: admin } = await loginAs(createApp(), 'ADMIN');
    expect((await admin.post('/api/admin/hospitals/00000000-0000-4000-8000-000000000000/verify')).status).toBe(404);
    expect((await admin.post('/api/admin/hospitals/not-a-uuid/verify')).status).toBe(400);
  });
});
