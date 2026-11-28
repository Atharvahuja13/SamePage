import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export type AuthenticatedRequest = { supabase: SupabaseClient; user: User };

export async function authenticateRequest(request: Request): Promise<AuthenticatedRequest | NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase is not configured on this deployment." }, { status: 503 });
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const supabase = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return NextResponse.json({ error: "Your sign-in has expired. Sign in again." }, { status: 401 });
  return { supabase, user: data.user };
}

export function isAuthenticatedRequest(value: AuthenticatedRequest | NextResponse): value is AuthenticatedRequest {
  return !(value instanceof NextResponse);
}

