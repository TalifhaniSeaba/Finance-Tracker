import { io } from "socket.io-client";
import { createClient } from "@supabase/supabase-js";

async function main() {
  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data, error } = await supabase.auth.signInWithPassword({
    email: process.env.TEST_EMAIL!,
    password: process.env.TEST_PASSWORD!,
  });
  if (error) throw error;

  const socket = io("http://localhost:5000", {
    auth: { token: data.session.access_token },
  });

  socket.on("connect", () => console.log("connected", socket.id));
  socket.on("connect_error", (e) => console.error("rejected:", e.message));
  socket.onAny((event, ...args) => console.log( event, args));

  


}


main();