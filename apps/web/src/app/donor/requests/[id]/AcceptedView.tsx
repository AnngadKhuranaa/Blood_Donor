"use client";

import { LeafletMap, type MapMarker } from "@/components/LeafletMap";
import { Card, btn } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, unitsLabel } from "@/lib/format";
import type { DonorRequest } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { useUser } from "@/components/RoleGate";
import { DonorHeader } from "../../DonorHeader";

/** After accepting: everything needed to get there. Contact fields arrive only now (API privacy rule). */
export function AcceptedView({ request }: { request: DonorRequest }) {
  const user = useUser();
  const { hospital } = request;
  const me = useLoad(api.donor.profile).data?.location ?? null;
  const arrived = request.myResponse.status === "ARRIVED";

  const hasCoords = hospital.lat != null && hospital.lng != null;
  const hospitalPos = hasCoords ? { lat: hospital.lat!, lng: hospital.lng! } : null;
  const markers: MapMarker[] = [];
  if (hospitalPos) markers.push({ position: hospitalPos, kind: "hospital", label: hospital.name });
  if (me) markers.push({ position: me, kind: "me", label: "You" });

  // Opens the phone's maps app (or Google Maps on desktop) with directions.
  const destination = hospitalPos
    ? `${hospitalPos.lat},${hospitalPos.lng}`
    : encodeURIComponent(`${hospital.name}, ${hospital.address ?? ""}, ${hospital.city}`);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${destination}`;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <DonorHeader />

      <section className="flex animate-rise items-start gap-4 rounded-3xl bg-fulfilled/10 p-5 ring-1 ring-fulfilled/30">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-fulfilled text-xl text-white" aria-hidden>
          ✓
        </span>
        <div>
          <h1 className="text-xl font-semibold">
            {arrived ? `You're checked in at ${hospital.name}` : `You're confirmed, ${user.name.split(" ")[0]}`}
          </h1>
          <p className="text-sm text-ink-muted">
            {arrived
              ? "The team will take it from here. Thank you."
              : "The hospital can now see your name and phone number and is expecting you."}
          </p>
        </div>
      </section>

      <div className="grid gap-5 md:grid-cols-[1fr_1.1fr]">
        <Card className="flex flex-col gap-4">
          <div>
            <p className="text-sm font-medium text-ink-muted">Go to</p>
            <h2 className="text-xl font-semibold">{hospital.name}</h2>
            {/* Addresses usually include the city already; add it only when they don't. */}
            <p className="text-ink-muted">
              {!hospital.address
                ? hospital.city
                : hospital.address.includes(hospital.city)
                  ? hospital.address
                  : `${hospital.address}, ${hospital.city}`}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <Fact label="Group">{request.bloodGroup}</Fact>
            <Fact label="Units">{unitsLabel(request.unitsNeeded)}</Fact>
            <Fact label="By">{formatDateTime(request.neededBy)}</Fact>
          </dl>
          <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
            {hospital.phone && (
              <a href={`tel:${hospital.phone.replace(/\s+/g, "")}`} className={`${btn.primary} flex-1`}>
                <PhoneIcon /> Call hospital
              </a>
            )}
            {!arrived && (
              <a href={directions} target="_blank" rel="noopener noreferrer" className={`${btn.secondary} flex-1`}>
                I&apos;m on my way <span className="sr-only">(opens directions)</span>
                <span aria-hidden>↗</span>
              </a>
            )}
          </div>
        </Card>

        {hospitalPos ? (
          <LeafletMap
            center={hospitalPos}
            markers={markers}
            className="h-72 w-full shadow-soft md:h-full md:min-h-72"
            label={`Map showing ${hospital.name}`}
          />
        ) : (
          <Card className="flex items-center justify-center text-ink-muted">Map location not available</Card>
        )}
      </div>

      {request.notes && (
        <Card>
          <h2 className="text-sm font-medium text-ink-muted">Note from the hospital</h2>
          <p className="mt-1 whitespace-pre-line">{request.notes}</p>
        </Card>
      )}

      {!arrived && (
        <Card className="bg-cream-deep shadow-none">
          <h2 className="font-semibold">Before you go</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-muted">
            <li>Carry a photo ID.</li>
            <li>Eat a light meal and drink plenty of water.</li>
            <li>Tell the staff about any medicines you&apos;re taking.</li>
          </ul>
        </Card>
      )}
    </main>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-cream px-2 py-2.5">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="tabular text-sm font-semibold">{children}</dd>
    </div>
  );
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"
      />
    </svg>
  );
}
