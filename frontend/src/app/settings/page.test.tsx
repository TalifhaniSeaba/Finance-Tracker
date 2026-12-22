import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SettingsPage from "./page";
import { getCurrentUser, updateProfile } from "../services/authServices";
import { supabase } from "../../../lib/supabase";

jest.mock("../components/DashboardNavbar", () => ({ __esModule: true, default: () => null }));
jest.mock("../services/authServices", () => ({
  getCurrentUser: jest.fn(),
  updateProfile: jest.fn(),
}));
jest.mock("../../../lib/supabase", () => ({
  supabase: {
    auth: {
      resetPasswordForEmail: jest.fn(),
      signOut: jest.fn(),
    },
  },
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn() }) }));

describe("SettingsPage", () => {
  beforeEach(() => {
    localStorage.clear();
    jest.mocked(getCurrentUser).mockResolvedValue({
      user: { id: "u1", email: "tali@gmail.com", first_name: "Tali", last_name: "Seaba" },
    });
  });

  it("loads profile details and saves account preferences", async () => {
    jest.mocked(updateProfile).mockResolvedValue({
      user: { id: "u1", email: "tali@gmail.com", first_name: "Tali", last_name: "Seaba" },
    });
    render(<SettingsPage />);
    expect(await screen.findByDisplayValue("Tali")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ first_name: "Tali", last_name: "Seaba" }));
    expect(screen.getByRole("status")).toHaveTextContent("Settings saved.");
  });

  it("offers password reset and logout", async () => {
    jest.mocked(supabase.auth.resetPasswordForEmail).mockResolvedValue({ data: {}, error: null });
    jest.mocked(supabase.auth.signOut).mockResolvedValue({ error: null });
    render(<SettingsPage />);
    await screen.findByDisplayValue("tali@gmail.com");
    fireEvent.click(screen.getByRole("button", { name: "Send password reset email" }));
    await waitFor(() => expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalled());
    expect(screen.getByRole("status")).toHaveTextContent("Password reset email sent.");
  });
});
