"use client";

import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "今日掃描" },
  { href: "/watchlist", label: "觀察名單" },
  { href: "/journal", label: "交易紀錄" },
];

export default function NavLinks({ variant = "inline" }: { variant?: "inline" | "strip" }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  if (variant === "strip") {
    return (
      <nav className="flex w-full">
        {LINKS.map((l) => (
          <a
            key={l.href}
            href={l.href}
            className={`flex-1 whitespace-nowrap border-b-2 px-2 py-2 text-center text-[12.5px] transition-colors ${
              isActive(l.href)
                ? "border-[var(--color-up)] text-[var(--color-text)]"
                : "border-transparent text-[var(--color-dim)]"
            }`}
          >
            {l.label}
          </a>
        ))}
      </nav>
    );
  }

  return (
    <nav className="flex items-center gap-0.5 text-[13px]">
      {LINKS.map((l) => (
        <a
          key={l.href}
          href={l.href}
          className={`whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors ${
            isActive(l.href)
              ? "bg-[var(--color-panel2)] text-[var(--color-text)]"
              : "text-[var(--color-dim)] hover:text-[var(--color-text)]"
          }`}
        >
          {l.label}
        </a>
      ))}
    </nav>
  );
}
