import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "../pages/ProfilePage.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import { getBookings } from "../services/api.js";
import { getPreferences, updatePreferences } from "../services/profileApi.js";

vi.mock("../auth/AuthContext.jsx", () => ({ useAuth: vi.fn() }));
vi.mock("../services/api.js", () => ({
  getBookings: vi.fn(),
  isMockEnabled: () => false,
}));
vi.mock("../services/profileApi.js", () => ({
  getPreferences: vi.fn(),
  updatePreferences: vi.fn(),
  getPersonalDashboard: vi.fn(),
}));

const saveProfile = vi.fn();
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({
    user: { id: 1, display_name: "Nguyễn Văn An", email: "an@ut.edu.vn" },
    saveProfile,
  });
  vi.mocked(getBookings).mockResolvedValue([]);
  vi.mocked(getPreferences).mockResolvedValue({
    reminder: true,
    release: false,
  });
  saveProfile.mockReset();
  saveProfile.mockResolvedValue({});
});
function mount() {
  render(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  );
}

describe("connected profile", () => {
  it("loads and persists notification preferences through the API", async () => {
    vi.mocked(updatePreferences).mockResolvedValue({
      reminder: false,
      release: false,
    });
    mount();
    const checkbox = screen.getByRole("checkbox", { name: /Nhắc giờ hẹn/ });
    await waitFor(() => expect(checkbox.checked).toBe(true));
    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(updatePreferences).toHaveBeenCalledWith({
        reminder: false,
        release: false,
      }),
    );
    expect(
      await screen.findByText("Đã lưu tùy chọn thông báo vào tài khoản."),
    ).toBeTruthy();
    expect(checkbox.checked).toBe(false);
  });

  it("does not report success or change persisted values on a failed save", async () => {
    vi.mocked(updatePreferences).mockRejectedValue(new Error("Server offline"));
    mount();
    const checkbox = screen.getByRole("checkbox", { name: /Nhắc giờ hẹn/ });
    await waitFor(() => expect(checkbox.checked).toBe(true));
    fireEvent.click(checkbox);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(checkbox.checked).toBe(true);
    expect(
      screen.queryByText("Đã lưu tùy chọn thông báo vào tài khoản."),
    ).toBeNull();
  });

  it("saves name and student code without changing email or role", async () => {
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Chỉnh sửa thông tin" }),
    );
    fireEvent.change(screen.getByLabelText("Họ và tên"), {
      target: { value: "Nguyễn An" },
    });
    fireEvent.change(screen.getByLabelText("Mã số sinh viên"), {
      target: { value: "2151010245" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thông tin" }));
    await waitFor(() =>
      expect(saveProfile).toHaveBeenCalledWith({
        display_name: "Nguyễn An",
        student_code: "2151010245",
      }),
    );
    expect(await screen.findByText("Đã cập nhật hồ sơ.")).toBeTruthy();
  });
});
