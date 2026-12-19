-- =============================================================================
-- LavePOS — 0003: Product Images (Column + Supabase Storage Bucket & RLS)
-- =============================================================================
-- Menambahkan kolom `image_url` pada tabel `products` serta membuat bucket
-- publik `product-images` dengan kebijakan RLS berbasis folder `tenant_id`.
-- Path file wajib: <tenant_id>/<filename>
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_url text;

-- Buat bucket publik untuk gambar produk (maks. 2MB, JPG/PNG/WebP)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Hapus policy lama jika dijalankan ulang
DROP POLICY IF EXISTS "product_images_public_select" ON storage.objects;
DROP POLICY IF EXISTS "product_images_insert_admin" ON storage.objects;
DROP POLICY IF EXISTS "product_images_update_admin" ON storage.objects;
DROP POLICY IF EXISTS "product_images_delete_admin" ON storage.objects;

-- Semua orang dapat melihat gambar produk (bucket publik)
CREATE POLICY "product_images_public_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'product-images');

-- Hanya owner/admin dari tenant pemilik folder yang boleh upload/ubah/hapus
CREATE POLICY "product_images_insert_admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

CREATE POLICY "product_images_update_admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

CREATE POLICY "product_images_delete_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND public.has_tenant_role(
      ((storage.foldername(name))[1])::uuid,
      ARRAY['owner', 'admin']
    )
  );

NOTIFY pgrst, 'reload schema';
