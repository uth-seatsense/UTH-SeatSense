export function isStaffRole(role: unknown): boolean {
  return role === "librarian" || role === "admin";
}
