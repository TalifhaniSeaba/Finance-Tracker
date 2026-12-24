import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { createAccount, deleteAccount, listAccountTransactions, listAccounts, startBanklinkConnection, updateAccount, uploadStatement } from "../controllers/accountController";
import { bankSyncLimiter, uploadLimiter } from "../middleware/rateLimit";
import { auditUserRequest } from "../services/auditLog";

const router = Router();

router.use(authenticate, auditUserRequest);
router.get("/", listAccounts);
router.post("/", createAccount);
router.get("/:accountId/transactions", listAccountTransactions);
router.post("/:accountId/statements", uploadLimiter, uploadStatement);
router.patch("/:accountId", updateAccount);
router.delete("/:accountId", deleteAccount);
router.post("/:accountId/banklink/start", bankSyncLimiter, startBanklinkConnection);

export default router;
