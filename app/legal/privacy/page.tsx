import { PageHeader } from "@/components/ui";

// PLACEHOLDER WORDING: final text pending David (decisions.md, Pending #7). Required by Intuit for production keys.
export default function Privacy() {
  return (
    <>
      <PageHeader crumb="Legal" title="Privacy policy" caption="Crown Capital Finance Dashboard · Draft, pending final wording" />
      <p>The Crown Capital Finance Dashboard is an internal tool used only by authorized Crown Capital Resources personnel. It is not offered to the public.</p>
      <h2>What we access</h2>
      <p>With an administrator&apos;s consent, the dashboard reads accounting data from Crown Capital&apos;s own QuickBooks Online company files. It reads reports and account lists only and never creates, changes or deletes anything in QuickBooks.</p>
      <h2>How it&apos;s protected</h2>
      <ul>
        <li>Access requires a Crown Capital Microsoft 365 sign-in on an approved list.</li>
        <li>QuickBooks access tokens are encrypted at rest and never shared.</li>
        <li>Data is stored in a private database and is not sold, shared or used for any other purpose.</li>
      </ul>
      <h2>Disconnecting</h2>
      <p>An administrator can disconnect at any time from the dashboard&apos;s settings or inside QuickBooks under Settings → Apps. Stored tokens are deleted on disconnect.</p>
      <h2>Contact</h2>
      <p>Crown Capital Resources, San Antonio, Texas.</p>
    </>
  );
}
