import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { savingsGoalsController as c } from "../controllers/savingsController";
import { auditUserRequest } from "../services/auditLog";

const router = Router();

router.use(authenticate, auditUserRequest);

router.get("/accounts", c.listAccounts);
router.post("/sync", c.sync);

router.get("/", c.list);
router.post("/", c.create);

router.get("/:id", c.get);
router.patch("/:id", c.update);
router.delete("/:id", c.remove);
router.post("/:id/status", c.setStatus);

router.get("/:id/link-candidates", c.candidates);
router.post("/:id/contributions", c.addContribution);
router.patch("/:id/contributions/:contributionId", c.updateContribution);
router.delete("/:id/contributions/:contributionId", c.removeContribution);

export default router;
