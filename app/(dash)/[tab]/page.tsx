import { notFound } from "next/navigation";
import { TabPlaceholder } from "@/components/TabPlaceholder";
import { TABS } from "@/lib/tabs";

export default async function TabPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  const t = TABS.find((x) => x.slug && x.slug === tab);
  if (!t) notFound();
  return <TabPlaceholder tab={t} />;
}
