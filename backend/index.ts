import express, { NextFunction, Request, Response } from "express"
import authRoutes from "./Routes/authRoutes"
import accountRoutes from "./Routes/accountRoutes"
import dotenv from "dotenv"
import cors from "cors"
import { handleBanklinkWebhook } from "./controllers/banklinkWebhookController"
import analyticsRoutes from "./Routes/analyticsRoutes"
import { prewarmGeminiModel } from "./services/analyticsServices"
import http from "http";
import budgetRoutes from "./Routes/budgetRoutes";            
import { initSocket } from "./src/socket";

import { emitToUser } from "./src/socket";
import { authenticate, AuthRequest } from "./middleware/authenticate";

import savingsGoalsRoutes from "./Routes/savingGoals";
import { generalLimiter } from "./middleware/rateLimit";
import adminRoutes from "./Routes/adminRoutes";

dotenv.config();
void prewarmGeminiModel();

const app = express();
app.disable("x-powered-by");

app.use(cors({
    origin: (origin, callback) => {
        const allowed = new Set([
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            process.env.FRONTEND_ORIGIN,
            process.env.FRONTEND_URL,
        ].filter((value): value is string => Boolean(value)));
        callback(null, !origin || allowed.has(origin));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true
}));

// Broad abuse protection. This runs before authentication, so it is keyed by IP.
app.use("/api", generalLimiter);

app.post("/dev/socket-ping", authenticate, (req: AuthRequest, res) => {
  emitToUser(req.user!.id, "test:ping", { at: new Date().toISOString() });
  res.json({ ok: true });
});


app.post("/api/webhooks/banklink", express.raw({ type: "application/json", limit: "256kb" }), handleBanklinkWebhook);
// A 10 MiB file expands to about 14 MiB as base64, plus JSON framing.
app.use(express.json({ limit: "14mb" }));

app.use("/api/auth", authRoutes);
app.use("/api/accounts", accountRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use('/api/budgets', budgetRoutes);
app.use("/api/savings-goals", savingsGoalsRoutes);
app.use("/api/admin", adminRoutes);


app.get("/", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Unhandled request error:", err);
  if (res.headersSent) {
    _next(err);
    return;
  }

  const status =
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof err.status === "number" &&
    Number.isInteger(err.status) &&
    err.status >= 400 &&
    err.status <= 599
      ? err.status
      : 500;

  res.status(status).json({
    error: status < 500 ? "Unable to process your request." : "An unexpected server error occurred.",
  });
});

const PORT = process.env.PORT || 5000;

const httpServer = http.createServer(app);
initSocket(httpServer);

httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
