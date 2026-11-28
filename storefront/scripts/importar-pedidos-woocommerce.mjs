// Importa o histórico de pedidos do WooCommerce (site antigo) a partir do CSV de exportação de pedidos.
//
// Uso:  node scripts/importar-pedidos-woocommerce.mjs <arquivo.csv> [--dry]
//   --dry  faz tudo numa transação e desfaz no fim (só mostra o que entraria).
//
// Regras:
// - Entram só pedidos pagos e despachados: status "completed", "enviado" e "shipped". Cancelados, recusados,
//   estornados, pendentes e em processamento ficam de fora.
// - Todos entram como "delivered" (Entregue), com pagamento "paid" e número WP-<número antigo>.
// - Ficam ligados ao cliente pelo e-mail (customer_email): a área do cliente mostra para a conta com esse e-mail.
// - O produto é ligado pelo ID antigo (products.legacy_id); se o produto não existir mais, o item fica só com o nome.
// - Não mexe em estoque e não envia e-mail nem webhook (é histórico).
// - Idempotente: número já existente é pulado.
import { readFileSync } from "node:fs";
import postgres from "postgres";

const file = process.argv[2];
const dry = process.argv.includes("--dry");
if (!file) throw new Error("Informe o CSV de pedidos.");
if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL.");

const IMPORT = new Set(["completed", "enviado", "shipped"]);
const METHOD = { "woo-mercado-pago-pix": "pix", "woo-mercado-pago-custom": "credit_card", "woo-mercado-pago-ticket": "boleto" };

/** CSV com campos entre aspas, aspas dobradas e quebras de linha dentro do campo. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const num = (v) => Number(String(v ?? "").replace(/^'/, "")) || 0;
const money = (v) => Math.round(num(v) * 100) / 100;
const text = (v) => String(v ?? "").trim();
/** Datas do WooCommerce estão no horário da loja (Brasília). */
const when = (v) => (text(v) ? `${text(v).replace(" ", "T")}-03:00` : null);
const kv = (s) => Object.fromEntries(String(s).split("|").filter((p) => p.includes(":")).map((p) => { const i = p.indexOf(":"); return [p.slice(0, i), p.slice(i + 1)]; }));

const csv = readFileSync(file, "utf8").replace(/^﻿/, "");
const all = parseCsv(csv);
const picked = all.filter((r) => IMPORT.has(r.status));
console.log(`CSV: ${all.length} pedidos; para importar (concluído/enviado): ${picked.length}`);

const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
const stats = { criados: 0, pulados: 0, itens: 0, itensSemProduto: 0, total: 0 };
const problems = [];

try {
  await sql.begin(async (tx) => {
    for (const r of picked) {
      const number = `WP-${text(r.order_number) || text(r.order_id)}`;
      const [exists] = await tx`select 1 from orders where number = ${number}`;
      if (exists) { stats.pulados++; continue; }

      const items = [1, 2, 3, 4].map((i) => r[`line_item_${i}`]).filter(Boolean).map(kv);
      const subtotal = money(r.order_subtotal);
      const shipping = money(r.shipping_total);
      const total = money(r.order_total);
      // Desconto = cupons + "Desconto exclusivo" (taxa negativa) + desconto do PIX: o que fecha a conta do total.
      const discount = Math.round((subtotal + shipping - total) * 100) / 100;
      if (discount < 0 || !items.length) { problems.push(`${number}: ${!items.length ? "sem itens" : `desconto negativo (${discount})`}`); continue; }

      const email = text(r.billing_email || r.customer_email).toLowerCase();
      const name = `${text(r.billing_first_name)} ${text(r.billing_last_name)}`.trim();
      const phone = text(r.billing_phone || r.shipping_phone) || null;
      const ship = (k) => text(r[`shipping_${k}`]) || text(r[`billing_${k}`]);
      const address = {
        recipient: `${ship("first_name")} ${ship("last_name")}`.trim() || name,
        phone: phone ?? "",
        cep: ship("postcode").replace(/\D/g, ""),
        street: ship("address_1"),
        number: "",
        complement: ship("address_2"),
        district: "",
        city: ship("city"),
        state: ship("state"),
      };
      const coupons = String(r.coupon_items || "").split(";").map((c) => kv(c).code).filter(Boolean);
      const notes = [
        `Pedido importado do site antigo (WooCommerce nº ${text(r.order_number)}).`,
        coupons.length ? `Cupom: ${coupons.join(", ")}.` : "",
        text(r.customer_note) ? `Observação do cliente: ${text(r.customer_note)}` : "",
      ].filter(Boolean).join(" ");
      const placed = when(r.order_date);
      const paid = when(r.paid_date) ?? placed;
      const done = when(r.date_completed) ?? paid;
      const method = METHOD[r.payment_method] ?? null;

      const [o] = await tx`
        insert into orders (number, guest_email, customer_email, customer_name, customer_phone, status, subtotal, discount_total,
                            shipping_total, total, shipping_address, shipping_method, notes, placed_at, paid_at, payment_method, updated_at)
        values (${number}, ${email}, ${email}, ${name || null}, ${phone}, 'delivered', ${subtotal}, ${discount},
                ${shipping}, ${total}, ${tx.json(address)}, ${text(r.shipping_method) || "Não informado"}, ${notes},
                ${placed}, ${paid}, ${method}, ${done})
        returning id`;

      for (const it of items) {
        const qty = Math.max(1, Math.round(num(it.quantity)));
        const lineTotal = money(it.sub_total || it.total);
        const [p] = it.product_id
          ? await tx`select p.id, p.sku, (select m.url from product_media m where m.product_id = p.id and m.kind = 'image' order by m.position limit 1) as image
                     from products p where p.legacy_id = ${text(it.product_id)} limit 1`
          : [];
        if (!p) stats.itensSemProduto++;
        await tx`
          insert into order_items (order_id, product_id, quantity, unit_price, snapshot)
          values (${o.id}, ${p?.id ?? null}, ${qty}, ${Math.round((lineTotal / qty) * 100) / 100},
                  ${tx.json({ name: text(it.name), sku: p?.sku ?? text(it.sku) ?? "", image: p?.image ?? null, legacy: { wcProductId: text(it.product_id) } })})`;
        stats.itens++;
      }

      if (method) {
        await tx`
          insert into payments (order_id, method, status, amount, provider, provider_ref, paid_at, created_at, status_detail, provider_data)
          values (${o.id}, ${method}, 'paid', ${total}, 'mercadopago', ${text(r.transaction_id) || null}, ${paid}, ${placed},
                  'importado', ${tx.json({ source: "woocommerce", wcOrderId: text(r.order_id), title: text(r.payment_method_title) })})`;
      }
      await tx`
        insert into order_events (order_id, type, from_status, to_status, message, created_at) values
          (${o.id}, 'status_changed', 'pending_payment', 'paid', 'Pagamento aprovado (site antigo)', ${paid}),
          (${o.id}, 'status_changed', 'paid', 'delivered', 'Pedido concluído (site antigo)', ${done}),
          (${o.id}, 'note', null, null, ${`Importado do WooCommerce (pedido nº ${text(r.order_number)}, status "${r.status}").`}, now())`;
      stats.criados++;
      stats.total += total;
    }
    if (dry) throw Object.assign(new Error("dry"), { dry: true });
  });
} catch (e) {
  if (!e.dry) throw e;
} finally {
  await sql.end();
}

stats.total = Math.round(stats.total * 100) / 100;
console.log(dry ? "SIMULAÇÃO (nada foi gravado):" : "IMPORTADO:", stats);
if (problems.length) console.log("Não importados:", problems);
