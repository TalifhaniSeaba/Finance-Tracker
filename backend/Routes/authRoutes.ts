import { Router } from "express";

import {
  register,
  login,
  logout,
  getCurrentUser,
  updateProfile,
} from "../controllers/authController";


const router = Router();

router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);
router.get("/me", getCurrentUser);
router.patch("/profile", updateProfile);
router.put("/profile", updateProfile);

export default router;
