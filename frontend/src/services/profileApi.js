import { getCurrentUser, isMockEnabled, requestApi } from "./api.js";
import fixtures from "../../mocks/my-bookings.json";

export async function updateProfile(profile) {
  if (!isMockEnabled())
    return requestApi("auth/me", { method: "PATCH", body: profile });
  const user = { ...(await getCurrentUser()), ...profile };
  sessionStorage.setItem("seatsense_mock_user", JSON.stringify(user));
  return user;
}

export async function getPreferences({ signal } = {}) {
  if (!isMockEnabled()) return requestApi("auth/me/preferences", { signal });
  const user = await getCurrentUser();
  return (
    JSON.parse(
      sessionStorage.getItem(`seatsense_mock_preferences_${user.id}`) || "null",
    ) || { reminder: true, release: true }
  );
}

export async function updatePreferences(preferences) {
  if (!isMockEnabled())
    return requestApi("auth/me/preferences", {
      method: "PATCH",
      body: preferences,
    });
  const user = await getCurrentUser();
  sessionStorage.setItem(
    `seatsense_mock_preferences_${user.id}`,
    JSON.stringify(preferences),
  );
  return preferences;
}

export async function getPersonalDashboard({ signal } = {}) {
  if (!isMockEnabled()) return requestApi("dashboard/me", { signal });
  const now = Date.now();
  return {
    total_bookings: fixtures.length,
    completed: fixtures.filter((item) => item.status === "completed").length,
    no_shows: fixtures.filter((item) => item.status === "no_show").length,
    attendance_rate: 50,
    upcoming: fixtures
      .filter((item) => ["booked", "checked_in"].includes(item.status))
      .map((item) => ({
        ...item,
        starts_at: new Date(now + item.offset_minutes * 60000).toISOString(),
        ends_at: new Date(
          now + (item.offset_minutes + 120) * 60000,
        ).toISOString(),
      })),
    notifications: [],
  };
}
