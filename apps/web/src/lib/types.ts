/*
 * Response shapes of the Pulse API (apps/api). Kept by hand: the two apps are separate packages
 * and the API types come from Prisma-generated code we don't want in the browser bundle.
 * JSON turns Dates into ISO strings, so dates are `string` here.
 */

export const BLOOD_GROUPS = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export type Role = "DONOR" | "HOSPITAL_STAFF" | "FAMILY" | "ADMIN";
export type Sex = "MALE" | "FEMALE";
export type Urgency = "CRITICAL" | "HIGH" | "NORMAL";
export type RequestStatus = "PENDING_VERIFICATION" | "OPEN" | "FULFILLED" | "CANCELLED" | "EXPIRED" | "REJECTED";
export type ResponseStatus =
  | "NOTIFIED"
  | "ACCEPTED"
  | "DECLINED"
  | "ARRIVED"
  | "DONATED"
  | "NO_SHOW"
  | "CANCELLED_BY_SYSTEM";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  hospitalId: string | null;
}

export type IneligibilityReason =
  | "UNDER_MIN_AGE"
  | "OVER_MAX_AGE"
  | "UNDER_MIN_WEIGHT"
  | "DONATION_INTERVAL"
  | "UNAVAILABLE";

export interface DonorProfile {
  bloodGroup: BloodGroup;
  sex: Sex;
  dateOfBirth: string; // YYYY-MM-DD
  weightKg: number;
  city: string;
  location: LatLng | null;
  lastDonationAt: string | null;
  isAvailable: boolean;
  pushEnabled: boolean;
  eligibility: {
    eligible: boolean;
    eligibleAgainOn: string | null; // YYYY-MM-DD (UTC day)
    reasons: IneligibilityReason[];
  };
}

export interface DonorProfileInput {
  bloodGroup: BloodGroup;
  sex: Sex;
  dateOfBirth: string;
  weightKg: number;
  city: string;
  location?: LatLng;
}

/** Hospital as a donor sees it: contact details only once they have accepted. */
export interface DonorHospital {
  id: string;
  name: string;
  city: string;
  address?: string;
  phone?: string;
  lat?: number | null;
  lng?: number | null;
}

/** GET /requests/:id and GET /donors/me/alerts, for a donor. */
export interface DonorRequest {
  id: string;
  status: RequestStatus;
  bloodGroup: BloodGroup;
  unitsNeeded: number;
  urgency: Urgency;
  neededBy: string;
  distanceKm: number | null;
  myResponse: { id: string; status: ResponseStatus };
  hospital: DonorHospital;
  notes?: string | null;
}

/** GET /donors/me/nearby: open requests within reach this donor could help with. */
export interface DonorNearby {
  radiusKm: number;
  hasLocation: boolean;
  count: number;
  /** Most urgent first. */
  top: {
    id: string;
    bloodGroup: BloodGroup;
    urgency: Urgency;
    unitsNeeded: number;
    confirmed: number;
    neededBy: string;
    distanceKm: number;
    hospital: { name: string; city: string };
    /** Has a live alert for it: the alert screen (and Accept) is open to this donor. */
    alerted: boolean;
  } | null;
}

export type DonorActivityKind = "ALERTED" | "ACCEPTED" | "DECLINED" | "ARRIVED" | "DONATED" | "NO_SHOW" | "COVERED";

/** GET /donors/me/stats */
export interface DonorStats {
  totalDonations: number;
  firstDonationAt: string | null;
  lastDonationAt: string | null;
  peoplePerDonation: number;
  peopleHelpedEstimate: number;
  milestones: { count: number; reachedAt: string | null }[];
  activity: {
    key: string;
    at: string;
    kind: DonorActivityKind;
    requestId: string | null;
    bloodGroup: BloodGroup | null;
    hospitalName: string;
  }[];
}

export interface Donation {
  id: string;
  donatedAt: string;
  requestId: string | null;
  hospital: { id: string; name: string; city: string };
}

export type VerificationStatus = "PENDING" | "VERIFIED" | "REJECTED";
export type RequestSource = "HOSPITAL" | "FAMILY";

