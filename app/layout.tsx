// app/layout.tsx

import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lab 16: agentul iese din chat",
  description: "Deep Agents hands-on, automatizare, API keys",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ro">
      <body className="min-h-full antialiased">
        <nav className="flex gap-4 border-b px-6 py-3 text-sm">
          <b>Lab 16</b>
          <Link href="/redactie" className="underline">Demo 1: redacția</Link>
          <Link href="/code-analyzer" className="underline">Demo 2: Code Analyzer</Link>
          <Link href="/aprobari" className="underline">Demo 3: aprobări</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
