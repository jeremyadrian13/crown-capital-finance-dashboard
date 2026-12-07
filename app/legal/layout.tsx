import Link from "next/link";
import { CrownMark } from "@/components/CrownMark";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top">
        <Link href="/" className="brand"><CrownMark /><div className="wm">Crown Capital<small>Resources · Finance</small></div></Link>
      </header>
      <main><div className="legal">{children}</div></main>
    </>
  );
}
