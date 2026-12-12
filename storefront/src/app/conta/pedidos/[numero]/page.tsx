import { notFound } from "next/navigation";
import { OrderDetailView } from "@/components/account/OrderDetailView";
import { getMyOrder, requireCustomer } from "@/lib/server/customer-area";
import { getSupportSettings } from "@/lib/server/support-settings";

export const dynamic = "force-dynamic";

export default async function MyOrderPage({ params }: { params: Promise<{ numero: string }> }) {
  const { numero } = await params;
  const number = decodeURIComponent(numero).toUpperCase();
  const customer = await requireCustomer(`/conta/pedidos/${number}`);
  const [order, support] = await Promise.all([getMyOrder(customer, number), getSupportSettings()]);
  if (!order) notFound();
  return <OrderDetailView order={order} support={support} />;
}
