import { Request, Response } from "express";
import { createUserSupabaseClient, supabase, supabaseAuth } from "../src/config/supabase";
import { writeAuditLog } from "../services/auditLog";


function extractBearerToken(req: Request): string | null {
  const match = req.headers.authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}


function safeAuthErrorMessage(rawMessage: string | undefined, fallback: string): string {
  const lower = (rawMessage ?? "").toLowerCase();
  if (lower.includes("already registered") || lower.includes("already exists")) {
    return "An account with this email already exists.";
  }
  if (lower.includes("invalid email")) {
    return "Please enter a valid email address.";
  }
  if (lower.includes("password")) {
    return "Password does not meet the minimum requirements.";
  }
  return fallback;
}

export const register = async (req: Request, res: Response) => {
  const { email, password, first_name, last_name } = req.body;

  try {
    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required.",
      });
    }

    const { data, error } = await supabaseAuth.auth.signUp({
      email,
      password,
    });

    if (error || !data.user) {
      if (error) console.error("Registration failed:", error.message);
      return res.status(400).json({
        error: safeAuthErrorMessage(error?.message, "Unable to create your account."),
      });
    }

    const user = data.user;
    const profileClient = data.session?.access_token
      ? createUserSupabaseClient(data.session.access_token)
      : supabase;

    const { error: profileError } = await profileClient.from("profiles").insert([
      {
        id: user.id,
        first_name: first_name || "",
        last_name: last_name || "",
        role: "user",
      },
    ]);

    if (profileError) {
      console.error("Profile creation failed:", profileError.message);
      return res.status(500).json({
        error: "Unable to complete registration. Please try again.",
      });
    }
    await writeAuditLog({ targetUserId: user.id, action: "user_registered", result: "success", request: req });

    return res.status(201).json({
      message: "User registered successfully",
      user: {
        id: user.id,
        email: user.email,
      },
    });
  } catch (err: unknown) {
    console.error("Unexpected registration error:", err);
    return res.status(500).json({
      error: "Unable to complete registration. Please try again.",
    });
  }
};

export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  try {
    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required.",
      });
    }

    const { data, error } = await supabaseAuth.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user || !data.session) {
      if (error) console.error("Login failed:", error.message);
      await writeAuditLog({ action: "login_failure", result: "failure", request: req });
      return res.status(401).json({
        error: "Invalid email or password.",
      });
    }

    await writeAuditLog({ actorId: data.user.id, targetUserId: data.user.id, action: "login_success", result: "success", request: req });

    return res.status(200).json({
      message: "Login successful",
      user: {
        id: data.user.id,
        email: data.user.email,
        role: data.user.app_metadata?.role === "admin" ? "admin" : "user",
      },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  } catch (err: unknown) {
    console.error("Unexpected login error:", err);
    return res.status(500).json({
      error: "Unable to sign in right now. Please try again.",
    });
  }
};

export const logout = async (_req: Request, res: Response) => {
  try {
    const { error } = await supabaseAuth.auth.signOut();

    if (error) {
      console.error("Logout failed:", error.message);
      return res.status(400).json({
        error: "Unable to sign out right now.",
      });
    }

    return res.status(200).json({
      message: "Logged out successfully",
    });
  } catch (err: unknown) {
    console.error("Unexpected logout error:", err);
    return res.status(500).json({
      error: "Unable to sign out right now.",
    });
  }
};


export const getCurrentUser = async (req: Request, res: Response) => {
  try {
    const token = extractBearerToken(req);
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

    const userSupabase = createUserSupabaseClient(token);
    const { data: profile, error: profileError } = await userSupabase
      .from("profiles")
      .select("first_name,last_name,role")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Profile lookup failed:", profileError.message, profileError.code);
    }

    return res.status(200).json({
      user: {
        id: data.user.id,
        email: data.user.email,
        first_name: profile?.first_name ?? "",
        last_name: profile?.last_name ?? "",
        role: data.user.app_metadata?.role === "admin" ? "admin" : "user",
      },
    });
  } catch (error: unknown) {
    console.error("Unexpected user lookup error:", error);
    return res.status(500).json({
      error: "Unable to retrieve account details.",
    });
  }
};

export const updateProfile = async (req: Request, res: Response) => {
  try {
    const token = extractBearerToken(req);
    if (!token) return res.status(401).json({ error: "Authentication required." });

    const { data, error } = await supabaseAuth.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: "Invalid or expired session." });

    const firstName = typeof req.body?.first_name === "string" ? req.body.first_name.trim().slice(0, 60) : "";
    const lastName = typeof req.body?.last_name === "string" ? req.body.last_name.trim().slice(0, 60) : "";
    if (!firstName || !lastName) {
      return res.status(400).json({ error: "First and last name are required." });
    }

    const userSupabase = createUserSupabaseClient(token);
    const { data: profile, error: updateError } = await userSupabase
      .from("profiles")
      .upsert(
        {
          id: data.user.id,
          first_name: firstName,
          last_name: lastName,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select("first_name,last_name,role")
      .single();

    if (updateError) {
      console.error("Profile update failed:", updateError.message, updateError.code);
      return res.status(500).json({ error: "Unable to update your profile." });
    }

    await writeAuditLog({ actorId: data.user.id, targetUserId: data.user.id, action: "profile_updated", result: "success", request: req });

    return res.status(200).json({
      user: {
        id: data.user.id,
        email: data.user.email,
        first_name: profile?.first_name ?? firstName,
        last_name: profile?.last_name ?? lastName,
        role: data.user.app_metadata?.role === "admin" ? "admin" : "user",
      },
    });
  } catch (error: unknown) {
    console.error("Unexpected profile update error:", error);
    return res.status(500).json({ error: "Unable to update your profile." });
  }
};
