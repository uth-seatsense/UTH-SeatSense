import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    user: { id: 1, display_name: "Nguyễn Văn An", email: "an@ut.edu.vn", role: "student" },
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
  it("shows staff tools instead of student booking history for librarians", async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: 2,
        display_name: "Thủ thư",
        email: "librarian@ut.edu.vn",
        role: "librarian",
      },
      saveProfile,
    });
    vi.mocked(getBookings).mockClear();
    vi.mocked(getPreferences).mockClear();

    mount();

    expect(
      screen.getByRole("heading", { name: "Hồ sơ thủ thư" }),
    ).toBeTruthy();
    expect(await screen.findByRole("link", { name: /Quản lý lượt đặt/ })).toBeTruthy();
    const staffWorkspace = screen.getByRole("region", {
      name: "Không gian làm việc",
    });
    expect(
      within(staffWorkspace).getByRole("link", { name: /Check-in thủ công/ }),
    ).toBeTruthy();
    expect(screen.queryByText(/MSSV/)).toBeNull();
    expect(screen.queryByRole("heading", { name: /Lịch sử đặt phòng/ })).toBeNull();
    expect(getBookings).not.toHaveBeenCalled();
    expect(getPreferences).not.toHaveBeenCalled();
  });

  it("lets a librarian edit their display name without a student ID field", async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: 2,
        display_name: "Thủ thư",
        email: "librarian@ut.edu.vn",
        role: "librarian",
      },
      saveProfile,
    });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Cập nhật hồ sơ" }));
    fireEvent.change(screen.getByLabelText("Họ và tên"), {
      target: { value: "Nguyễn Thủ Thư" },
    });
    expect(screen.queryByLabelText("Mã số sinh viên")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lưu thông tin" }));
    await waitFor(() =>
      expect(saveProfile).toHaveBeenCalledWith({
        display_name: "Nguyễn Thủ Thư",
        student_code: null,
      }),
    );
  });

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
