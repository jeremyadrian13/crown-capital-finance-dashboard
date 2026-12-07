import Link from "next/link";

const ITEMS = [
  { href: "/settings/quickbooks", label: "QuickBooks connections" },
  { href: "/settings/accounts", label: "Account mapping" },
  { href: "/settings/inputs", label: "Manual inputs" },
];

export function SettingsNav({ active }: { active: string }) {
  return (
    <nav className="subnav" aria-label="Settings">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} className={i.href === active ? "on" : undefined} aria-current={i.href === active ? "page" : undefined}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
