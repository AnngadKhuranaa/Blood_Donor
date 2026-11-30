"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Wordmark } from "@/components/Logo";
import { Card, ErrorNote, btn, errorMessage, input } from "@/components/ui";
import { api } from "@/lib/api";

/**
 * Self sign-up for donors and families. Donors continue to onboarding (their profile);
 * families go straight to raising a request. Hospital staff accounts are created separately.
 */
export default function JoinPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [role, setRole] = useState<"DONOR" | "FAMILY">("DONOR");

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api.auth.register({
        name: String(f.get("name")),
        email: String(f.get("email")),
        phone: String(f.get("phone")),
        password: String(f.get("password")),
        role,
      });
      router.replace(role === "DONOR" ? "/donor/onboarding" : "/family/new");
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-10">
      <Link href="/" className="self-start">
        <Wordmark />
      </Link>
      <Card>
        <h1 className="text-2xl font-semibold tracking-tight">
          {role === "DONOR" ? "Become a donor" : "Get help finding donors"}
        </h1>
        <p className="mt-1 text-ink-muted">
          {role === "DONOR"
            ? "Your phone number stays private until you choose to help with a request."
            : "Raise a request with the hospital treating your family member. They confirm it, then we alert donors."}
        </p>
        <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
          <fieldset className="grid grid-cols-2 gap-2 rounded-2xl bg-cream p-1">
            <legend className="sr-only">I am</legend>
            {(
              [
                ["DONOR", "I want to donate"],
                ["FAMILY", "I need blood"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-2 text-center text-sm font-semibold text-ink-muted transition has-checked:bg-white has-checked:text-blood has-checked:shadow-soft has-focus-visible:outline-2 has-focus-visible:outline-blood"
              >
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Full name
            <input name="name" autoComplete="name" required maxLength={100} className={input} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Email
            <input name="email" type="email" autoComplete="email" required className={input} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Phone
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              pattern="\+?[0-9 ]{7,20}"
              placeholder="+91 98765 43210"
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              className={input}
            />
            <span className="text-xs font-normal text-ink-muted">At least 8 characters.</span>
          </label>
          {error && <ErrorNote>{error}</ErrorNote>}
          <button type="submit" className={btn.primary} disabled={pending}>
            {pending ? "Creating account…" : "Continue"}
          </button>
        </form>
      </Card>
      <p className="text-center text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-blood underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </main>
  );
}
