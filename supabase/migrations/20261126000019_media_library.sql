-- Galeria de mídia do painel: toda imagem enviada pelo admin (produto, categoria, destaque, banner ou direto na galeria)
-- fica registrada aqui, para reaproveitar o link em outros lugares do site. O arquivo continua no Storage;
-- a URL pública é montada no app a partir de bucket + path.
CREATE TABLE IF NOT EXISTS media_assets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket      text NOT NULL,
  path        text NOT NULL,
  name        text NOT NULL DEFAULT '',
  alt         text NOT NULL DEFAULT '',
  origin      text NOT NULL DEFAULT 'outro' CHECK (origin IN ('produto', 'categoria', 'destaque', 'banner', 'galeria', 'outro')),
  mime_type   text,
  width       integer,
  height      integer,
  bytes       bigint,
  uploaded_by uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket, path)
);

CREATE INDEX IF NOT EXISTS media_assets_created_idx ON media_assets (created_at DESC);
CREATE INDEX IF NOT EXISTS media_assets_origin_idx ON media_assets (origin);

-- Só o servidor (conexão direta) lê e grava; nenhum acesso pela API pública.
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON media_assets FROM anon, authenticated;

-- Importa o que já está no Storage. A origem é deduzida de onde a imagem está em uso hoje.
-- Bancos sem o schema storage (ex.: o Postgres em memória do desenvolvimento) pulam a importação.
DO $import$
BEGIN
IF to_regclass('storage.objects') IS NULL THEN
  RETURN;
END IF;
INSERT INTO media_assets (bucket, path, name, alt, origin, mime_type, bytes, created_at)
SELECT o.bucket_id,
       o.name,
       regexp_replace(o.name, '^.*/', ''),
       '',
       CASE
         WHEN EXISTS (SELECT 1 FROM product_media pm WHERE pm.url LIKE '%/' || o.bucket_id || '/' || o.name)
           OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.image_url LIKE '%/' || o.bucket_id || '/' || o.name) THEN 'produto'
         WHEN EXISTS (SELECT 1 FROM categories c WHERE c.image_url LIKE '%/' || o.bucket_id || '/' || o.name) THEN 'categoria'
         WHEN EXISTS (SELECT 1 FROM product_highlights h WHERE h.image_url LIKE '%/' || o.bucket_id || '/' || o.name) THEN 'destaque'
         WHEN EXISTS (SELECT 1 FROM banners b WHERE b.image_url LIKE '%/' || o.bucket_id || '/' || o.name OR b.image_mobile_url LIKE '%/' || o.bucket_id || '/' || o.name) THEN 'banner'
         ELSE 'outro'
       END,
       o.metadata ->> 'mimetype',
       NULLIF(o.metadata ->> 'size', '')::bigint,
       o.created_at
FROM storage.objects o
WHERE o.bucket_id = 'produtos'
  AND coalesce(o.metadata ->> 'mimetype', '') LIKE 'image/%'
ON CONFLICT (bucket, path) DO NOTHING;
END
$import$;
