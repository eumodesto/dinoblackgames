-- Parcelas por variação: 0 passa a valer "sem parcelamento" (só à vista). A loja esconde o parcelamento
-- no card e na página do produto, e o checkout não oferece parcelas.
alter table product_variants drop constraint if exists product_variants_max_installments_check;
alter table product_variants add constraint product_variants_max_installments_check check (max_installments between 0 and 12);