/** GET /auth/me: staff also get their hospital. */
export interface Me extends User {
  hospital: { id: string; name: string; city: string; verificationStatus: VerificationStatus } | null;
}

/** Counts only, never identities: safe for family users and broadcasts. */
export interface RequestProgress {
  notified: number;
  accepted: number;
  arrived: number;
  donated: number;
  declined: number;
  noShow: number;
  cancelled: number;
  /** accepted + arrived + donated */
  confirmed: number;
  unitsNeeded: number;
  /** unitsNeeded + buffer: the most donors that can confirm. */
  cap: number;
}

/** Socket `request:update` payload (hospital room and request:{id} room). */
export interface RequestSummary {
  id: string;
  hospitalId: string;
  status: RequestStatus;
  urgency: Urgency;
  unitsNeeded: number;
  currentRadiusKm: number;
  needsEscalation: boolean;
  updatedAt: string;
  progress: RequestProgress;
}

/** A request as staff, admin and family see it (lists and detail). */
export interface BloodRequestView {
  id: string;
  hospitalId: string;
  createdById: string;
  source: RequestSource;
  patientInitials: string;
  bloodGroup: BloodGroup;
  unitsNeeded: number;
  urgency: Urgency;
  status: RequestStatus;
  currentRadiusKm: number;
  needsEscalation: boolean;
  neededBy: string;
  notes: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  hospital: { id: string; name: string; address: string; city: string; phone: string; location?: LatLng | null };
  /** Staff/admin only: who raised it, so staff can phone a family to verify. */
  createdBy?: { id: string; name: string; phone: string };
  progress: RequestProgress;
}

/** A donor who accepted: the only donors the hospital can identify. */
export interface CommittedDonor {
  responseId: string;
  donorId: string;
  name: string;
  phone: string;
  bloodGroup: BloodGroup;
  status: ResponseStatus;
  respondedAt: string | null;
  /** Rounded to ~100 m. */
  location: LatLng | null;
  distanceKm: number | null;
}

export type ActivityType =
  | "CREATED"
  | "ALERTED"
  | "ACCEPTED"
  | "DECLINED"
  | "ARRIVED"
  | "NO_SHOW"
  | "DONATED"
  | "RELEASED"
  | "CLOSED";

export interface ActivityEvent {
  at: string;
  type: ActivityType;
  count?: number;
  donorName?: string;
  status?: RequestStatus;
  source?: RequestSource;
}

export interface StaffRequestDetail extends BloodRequestView {
  donors: CommittedDonor[];
  activity: ActivityEvent[];
}

export interface CreateRequestInput {
  hospitalId?: string;
  patientInitials: string;
  bloodGroup: BloodGroup;
  unitsNeeded: number;
  urgency: Urgency;
  neededBy: string; // ISO with offset
  notes?: string;
}

/** GET /hospitals?verified=true */
export interface PublicHospital {
  id: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
}

/** GET /hospital/overview: console KPIs and nearby availability (aggregates only). */
export interface HospitalOverview {
  hospital: { id: string; location: LatLng | null };
  windowDays: number;
  nearbyRadiusKm: number;
  kpis: {
    activeRequests: number;
    eligibleNearby: number;
    medianFirstAcceptSeconds: number | null;
    firstAcceptSample: number;
    /** 0..1, null when no request in the window reached FULFILLED or EXPIRED. */
    fulfilmentRate: number | null;
    fulfilled: number;
    closed: number;
  };
  /** Eligible donors within nearbyRadiusKm, per donor group (all 8 groups, fixed order). */
  availability: { bloodGroup: BloodGroup; eligible: number }[];
}

/** GET /hospital/donor-density: eligible donors per fixed grid cell; small cells are suppressed. */
export interface DonorDensity {
  cellDeg: number;
  radiusKm: number;
  minPerCell: number;
  /** Cell centre (a grid node), never a donor's location. */
  cells: { lat: number; lng: number; count: number }[];
}

/** GET /admin/hospitals */
export interface HospitalRecord {
  id: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  licenseNumber: string;
  verificationStatus: VerificationStatus;
  createdAt: string;
}
