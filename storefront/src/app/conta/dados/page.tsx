import { PageHead } from "@/components/account/ui";
import { ProfileForm } from "@/components/account/ProfileForm";
import { requireCustomer } from "@/lib/server/customer-area";

export const dynamic = "force-dynamic";

export default async function MyDataPage() {
  const customer = await requireCustomer("/conta/dados");
  return (
    <div className="space-y-6">
      <PageHead kicker="Área do cliente" title="Meus dados" text={customer.createdAt ? `Cliente desde ${new Date(customer.createdAt).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}.` : undefined} />
      <ProfileForm initial={{ name: customer.name, email: customer.email, phone: customer.phone ?? "" }} />
    </div>
  );
}
