import Link from "next/link";
import { Wordmark } from "@/components/Logo";
import { btn } from "@/components/ui";

export default function Landing() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-5 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <Wordmark />
        <Link href="/login" className={btn.ghost}>
          Sign in
        </Link>
      </header>

      <section className="flex flex-1 flex-col justify-center gap-8 py-16 sm:py-24">
        <h1 className="max-w-2xl text-4xl font-bold tracking-tight text-ink text-balance sm:text-6xl">
          When someone nearby needs blood, <span className="text-blood">Pulse finds you.</span>
        </h1>
        <p className="max-w-xl text-lg text-ink-muted text-pretty">
          Verified hospitals raise urgent requests. We alert only donors who match the blood group, are close enough
          to help and are able to donate today. No forwarded messages, no guesswork.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/join" className={btn.primary}>
            Become a donor
          </Link>
          <Link href="/login" className={btn.secondary}>
            I already have an account
          </Link>
        </div>
      </section>
    </main>
  );
}
