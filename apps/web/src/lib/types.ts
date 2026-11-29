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

export interface Donation {
  id: string;
  donatedAt: string;
  requestId: string | null;
  hospital: { id: string; name: string; city: string };
}
