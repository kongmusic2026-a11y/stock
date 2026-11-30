import JournalClient from "@/components/JournalClient";

export const metadata = { title: "交易紀錄 · DIP RADAR" };

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : (sp[k] as string | undefined));
  return (
    <JournalClient
      prefill={{
        symbol: one("symbol"),
        entry: one("entry"),
        stop: one("stop"),
        score: one("score"),
        verdict: one("verdict"),
      }}
    />
  );
}
