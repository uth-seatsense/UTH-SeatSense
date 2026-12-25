import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DownloadPage from "../pages/DownloadPage";

vi.mock("../components/AppSidebar", () => ({ default: () => null }));
vi.mock("../components/AppTopbar", () => ({ default: () => null }));

describe("Trang tải ứng dụng", () => {
  it("chỉ cung cấp liên kết tải APK với tên cố định", () => {
    render(<DownloadPage />);
    const apk = screen.getByRole("link", { name: "Tải APK" });
    expect(apk.getAttribute("href")).toBe("/UTH-SeatSense.apk");
    expect(apk.getAttribute("download")).toBe("UTH-SeatSense.apk");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("Sắp ra mắt")).toBeTruthy();
  });
});
