import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseEnv, SUPABASE_ENV_ERROR } from "@/lib/supabase/env";

export function createClient() {
  const { url, key } = getSupabaseEnv();

  if (!url || !key) {
    throw new Error(SUPABASE_ENV_ERROR);
  }

  return createBrowserClient(url, key);
}
