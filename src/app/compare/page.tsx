import { CompareView } from "@/components/CompareView";

export default async function ComparePage({ searchParams }: PageProps<"/compare">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <CompareView beforeId={one(sp.before)} afterId={one(sp.after)} />;
}
