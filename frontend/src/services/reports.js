import { getAdminBookings } from "./api.js";

const DAY = 86_400_000;
const ZONE = "Asia/Ho_Chi_Minh";
const DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const HOUR_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE, hour: "2-digit", hourCycle: "h23",
});
export const REPORT_STATUSES = {
  booked: "Đã đặt", checked_in: "Đã check-in", completed: "Hoàn tất",
  cancelled: "Đã hủy", no_show: "Vắng mặt",
};

export function reportDateKey(value = new Date()) {
  const parts = DATE_FORMATTER.formatToParts(new Date(value));
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type).value).join("-");
}

export function shiftReportDate(date, amount) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + amount * DAY).toISOString().slice(0, 10);
}

export function reportRangeError({ start, end }) {
  const valid = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid(start) || !valid(end)) return "Vui lòng chọn đủ ngày bắt đầu và kết thúc hợp lệ.";
  if (start > end) return "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.";
  if ((Date.parse(end) - Date.parse(start)) / DAY >= 31) return "Mỗi báo cáo hỗ trợ tối đa 31 ngày. Vui lòng chọn khoảng ngắn hơn.";
  return "";
}

export function reportPreset(preset, today = reportDateKey()) {
  if (preset === "week") {
    const day = new Date(`${today}T00:00:00Z`).getUTCDay();
    return { start: shiftReportDate(today, -(day === 0 ? 6 : day - 1)), end: today };
  }
  if (preset === "month") return { start: `${today.slice(0, 7)}-01`, end: today };
  return { start: today, end: today };
}

export async function loadBookingReport({ start, end, campusCode = "", signal }) {
  const error = reportRangeError({ start, end });
  if (error) throw new Error(error);
  // The API's date filter is UTC; fetch boundary days then filter by Vietnam time.
  const from = Date.parse(`${start}T00:00:00+07:00`);
  const until = Date.parse(`${shiftReportDate(end, 1)}T00:00:00+07:00`);
  const dates = [];
  for (let day = Math.floor(from / DAY) * DAY; day < until; day += DAY) {
    dates.push(new Date(day).toISOString().slice(0, 10));
  }
  const found = new Map();
  let cursor = 0;
  let fetched = 0;
  async function worker() {
    while (cursor < dates.length) {
      const date = dates[cursor++];
      let offset = 0;
      let expectedTotal;
      const seen = new Set();
      do {
        signal?.throwIfAborted();
        const page = await getAdminBookings({ campusCode, date, offset, limit: 100, signal });
        signal?.throwIfAborted();
        if (!Array.isArray(page.items) || !Number.isInteger(page.total) || page.total < 0 ||
            (expectedTotal !== undefined && page.total !== expectedTotal) ||
            (offset < page.total && page.items.length === 0)) {
          throw new Error("Dữ liệu lượt đặt thay đổi hoặc chưa đầy đủ. Vui lòng tải lại báo cáo.");
        }
        expectedTotal = page.total;
        fetched += page.items.length;
        if (fetched > 10000) throw new Error("Khoảng này có quá nhiều lượt đặt. Vui lòng chọn ít ngày hơn.");
        for (const booking of page.items) {
          const time = Date.parse(booking.starts_at);
          if (seen.has(booking.id) || booking.id == null) throw new Error("Dữ liệu lượt đặt bị trùng hoặc thiếu mã. Vui lòng tải lại báo cáo.");
          seen.add(booking.id);
          if (!Number.isFinite(time) || !Number.isFinite(Date.parse(booking.ends_at)) || Date.parse(booking.ends_at) <= time) {
            throw new Error("Có lượt đặt thiếu thời gian hợp lệ. Không thể tổng hợp báo cáo.");
          }
          if (time >= from && time < until) found.set(booking.id, booking);
        }
        offset += page.items.length;
        if (offset > expectedTotal) throw new Error("Số lượt đặt chưa khớp. Vui lòng tải lại báo cáo.");
      } while (offset < expectedTotal);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, dates.length) }, worker));
  return [...found.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export function summarizeBookings(bookings, { start, end }) {
  const days = [];
  for (let date = start; date <= end; date = shiftReportDate(date, 1)) {
    days.push({ date, CS1: 0, CS3: 0, other: 0, total: 0 });
  }
  const daily = new Map(days.map((day) => [day.date, day]));
  const rooms = new Map();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const counts = Object.fromEntries(Object.keys(REPORT_STATUSES).map((status) => [status, 0]));
  let bookedHours = 0;
  for (const booking of bookings) {
    counts[booking.status] = (counts[booking.status] ?? 0) + 1;
    const day = daily.get(reportDateKey(booking.starts_at));
    if (day) {
      day[booking.campus_code === "CS1" || booking.campus_code === "CS3" ? booking.campus_code : "other"]++;
      day.total++;
    }
    const hour = Number(HOUR_FORMATTER.format(new Date(booking.starts_at)));
    hours[hour].count++;
    const duration = ["booked", "checked_in", "completed"].includes(booking.status)
      ? Math.max(0, (Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 3_600_000) : 0;
    bookedHours += Number.isFinite(duration) ? duration : 0;
    const key = `${booking.campus_code}:${booking.room_id ?? booking.room_code}`;
    if (!rooms.has(key)) rooms.set(key, {
      key, name: booking.room_name, code: booking.room_code, campus: booking.campus_code,
      total: 0, checkedIn: 0, cancelled: 0, noShow: 0, hours: 0,
    });
    const room = rooms.get(key);
    room.total++;
    room.checkedIn += Number(["checked_in", "completed"].includes(booking.status));
    room.cancelled += Number(booking.status === "cancelled");
    room.noShow += Number(booking.status === "no_show");
    room.hours += Number.isFinite(duration) ? duration : 0;
  }
  const checkedIn = counts.checked_in + counts.completed;
  const resolved = checkedIn + counts.no_show;
  return {
    total: bookings.length, checkedIn, counts, bookedHours,
    noShowRate: resolved ? counts.no_show / resolved * 100 : null,
    resolved, days, hours,
    rooms: [...rooms.values()].sort((a, b) => `${a.campus}${a.code}`.localeCompare(`${b.campus}${b.code}`)),
  };
}

export function reportCsv(summary, filters) {
  const escape = (value) => {
    let text = String(value ?? "");
    if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [
    ["BÁO CÁO LƯỢT ĐẶT PHÒNG"],
    ["Từ ngày", filters.start, "Đến ngày", filters.end, "Cơ sở", filters.campusCode || "Tất cả"],
    ["Múi giờ", "Asia/Ho_Chi_Minh", "Phân kỳ theo giờ bắt đầu lượt đặt"],
    ["Cơ sở", "Mã phòng", "Tên phòng", "Tổng lượt", "Đã đến", "Đã hủy", "Vắng mặt", "Giờ đã đặt (không tính hủy/vắng mặt)"],
    ...summary.rooms.map((room) => [room.campus, room.code, room.name, room.total, room.checkedIn, room.cancelled, room.noShow, room.hours.toFixed(2)]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(escape).join(",")).join("\r\n");
}
