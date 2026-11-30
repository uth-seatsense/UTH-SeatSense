import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../src/auth/AuthContext.jsx";
import { getCurrentUser } from "../src/services/api.js";
vi.mock("../src/services/api.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/api.js")>()),
  getCurrentUser: vi.fn(),
}));
function Probe() {
  const { user, status } = useAuth();
  return (
    <p>
      {status}:{user?.email ?? "none"}
    </p>
  );
}
afterEach(() => {
  sessionStorage.clear();
});
describe("Real authentication isolation", () => {
  it("does not accept a cached mock profile as a real login", () => {
    sessionStorage.setItem(
      "seatsense_mock_user",
      JSON.stringify({ email: "mock@ut.edu.vn" }),
    );
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(screen.getByText("unauthenticated:none")).toBeTruthy();
    expect(getCurrentUser).not.toHaveBeenCalled();
  });
  it("validates a real access token with auth/me", async () => {
    sessionStorage.setItem("seatsense_access_token", "real-test-token");
    sessionStorage.setItem(
      "seatsense_mock_user",
      JSON.stringify({ email: "old-mock@ut.edu.vn" }),
    );
    vi.mocked(getCurrentUser).mockResolvedValue({ email: "real@ut.edu.vn" });
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(
      await screen.findByText("authenticated:real@ut.edu.vn"),
    ).toBeTruthy();
  });
});
