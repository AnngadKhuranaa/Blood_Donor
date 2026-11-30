"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/Logo";
import { btn } from "@/components/ui";
import { api } from "@/lib/api";

export function FamilyShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  async function signOut() {
    await api.auth.logout().catch(() => undefined);
    router.replace("/login");
  }
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <header className="flex items-center justify-between gap-2">
        <Link href="/family" aria-label="Your requests">
          <Wordmark />
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/family" className={btn.ghost}>
            Requests
          </Link>
          <button type="button" onClick={signOut} className={btn.ghost}>
            Sign out
          </button>
        </nav>
      </header>
      {children}
    </main>
  );
}
