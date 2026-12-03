/**
 * Business rules from SPEC.md section 7.
 * Single source of truth for matching / eligibility / accept constants.
 * Eligibility numbers should be re-checked against current NBTC guidelines.
 */

export const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

/** Recipient group -> donor groups whose red cells it can receive. */
export const COMPATIBLE_DONORS: Readonly<Record<BloodGroup, readonly BloodGroup[]>> = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': BLOOD_GROUPS,
};

export const ELIGIBILITY = {
  MIN_AGE_YEARS: 18,
  MAX_AGE_YEARS: 65,
  MIN_WEIGHT_KG: 45,
  /** Minimum days since last donation, by sex. */
  MIN_INTERVAL_DAYS: {
    MALE: 90,
    FEMALE: 120,
  },
  /**
   * Do not alert the same donor more than once in this window. Local testing can shorten it with
   * ALERT_COOLDOWN_MINUTES (ignored in production); read it via alertCooldownMinutes in config/devOverrides.ts.
   */
  ALERT_COOLDOWN_MINUTES: 360,
} as const;

export type Urgency = 'CRITICAL' | 'HIGH' | 'NORMAL';

export const MATCHING = {
  /** Radius ladder in km; matching starts at index 0 and expands. */
  RADIUS_LADDER_KM: [5, 10, 20, 35] as const,
  /** Minutes between radius expansions, by urgency. */
  EXPANSION_INTERVAL_MINUTES: {
    CRITICAL: 5,
    HIGH: 10,
    NORMAL: 10,
  } satisfies Record<Urgency, number>,
  /** Donors notified per expansion step = BATCH_SIZE_PER_UNIT × unitsNeeded. */
  BATCH_SIZE_PER_UNIT: 25,
} as const;

export const QUEUES = {
  NOTIFY: {
    /** Total tries per notification job (first try + retries). */
    ATTEMPTS: 5,
    /** Exponential backoff base: 15s, 30s, 60s, 120s. */
    BACKOFF_MS: 15_000,
    CONCURRENCY: 10,
  },
  /** How often the expire-requests job checks for requests past neededBy. */
  EXPIRE_EVERY_MS: 60_000,
} as const;

export const ACCEPTANCE = {
  /** Accept up to unitsNeeded + BUFFER donors (covers no-shows). */
  BUFFER: 1,
} as const;

export const REQUESTS = {
  MAX_UNITS: 10,
  /** neededBy must be within this many days from now. */
  MAX_NEEDED_BY_DAYS: 7,
} as const;

/** Hospital console dashboard (GET /hospital/overview, /hospital/donor-density). */
export const DASHBOARD = {
  /** "Eligible donors nearby" and the per-group availability bars count within this radius. */
  NEARBY_RADIUS_KM: 10,
  /** Rolling window for the median-time-to-first-accept and fulfilment-rate KPIs. */
  KPI_WINDOW_DAYS: 7,
  /** Density heatmap covers the whole radius ladder. */
  DENSITY_RADIUS_KM: 35,
  /**
   * Heatmap grid cell size in degrees (~3.3 km N-S, ~2.9 km E-W around 30°N). The grid is fixed
   * worldwide (snapped to multiples of this from 0,0), so cells never depend on the viewer.
   * Coarse on purpose: finer cells leave most donors in cells below the minimum (suppressed).
   */
  DENSITY_CELL_DEG: 0.03,
  /** Cells with fewer donors are not returned at all, so a cell can never point at one home. */
  DENSITY_MIN_DONORS_PER_CELL: 3,
} as const;

/** Donor home screen (GET /donors/me/nearby, /donors/me/stats). */
export const DONOR_HOME = {
  /** "Nearby need" looks as far as any request's search can reach: the top of the radius ladder. */
  NEARBY_NEED_RADIUS_KM: Math.max(...MATCHING.RADIUS_LADDER_KM),
  /**
   * "Your donations could help up to N people": a whole-blood unit is commonly split into red
   * cells, plasma and platelets. Shown to donors as an estimate, never as a fact.
   */
  PEOPLE_HELPED_PER_DONATION: 3,
  MILESTONES: [1, 5, 10] as const,
  RECENT_ACTIVITY_LIMIT: 8,
} as const;

export const RATE_LIMITS = {
  /** Per IP. */
  LOGIN: { WINDOW_MS: 15 * 60 * 1000, MAX: 10 },
  /** Per IP. */
  REGISTER: { WINDOW_MS: 60 * 60 * 1000, MAX: 5 },
  /** Per IP. Public endpoint, so keep it tight. */
  HOSPITAL_REGISTER: { WINDOW_MS: 60 * 60 * 1000, MAX: 3 },
  /** Per user (not IP): staff on one hospital network share an IP. */
  REQUEST_CREATE: { WINDOW_MS: 60 * 60 * 1000, MAX: 10 },
} as const;
