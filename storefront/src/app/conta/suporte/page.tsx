import { Clock, Mail, MapPin, MessageCircle } from "lucide-react";
import { PageHead, card, eyebrow, ghostBtn } from "@/components/account/ui";
import { WARRANTY_DAYS, WITHDRAWAL_DAYS } from "@/lib/order-policy";
import { formatWhatsapp, supportWhatsappLink } from "@/lib/support";
import { requireCustomer } from "@/lib/server/customer-area";
import { getSupportSettings } from "@/lib/server/support-settings";

export const dynamic = "force-dynamic";

const POLICY = [
  { title: "Antes de pagar", text: "Pedido com pagamento pendente ou recusado pode ser cancelado na hora, pela página do pedido. Nada é cobrado e o Pix deixa de valer." },
  { title: "Pago, antes do envio", text: "Solicite o cancelamento na página do pedido. A loja interrompe a separação e estorna o valor na mesma forma de pagamento." },
  { title: "Já enviado", text: `Não é possível cancelar em trânsito. Você pode recusar o recebimento ou pedir a devolução em até ${WITHDRAWAL_DAYS} dias depois de receber.` },
  { title: "Arrependimento", text: `Compras online podem ser devolvidas em até ${WITHDRAWAL_DAYS} dias após o recebimento (art. 49 do Código de Defesa do Consumidor), com estorno integral.` },
  { title: "Troca e garantia", text: `Produto com defeito: solicite a troca pela página do pedido. A garantia mínima é de ${WARRANTY_DAYS} dias; produtos com garantia estendida seguem o prazo informado na compra.` },
];

export default async function SupportPage() {
  await requireCustomer("/conta/suporte");
  const support = await getSupportSettings();
  const wa = supportWhatsappLink(support);

  return (
    <div className="space-y-6">
      <PageHead kicker="Área do cliente" title="Suporte" text="Fale com a equipe da loja. Para assuntos de um pedido, use o botão de WhatsApp dentro do próprio pedido: a mensagem já vai com o número." />

      <div className="grid gap-4 md:grid-cols-2">
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className={`${card} group flex items-start gap-4 transition hover:border-[#25D366]`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#25D366]/15 text-[#25D366]"><MessageCircle className="h-5 w-5" aria-hidden /></span>
            <span>
              <span className={eyebrow}>WhatsApp</span>
              <span className="mt-1 block text-lg font-black text-white">{formatWhatsapp(support.whatsapp)}</span>
              <span className="mt-1 block text-sm text-zinc-500">O jeito mais rápido de falar com a loja.</span>
            </span>
          </a>
        )}
        {support.email && (
          <a href={`mailto:${support.email}`} className={`${card} flex items-start gap-4 transition hover:border-dino-red`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-dino-red/15 text-dino-red"><Mail className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0">
              <span className={eyebrow}>E-mail</span>
              <span className="mt-1 block break-all text-lg font-black text-white">{support.email}</span>
              <span className="mt-1 block text-sm text-zinc-500">Para enviar fotos, notas e documentos.</span>
            </span>
          </a>
        )}
        {support.address && (
          <div className={`${card} flex items-start gap-4`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-800 text-zinc-300"><MapPin className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0">
              <span className={eyebrow}>Endereço</span>
              <span className="mt-1 block whitespace-pre-line text-sm leading-6 text-white">{support.address}</span>
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(support.address)}`} target="_blank" rel="noreferrer" className={`${ghostBtn} mt-3 h-9`}>Abrir no mapa</a>
            </span>
          </div>
        )}
        {support.hours && (
          <div className={`${card} flex items-start gap-4`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-zinc-800 text-zinc-300"><Clock className="h-5 w-5" aria-hidden /></span>
            <span>
              <span className={eyebrow}>Horário de atendimento</span>
              <span className="mt-1 block text-sm leading-6 text-white">{support.hours}</span>
            </span>
          </div>
        )}
      </div>

      <section id="politica" className={`${card} scroll-mt-24`}>
        <p className={eyebrow}>Cancelamento, troca e devolução</p>
        <h2 className="mt-2 font-bold text-white">Como funciona</h2>
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {POLICY.map((p) => (
            <li key={p.title} className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
              <p className="font-bold text-white">{p.title}</p>
              <p className="mt-1 text-sm leading-6 text-zinc-400">{p.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
