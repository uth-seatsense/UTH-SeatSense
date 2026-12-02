import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AccountProfileLink from "../components/AccountProfileLink.jsx";
import { useAuth } from "../auth/AuthContext.jsx";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));

describe("AccountProfileLink", () => {
  it("opens the profile when the avatar is clicked", () => {
    useAuth.mockReturnValue({
      user: { display_name: "Nguyễn Văn An", email: "an@ut.edu.vn" },
    });
    render(
      <MemoryRouter initialEntries={["/booking"]}>
        <Routes>
          <Route path="/booking" element={<AccountProfileLink />} />
          <Route path="/profile" element={<h1>Hồ sơ cá nhân</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link").getAttribute("href")).toBe("/profile");
    fireEvent.click(screen.getByText("VA"));
    expect(screen.getByRole("heading").textContent).toBe("Hồ sơ cá nhân");
  });

  it("does not show an account link when signed out", () => {
    useAuth.mockReturnValue({ user: null });
    render(<MemoryRouter><AccountProfileLink /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
