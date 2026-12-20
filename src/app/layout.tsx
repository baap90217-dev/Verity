import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Verity — Refund claims, checked against verified records",
  description: "Deterministic refund decision engine for Northwind Retail"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3.5">
            <div className="flex items-center gap-3">
              <Link href="/" className="flex items-center gap-2.5">
                <span className="rounded-md bg-slate-900 px-2.5 py-1 text-sm font-bold tracking-wider text-white">
                  VERITY
                </span>
                <div className="leading-tight">
                  <div className="text-sm font-semibold text-slate-900">Northwind Retail</div>
                  <div className="text-[11px] text-slate-500">Refund claims, checked against verified records</div>
                </div>
              </Link>
              <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 sm:inline-block">
                Deterministic · Offline · No API Key
              </span>
            </div>
            <nav className="flex items-center gap-2 text-sm font-medium">
              <Link
                href="/"
                className="rounded-lg px-3 py-1.5 text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
              >
                Try a case
              </Link>
              <Link
                href="/tests"
                className="rounded-lg px-3 py-1.5 text-slate-700 transition hover:bg-slate-100 hover:text-slate-950"
              >
                All 29 cases
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-6 py-6">{children}</main>
      </body>
    </html>
  );
}
