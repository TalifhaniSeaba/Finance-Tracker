import { Request, Response, NextFunction } from "express";
import { supabaseAuth } from "../src/config/supabase";
import type { User } from "@supabase/supabase-js";


export interface AuthRequest extends Request {
  user?: User;
}

export const verifyToken = async (token: string): Promise<User | null> => {
  const { data, error } = await supabaseAuth.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
};

export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        error: "Authentication required.",
      });
    }

    const token = authHeader.replace("Bearer ", "").trim();
    if (!token) {
      return res.status(401).json({
        error: "Authentication required.",
      });
    }

    const { data, error } = await supabaseAuth.auth.getUser(token);

    if (error || !data.user) {
      return res.status(401).json({
        error: "Invalid or expired session.",
      });
    }

    req.user = data.user;

    next();
  } catch (err: unknown) {
    console.error("Authentication error:", err);
    return res.status(500).json({
      error: "Unable to verify your session. Please try again.",
    });
  }
};
