"use client";

import { useEffect } from "react";
import { useSocket } from "../providers/socketProvider";

export function SocketDebug() {
  const socket = useSocket();

  useEffect(() => {
    if (!socket) return;

    const onConnect = () => console.log("[socket] connected", socket.id);
    const onError = (e: Error) => console.error("[socket] error:", e.message);
    const onAny = (event: string, ...args: unknown[]) =>
      console.log("[socket] event:", event, args);

    socket.on("connect", onConnect);
    socket.on("connect_error", onError);
    socket.onAny(onAny);
    if (socket.connected) onConnect(); 
    return () => {
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
      socket.offAny(onAny);
    };
  }, [socket]);

  return null;
}