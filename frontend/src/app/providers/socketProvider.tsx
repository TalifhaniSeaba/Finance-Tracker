"use client";
import { createContext, useContext, useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { supabase } from "../../../lib/supabase";
import { getSocket, disconnectSocket } from "../lib/socket";

const SocketContext = createContext<Socket | null>(null);
export const useSocket = () => useContext(SocketContext);

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    let cancelled = false;

    const connect = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session || cancelled) return;
      const s = getSocket();
      if (!s.connected) s.connect();
      setSocket(s);
    };

    connect();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") connect();
      if (event === "SIGNED_OUT") {
        disconnectSocket();
        setSocket(null);
      }
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      disconnectSocket();
      setSocket(null);
    };
  }, []);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}