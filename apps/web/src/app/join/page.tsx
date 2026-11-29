"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Wordmark } from "@/components/Logo";
import { Card, ErrorNote, btn, errorMessage, input } from "@/components/ui";
import { api } from "@/lib/api";

/** Donor sign-up. Creates the account; the donor profile is filled in on /donor/onboarding. */
export default function JoinPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api.auth.registerDonor({
        name: String(f.get("name")),
        email: String(f.get("email")),
        phone: String(f.get("phone")),
        password: String(f.get("password")),
      });
      router.replace("/donor/onboarding");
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
        <h1 className="text-2xl font-semibold tracking-tight">Become a donor</h1>
        <p className="mt-1 text-ink-muted">
          Your phone number stays private until you choose to help with a request.
        </p>
        <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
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
        Already a donor?{" "}
        <Link href="/login" className="font-semibold text-blood underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </main>
  );
}
