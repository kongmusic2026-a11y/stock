"use client";

import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "今日掃描" },
  { href: "/watchlist", label: "觀察名單" },
  { href: "/journal", label: "交易紀錄" },
];

export default function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-0.5 text-[13px]">
      {LINKS.map((l) => {
        const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
        return (
          <a
            key={l.href}
            href={l.href}
            className={`rounded-md px-2.5 py-1.5 transition-colors ${
              active
                ? "bg-[var(--color-panel2)] text-white"
                : "text-[var(--color-dim)] hover:text-white"
            }`}
          >
            {l.label}
          </a>
        );
      })}
    </nav>
  );
}
