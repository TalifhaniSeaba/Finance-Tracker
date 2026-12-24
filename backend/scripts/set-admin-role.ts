import { supabase } from "../src/config/supabase";

async function main() {
const userId = process.env.TARGET_USER_ID;
const role = process.env.TARGET_ROLE;

if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
  throw new Error("Set TARGET_USER_ID to the UUID of the intended account.");
}
if (role !== "admin" && role !== "user") {
  throw new Error("Set TARGET_ROLE to admin or user.");
}

const { data, error } = await supabase.auth.admin.getUserById(userId);
if (error || !data.user) throw new Error("Could not find the target account.");

const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
  app_metadata: { ...data.user.app_metadata, role },
});
if (updateError) throw new Error("Could not update the trusted administrator role.");

console.log(`Role ${role} assigned to ${userId}. The user must sign out and sign in again.`);
}

main().catch(() => {
  console.error("Could not update the administrator role.");
  process.exitCode = 1;
});
