"use client"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

const LINKS = [
  { href: "/admin", label: "Overview", match: (p: string) => p === "/admin" },
  { href: "/admin/inbox", label: "Inbox", match: (p: string) => p.startsWith("/admin/inbox") },
  { href: "/admin/sequences", label: "Sequences", match: (p: string) => p.startsWith("/admin/sequences") },
  { href: "/admin/contacts", label: "Contacts", match: (p: string) => p.startsWith("/admin/contacts") },
  { href: "/admin/templates", label: "Templates", match: (p: string) => p.startsWith("/admin/templates") },
  { href: "/admin/mailboxes", label: "Mailboxes", match: (p: string) => p.startsWith("/admin/mailboxes") },
  { href: "/admin/suppressions", label: "Do not contact", match: (p: string) => p.startsWith("/admin/suppressions") },
  { href: "/admin/rules", label: "Scoring", match: (p: string) => p.startsWith("/admin/rules") },
  { href: "/admin/settings", label: "Settings", match: (p: string) => p.startsWith("/admin/settings") },
]

export function AdminNav() {
  const pathname = usePathname() ?? ""
  if (pathname.startsWith("/admin/login")) return null
  return (
    <nav className="flex items-center gap-1 overflow-x-auto text-sm">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cn(
            "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground",
            l.match(pathname) && "bg-muted font-medium text-foreground",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  )
}
