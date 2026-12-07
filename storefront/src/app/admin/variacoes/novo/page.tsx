import { BackLink } from "@/components/admin/BackLink";
import { VariantTemplateEditor } from "@/components/admin/VariantTemplateEditor";

export default function NewVariantTemplatePage() {
  return (
    <div className="space-y-6">
      <BackLink href="/admin/variacoes">Voltar para os modelos</BackLink>
      <h1 className="font-display text-3xl font-black text-white">Novo modelo de variação</h1>
      <VariantTemplateEditor />
    </div>
  );
}
