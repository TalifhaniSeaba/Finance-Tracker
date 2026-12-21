import { apiFetch } from "../lib/api";
import {
    LoginRequest,
    loginResponse,
    SignupRequest,
    SignupResponse,
} from "../types/auth";

export async function login(
    credentials: LoginRequest
): Promise<loginResponse> {

    return apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
    });
}

export async function signup(
    credentials: SignupRequest
): Promise<SignupResponse> {

    return apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(credentials),
    });
}

export type CurrentUser = {
    id: string;
    email: string;
    first_name?: string;
    last_name?: string;
    role?: string;
};

export function getCurrentUser(): Promise<{ user: CurrentUser }> {
    return apiFetch("/api/auth/me");
}

export function updateProfile(input: { first_name: string; last_name: string }): Promise<{ user: CurrentUser }> {
    return apiFetch("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify(input),
    });
}
