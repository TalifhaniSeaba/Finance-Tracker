import { Server as HttpServer } from "http";
import { Server, Socket } from "socket.io";
import { verifyToken } from "../../middleware/authenticate"; 
let io: Server;

export const initSocket = (httpServer: HttpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error("Authentication required."));

      const user = await verifyToken(token);
      if (!user) return next(new Error("Invalid or expired session."));

      socket.data.userId = user.id; 
         next();
    } catch (err) {
      console.error("Socket auth error:", err);
      next(new Error("Unable to verify your session."));
    }
  });

  io.on("connection", (socket: Socket) => {
    socket.join(`user:${socket.data.userId as string}`);
  });

  return io;
};

export const emitToUser = (userId: string, event: string, payload: unknown) => {
  io?.to(`user:${userId}`).emit(event, payload);
};