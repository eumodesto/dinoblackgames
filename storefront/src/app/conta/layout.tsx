import type { Metadata } from "next";
import { CustomerShell } from "@/components/account/CustomerShell";
import { requireCustomer } from "@/lib/server/customer-area";
import { getSupportSettings } from "@/lib/server/support-settings";
import { supportWhatsappLink } from "@/lib/support";

export const metadata: Metadata = {
  title: "Minha conta · DinoBlack Games",
  robots: { index: false, follow: false },
};

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const [customer, support] = await Promise.all([requireCustomer(), getSupportSettings()]);
  return (
    <CustomerShell me={{ name: customer.name, email: customer.email }} whatsapp={supportWhatsappLink(support)}>
      {children}
    </CustomerShell>
  );
}
