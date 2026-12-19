-- =============================================================================
-- LavePOS — 0002: Hardening hak eksekusi function
-- =============================================================================
-- Supabase secara default memberi EXECUTE ke role `anon` untuk semua function
-- baru di schema public (via default privileges). REVOKE ... FROM PUBLIC saja
-- tidak mencabut grant eksplisit tersebut.
--
-- Function di bawah hanya boleh dipanggil user yang sudah login (authenticated).
-- Satu-satunya RPC publik adalah get_public_receipt (halaman /r/[token]).
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.create_tenant_onboarding(text, text, text, text, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public.create_pos_transaction(uuid, jsonb, text, bigint, text, numeric, uuid, text, text, uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.adjust_product_stock(uuid, uuid, text, integer, bigint, text) FROM anon;

REVOKE EXECUTE ON FUNCTION public.is_tenant_member(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_tenant_role(uuid, text[]) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_subscription_usable(uuid) FROM anon, PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_tenant_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_tenant_role(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_subscription_usable(uuid) TO authenticated;

-- Tetap publik untuk nota digital
GRANT EXECUTE ON FUNCTION public.get_public_receipt(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
