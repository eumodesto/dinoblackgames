import { AdminProductForm } from "@/components/admin/AdminProductForm";
import { BackLink } from "@/components/admin/BackLink";
import { ProductShortLink } from "@/components/admin/ProductShortLink";

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-6">
      <BackLink href="/admin/produtos">Voltar para produtos</BackLink>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div><h1 className="font-display text-3xl font-black text-white">Editar produto</h1><p className="mt-1 text-sm text-zinc-500">Atualize catálogo, preço, publicação e estoque.</p></div>
        <ProductShortLink productId={id} />
      </div>
      <AdminProductForm productId={id} />
    </div>
  );
}
