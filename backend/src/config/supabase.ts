import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    throw new Error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY in backend environment.");
}

// Server-side data operations use this privileged client. Never expose its key.
export const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
    },
});

/** Supabase Auth operations use the public key; never use the service key in a browser. */
export const supabaseAuth = createClient(supabaseUrl, anonKey, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
    },
});

/** Create a per-request Supabase client authenticated with the caller's JWT. */
export function createUserSupabaseClient(accessToken: string) {
    return createClient(supabaseUrl!, anonKey!, {
        global: {
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        },
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    });
}
