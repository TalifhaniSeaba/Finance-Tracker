import { apiFetch } from "../lib/api";
import { getCurrentUser, login, signup, updateProfile } from "./authServices";

jest.mock("../lib/api", () => ({ apiFetch: jest.fn() }));

const mockedApiFetch = jest.mocked(apiFetch);

describe("auth services", () => {
    beforeEach(() => mockedApiFetch.mockReset());

    it("sends login credentials to the login endpoint", async () => {
        mockedApiFetch.mockResolvedValue({ message: "Login successful" });
        await login({ email: "tali@gmail.com", password: "password123" });
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email: "tali@gmail.com", password: "password123" }),
        });
    });

    it("sends signup details to the register endpoint", async () => {
        mockedApiFetch.mockResolvedValue({ message: "User registered successfully" });
        await signup({ first_name: "Tali", last_name: "Seaba", email: "tali@gmail.com", password: "password123" });
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ first_name: "Tali", last_name: "Seaba", email: "tali@gmail.com", password: "password123" }),
        });
    });

    it("propagates API errors", async () => {
        mockedApiFetch.mockRejectedValue(new Error("Email address is invalid"));
        await expect(signup({ first_name: "Tali", last_name: "Seaba", email: "invalid", password: "password123" })).rejects.toThrow("Email address is invalid");
    });

    it("loads the current user profile", async () => {
        mockedApiFetch.mockResolvedValue({ user: { id: "u1", email: "tali@gmail.com", first_name: "Tali", last_name: "Seaba" } });
        await getCurrentUser();
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/auth/me");
    });

    it("updates the current user profile", async () => {
        mockedApiFetch.mockResolvedValue({ user: { id: "u1", email: "tali@gmail.com", first_name: "Tali", last_name: "Seaba" } });
        await updateProfile({ first_name: "Tali", last_name: "Seaba" });
        expect(mockedApiFetch).toHaveBeenCalledWith("/api/auth/profile", {
            method: "PATCH",
            body: JSON.stringify({ first_name: "Tali", last_name: "Seaba" }),
        });
    });
});
