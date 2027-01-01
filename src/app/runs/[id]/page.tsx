import { Workbench } from "@/components/Workbench";

export default async function RunPage({ params }: PageProps<"/runs/[id]">) {
  const { id } = await params;
  return <Workbench runId={id} />;
}
