import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { currentUser } from "@/lib/session";
import { CrownMark } from "@/components/CrownMark";

export const dynamic = "force-dynamic";

const safePath = (p?: string) => (p && p.startsWith("/") && !p.startsWith("//") ? p : "/");

export default async function SignIn({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; error?: string }> }) {
  const sp = await searchParams;
  const to = safePath(sp.callbackUrl);
  if (await currentUser()) redirect(to);
  return (
    <div className="signin">
      <div className="box">
        <CrownMark />
        <h1>Crown Capital Finance</h1>
        <p>Internal dashboard. Sign in with your Crown Capital Microsoft 365 account.</p>
        {sp.error && <div className="err">That account isn&apos;t on the access list. Ask Jeremy or David to add you.</div>}
        <form action={async () => { "use server"; await signIn("microsoft-entra-id", { redirectTo: to }); }}>
          <button className="btn primary">Sign in with Microsoft</button>
        </form>
      </div>
    </div>
  );
}
