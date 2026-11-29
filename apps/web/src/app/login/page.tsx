"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Wordmark } from "@/components/Logo";
import { Card, ErrorNote, btn, errorMessage, input } from "@/components/ui";
import { api } from "@/lib/api";

// Donor-only routing for now; role-based redirects for staff/family/admin come with their consoles.
export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const user = await api.auth.login(String(form.get("email")), String(form.get("password")));
      if (user.role === "DONOR") return router.replace("/donor");
      setError("Signed in. The console for this account type isn't available in the web app yet.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 py-10">
      <Link href="/" className="self-start">
        <Wordmark />
      </Link>
      <Card>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Email
            <input name="email" type="email" autoComplete="email" required className={input} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Password
            <input name="password" type="password" autoComplete="current-password" required className={input} />
          </label>
          {error && <ErrorNote>{error}</ErrorNote>}
          <button type="submit" className={btn.primary} disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </Card>
      <p className="text-center text-sm text-ink-muted">
        New to Pulse?{" "}
        <Link href="/join" className="font-semibold text-blood underline-offset-4 hover:underline">
          Become a donor
        </Link>
      </p>
    </main>
  );
}
