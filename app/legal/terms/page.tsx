import { PageHeader } from "@/components/ui";

// PLACEHOLDER WORDING: final text pending David (decisions.md, Pending #7). Required by Intuit for production keys.
export default function Terms() {
  return (
    <>
      <PageHeader crumb="Legal" title="Terms of use" caption="Crown Capital Finance Dashboard · Draft, pending final wording" />
      <p>This dashboard is provided by Crown Capital Resources for internal use by its authorized personnel only. Access is limited to approved Crown Capital accounts.</p>
      <p>Figures shown are derived from Crown Capital&apos;s QuickBooks records for internal management reporting. They are not audited financial statements, investment advice or an offer of securities.</p>
      <p>Users must keep their credentials confidential and must not share data from the dashboard outside Crown Capital without authorization.</p>
    </>
  );
}
