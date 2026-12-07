import Link from "next/link";
import { ADMIN_PAGE_SIZE, getAdminCategoryOptions, getAdminProducts, getProductTabCounts, isProductTab, type ProductTab } from "@/lib/server/catalog";
import { Archive, CalendarClock, CircleCheckBig, Layers, PencilLine, TriangleAlert } from "lucide-react";
import { ViewTabs, type ViewTab } from "@/components/admin/ViewTabs";
import { ProductsFilters, type ProductsFilterValues } from "@/components/admin/ProductsFilters";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { ProductsTable } from "@/components/admin/ProductsTable";
import { ProductsImportExport } from "@/components/admin/ProductsImportExport";

// Lê o catálogo do banco em tempo de execução. Sem isto o Next tenta pré-renderizar a página
// durante `next build`, quando não há banco (a Vercel não tem DATABASE_URL no build).
export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ page?: string; aba?: string } & Partial<ProductsFilterValues>> };

const TABS: (Omit<ViewTab, "key" | "count"> & { key: ProductTab | "" })[] = [
  { key: "", label: "Todos", icon: Layers },
  { key: "publicados", label: "Publicados", icon: CircleCheckBig },
  { key: "rascunhos", label: "Rascunhos", icon: PencilLine },
  { key: "agendados", label: "Agendados", icon: CalendarClock },
  { key: "alerta", label: "Estoque em alerta", icon: TriangleAlert },
  { key: "arquivados", label: "Arquivados", icon: Archive },
];

export default async function AdminProductsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const filters: ProductsFilterValues = {
    q: (params.q ?? "").trim(), categoria: params.categoria ?? "", status: params.status ?? "", condicao: params.condicao ?? "",
    estoque: params.estoque ?? "", visibilidade: params.visibilidade ?? "", precoMin: params.precoMin ?? "", precoMax: params.precoMax ?? "",
  };
  const tab = params.aba && isProductTab(params.aba) ? params.aba : "";
  const [{ items: products, total, page, pages }, categories, counts] = await Promise.all([
    getAdminProducts({ page: Number(params.page) || 1, ...filters, aba: tab }),
    getAdminCategoryOptions(),
    getProductTabCounts(),
  ]);
  const filtered = Object.values(filters).some(Boolean) || Boolean(tab);
  const href = (n: number) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    if (tab) query.set("aba", tab);
    if (n > 1) query.set("page", String(n));
    const text = query.toString();
    return text ? `/admin/produtos?${text}` : "/admin/produtos";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black text-white">Produtos</h1>
          <p className="mt-1 text-sm text-zinc-500">{filtered ? `${total} resultado${total === 1 ? "" : "s"} com os filtros aplicados` : `${total} produtos no catálogo`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProductsImportExport />
          <Link href="/admin/produtos/novo" className="rounded-xl bg-dino-red px-4 py-2.5 text-sm font-bold text-white transition hover:bg-dino-red-hover">Novo produto</Link>
        </div>
      </div>

      <div id="products-import-slot" className="empty:hidden" />

      <ViewTabs label="Visões dos produtos" basePath="/admin/produtos" params={params} current={tab}
        tabs={TABS.map((t) => ({ ...t, count: counts[t.key || "todos"] }))} />

      <ProductsFilters initial={filters} categories={categories} />

      <ProductsTable
        products={products.map((p) => ({ id: p.id, slug: p.slug, name: p.name, sku: p.sku, condition: p.condition, categoryName: p.categoryName, price: p.price, available: p.available, status: p.status, image: p.image }))}
        categories={categories.map((c) => ({ id: c.id, label: c.label }))}
      />

      <AdminPagination page={page} pages={pages} total={total} pageSize={ADMIN_PAGE_SIZE} href={href} />
    </div>
  );
}
