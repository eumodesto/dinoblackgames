import type { Metadata } from "next";
import { CheckoutView } from "@/components/checkout/CheckoutView";
import { requireBuyer } from "@/lib/server/customer-area";

export const metadata: Metadata = {
  title: "Finalizar compra · DinoBlack Games",
  description: "Dados, entrega e pagamento da sua compra na DinoBlack Games.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

// Comprar exige conta com e-mail confirmado: sem isso, vai para o login/cadastro e volta para cá depois.
export default async function CheckoutPage() {
  const buyer = await requireBuyer("/checkout");
  return <CheckoutView account={{ name: buyer.name, email: buyer.email, phone: buyer.phone ?? "" }} />;
}
