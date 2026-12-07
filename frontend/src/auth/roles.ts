const STAFF_ROLE_ALIASES = new Set(["admin", "librarian", "staff"]);

export function isStaffRole(role: unknown): boolean {
  return typeof role === "string" && STAFF_ROLE_ALIASES.has(role);
}
