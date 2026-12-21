import React from "react";
import { render, screen } from "@testing-library/react";
import HelpPage from "./page";

jest.mock("../components/DashboardNavbar", () => ({ __esModule: true, default: () => null }));

describe("HelpPage", () => {
  it("shows support FAQs and contact actions", () => {
    render(<HelpPage />);
    expect(screen.getByRole("heading", { name: "How can we help?" })).toBeInTheDocument();
    expect(screen.getByText("How do I connect a bank account?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Email support" })).toHaveAttribute("href", expect.stringContaining("mailto:u23657350@tuks.co.za"));
  });
});
