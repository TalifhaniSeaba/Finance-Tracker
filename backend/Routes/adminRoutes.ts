import { Router } from "express";
import { authenticate, requireAdmin } from "../middleware/authenticate";
import {
  addSupportNote,
  changeUserStatus,
  listSupportNotes,
  listUserAudit,
  listUsers,
  operationalStatus,
  revokeUserSessions,
  sendPasswordReset,
} from "../controllers/adminController";

const router = Router();
router.use(authenticate, requireAdmin);
router.get("/users", listUsers);
router.get("/users/:userId/audit", listUserAudit);
router.get("/users/:userId/notes", listSupportNotes);
router.post("/users/:userId/notes", addSupportNote);
router.patch("/users/:userId/status", changeUserStatus);
router.post("/users/:userId/revoke-sessions", revokeUserSessions);
router.post("/users/:userId/password-reset", sendPasswordReset);
router.get("/status", operationalStatus);

export default router;
