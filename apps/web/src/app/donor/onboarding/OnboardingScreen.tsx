"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Wordmark } from "@/components/Logo";
import { LeafletMap } from "@/components/LeafletMap";
import { Card, ErrorNote, FullScreenLoader, btn, errorMessage, input } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { syncPushToken } from "@/lib/push";
import { BLOOD_GROUPS, type BloodGroup, type DonorProfile, type LatLng, type Sex } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { PushCard } from "./PushCard";

/** Between Ambala and Chandigarh: a sensible first view before we know where the donor is. */
const DEFAULT_CENTER: LatLng = { lat: 30.55, lng: 76.8 };

/** Profile or null (not onboarded yet). Other errors still throw. */
const loadProfile = () =>
  api.donor.profile().catch((err: unknown) => {
    if (isApiError(err, "NOT_FOUND")) return null;
    throw err;
  });

/** First-time onboarding, and "Edit profile" later (same form, pre-filled). */
export function OnboardingScreen() {
  const { data, error } = useLoad(loadProfile);
  if (error) {
    return (
      <Frame editing={false}>
        <ErrorNote>{errorMessage(error)}</ErrorNote>
      </Frame>
    );
  }
  if (data === undefined) return <FullScreenLoader />;
  return <OnboardingForm existing={data} />;
}

function Frame({ editing, children }: { editing: boolean; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-6 sm:py-10">
      <Wordmark />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {editing ? "Your donor profile" : "A few details, then you're ready"}
        </h1>
        <p className="mt-1 text-ink-muted">
          We only alert you for requests you can actually help with: your blood group, close to you, when you&apos;re
          able to give.
        </p>
      </div>
      {children}
    </main>
  );
}

type LocState = "idle" | "locating" | "located" | "denied" | "unsupported";

function OnboardingForm({ existing }: { existing: DonorProfile | null }) {
  const router = useRouter();
  const [bloodGroup, setBloodGroup] = useState<BloodGroup | null>(existing?.bloodGroup ?? null);
  const [sex, setSex] = useState<Sex | null>(existing?.sex ?? null);
  const [location, setLocation] = useState<LatLng | null>(existing?.location ?? null);
  const [locState, setLocState] = useState<LocState>(existing?.location ? "located" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  function locate() {
    if (!("geolocation" in navigator)) return setLocState("unsupported");
    setLocState("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocState("located");
      },
      () => setLocState("denied"),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  function pin(p: LatLng) {
    setLocation(p);
    setLocState("located");
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (!bloodGroup) return setError("Please choose your blood group.");
    if (!sex) return setError("Please choose the sex on your medical records.");
    if (!location) return setError("Please share your location or drop a pin on the map.");

    setPending(true);
    setError(null);
    try {
      await api.donor.saveProfile({
        bloodGroup,
        sex,
        dateOfBirth: String(f.get("dateOfBirth")),
        weightKg: Number(f.get("weightKg")),
        city: String(f.get("city")),
        location,
      });
      await syncPushToken(); // attaches this device's token if notifications were allowed; never throws
      router.replace("/donor");
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <Frame editing={existing !== null}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Card>
          <fieldset>
            <legend className="text-lg font-semibold">Blood group</legend>
            <p className="text-sm text-ink-muted">Check your donor card or a recent lab report.</p>
            <div className="mt-4 grid grid-cols-4 gap-2">
              {BLOOD_GROUPS.map((g) => (
                <label
                  key={g}
                  className="flex h-14 cursor-pointer items-center justify-center rounded-2xl text-lg font-bold ring-1 ring-line transition has-checked:bg-blood has-checked:text-white has-checked:ring-blood has-focus-visible:outline-2 has-focus-visible:outline-blood hover:bg-cream-deep has-checked:hover:bg-blood-dark"
                >
                  <input
                    type="radio"
                    name="bloodGroup"
                    value={g}
                    checked={bloodGroup === g}
                    onChange={() => setBloodGroup(g)}
                    className="sr-only"
                  />
                  {g}
                </label>
              ))}
            </div>
          </fieldset>
        </Card>

        <Card className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">About you</h2>
          <fieldset>
            <legend className="text-sm font-medium">Sex (as on medical records)</legend>
            <p className="text-xs text-ink-muted">Decides the safe gap between donations: 90 or 120 days.</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["FEMALE", "MALE"] as const).map((s) => (
                <label
                  key={s}
                  className="flex h-12 cursor-pointer items-center justify-center rounded-xl font-medium ring-1 ring-line transition has-checked:bg-blood-soft has-checked:text-blood-dark has-checked:ring-2 has-checked:ring-blood has-focus-visible:outline-2 has-focus-visible:outline-blood"
                >
                  <input
                    type="radio"
                    name="sex"
                    value={s}
                    checked={sex === s}
                    onChange={() => setSex(s)}
                    className="sr-only"
                  />
                  {s === "FEMALE" ? "Female" : "Male"}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Date of birth
              <input
                name="dateOfBirth"
                type="date"
                required
                max={today}
                min="1900-01-01"
                defaultValue={existing?.dateOfBirth}
                className={input}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Weight (kg)
              <input
                name="weightKg"
                type="number"
                inputMode="decimal"
                required
                min={1}
                max={300}
                step={0.1}
                defaultValue={existing?.weightKg}
                className={input}
              />
            </label>
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold">Where are you usually?</h2>
            <p className="text-sm text-ink-muted">
              Used only to find requests near you. Hospitals never see your location.
            </p>
          </div>
          <button type="button" onClick={locate} className={btn.secondary} disabled={locState === "locating"}>
            {locState === "locating" ? "Finding you…" : location ? "Use my current location again" : "Use my current location"}
          </button>
          <p className="text-sm text-ink-muted" aria-live="polite">
            {locState === "denied" && "We couldn't get your location. Tap the map to drop a pin instead."}
            {locState === "unsupported" && "This browser can't share location. Tap the map to drop a pin."}
            {locState === "located" && "Pin set. Drag it or tap the map if it's not quite right."}
            {locState === "idle" && "Or tap the map to drop a pin."}
          </p>
          <LeafletMap
            center={location ?? DEFAULT_CENTER}
            zoom={location ? 14 : 9}
            markers={location ? [{ position: location, kind: "me", label: "Your location", draggable: true }] : []}
            onPick={pin}
            className="h-64 w-full"
            label="Map: tap to set your location"
          />
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            City
            <input
              name="city"
              required
              maxLength={100}
              autoComplete="address-level2"
              placeholder="Ambala"
              defaultValue={existing?.city}
              className={input}
            />
          </label>
        </Card>

        {/* Editing: the profile exists, so save the token now. First time: saved after the profile below. */}
        <PushCard onGranted={() => existing && void syncPushToken()} />

        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" className={btn.primary} disabled={pending}>
          {pending ? "Saving…" : existing ? "Save changes" : "I'm ready to help"}
        </button>
      </form>
    </Frame>
  );
}
