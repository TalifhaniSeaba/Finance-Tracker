import { Router } from "express";

import {
  register,
  login,
  logout,
  getCurrentUser,
  updateProfile,
} from "../controllers/authController";
import { authLimiter } from "../middleware/rateLimit";


const router = Router();

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/logout", logout);
router.get("/me", getCurrentUser);
router.patch("/profile", updateProfile);
router.put("/profile", updateProfile);

export default router;
