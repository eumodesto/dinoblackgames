import { BackLink } from "@/components/admin/BackLink";
import { VariantTemplateEditor } from "@/components/admin/VariantTemplateEditor";

export default async function EditVariantTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-6">
      <BackLink href="/admin/variacoes">Voltar para os modelos</BackLink>
      <VariantTemplateEditor templateId={id} />
    </div>
  );
}
