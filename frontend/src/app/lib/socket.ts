import { io, Socket } from "socket.io-client";
import { supabase } from "../../../lib/supabase"; 
let socket: Socket | null = null;

export const getSocket = () => {
  if (!socket) {
    socket = io(process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000", {
      autoConnect: false,
      auth: async (cb) => {
        const { data } = await supabase.auth.getSession();
        cb({ token: data.session?.access_token });
      },
    });
  }
  return socket;
};

export const disconnectSocket = () => {
  socket?.disconnect();
  socket = null;
};