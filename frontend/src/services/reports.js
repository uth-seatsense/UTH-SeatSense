import { getAdminBookings, getDashboardPeopleFlow } from "./api.js";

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
  if ((Date.parse(end) - Date.parse(start)) / DAY >= 366) return "Mỗi báo cáo hỗ trợ tối đa 1 năm. Vui lòng chọn khoảng ngắn hơn.";
  return "";
}

export function reportPreset(preset, today = reportDateKey()) {
  if (preset === "week") {
    const day = new Date(`${today}T00:00:00Z`).getUTCDay();
    return { start: shiftReportDate(today, -(day === 0 ? 6 : day - 1)), end: today };
  }
  if (preset === "month") return { start: `${today.slice(0, 7)}-01`, end: today };
  if (preset === "year") return { start: `${today.slice(0, 4)}-01-01`, end: today };
  return { start: today, end: today };
}

export async function loadBookingReport({ start, end, campusCode = "", signal }) {
  const error = reportRangeError({ start, end });
  if (error) throw new Error(error);
  const from = Date.parse(`${start}T00:00:00+07:00`);
  const until = Date.parse(`${shiftReportDate(end, 1)}T00:00:00+07:00`);
  const found = new Map();
  let offset = 0;
  let expectedTotal;
  do {
    signal?.throwIfAborted();
    const page = await getAdminBookings({ campusCode, startDate: start, endDate: end, offset, limit: 100, signal });
    signal?.throwIfAborted();
    if (!Array.isArray(page.items) || !Number.isInteger(page.total) || page.total < 0 ||
        (expectedTotal !== undefined && page.total !== expectedTotal) ||
        (offset < page.total && page.items.length === 0)) {
      throw new Error("Dữ liệu lượt đặt thay đổi hoặc chưa đầy đủ. Vui lòng tải lại báo cáo.");
    }
    expectedTotal = page.total;
    if (expectedTotal > 10000) throw new Error("Khoảng này có quá nhiều lượt đặt để tổng hợp báo cáo.");
    for (const booking of page.items) {
      const time = Date.parse(booking.starts_at);
      if (booking.id == null || found.has(booking.id)) throw new Error("Dữ liệu lượt đặt bị trùng hoặc thiếu mã. Vui lòng tải lại báo cáo.");
      if (!Number.isFinite(time) || !Number.isFinite(Date.parse(booking.ends_at)) || Date.parse(booking.ends_at) <= time) {
        throw new Error("Có lượt đặt thiếu thời gian hợp lệ. Không thể tổng hợp báo cáo.");
      }
      if (time >= from && time < until) found.set(booking.id, booking);
    }
    offset += page.items.length;
    if (offset > expectedTotal) throw new Error("Số lượt đặt chưa khớp. Vui lòng tải lại báo cáo.");
  } while (offset < expectedTotal);
  return [...found.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

export function loadPeopleFlowReport({ start, end, campusCode = "", signal }) {
  return getDashboardPeopleFlow({
    startDate: start,
    endDate: end,
    campusCode,
    signal,
  });
}

export function summarizeBookings(bookings, { start, end }) {
  const days = [];
  for (let date = start; date <= end; date = shiftReportDate(date, 1)) {
    days.push({ date, CS1: 0, CS3: 0, other: 0, total: 0 });
  }
  const daily = new Map(days.map((day) => [day.date, day]));
  const months = new Map();
  for (const day of days) {
    const key = day.date.slice(0, 7);
    if (!months.has(key)) months.set(key, { date: `${key}-01`, CS1: 0, CS3: 0, other: 0, total: 0 });
  }
  const rooms = new Map();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const counts = Object.fromEntries(Object.keys(REPORT_STATUSES).map((status) => [status, 0]));
  const participantCounts = { total: 0, attended: 0, noShow: 0, cancelled: 0, booked: 0 };
  let bookedHours = 0;
  for (const booking of bookings) {
    counts[booking.status] = (counts[booking.status] ?? 0) + 1;
    const participants = Number.isInteger(booking.participant_count)
      ? Math.max(0, booking.participant_count)
      : 0;
    participantCounts.total += participants;
    if (["checked_in", "completed"].includes(booking.status)) participantCounts.attended += participants;
    if (booking.status === "no_show") participantCounts.noShow += participants;
    if (booking.status === "cancelled") participantCounts.cancelled += participants;
    if (booking.status === "booked") participantCounts.booked += participants;
    const day = daily.get(reportDateKey(booking.starts_at));
    if (day) {
      const campus = booking.campus_code === "CS1" || booking.campus_code === "CS3" ? booking.campus_code : "other";
      day[campus]++;
      day.total++;
      const month = months.get(day.date.slice(0, 7));
      month[campus]++;
      month.total++;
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
    total: bookings.length, checkedIn, counts, bookedHours, participantCounts,
    noShowRate: resolved ? counts.no_show / resolved * 100 : null,
    resolved, days, months: [...months.values()], hours,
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

function xmlEscape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function spreadsheetColumn(index) {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  }
  return name;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const [name, content] of Object.entries(files)) {
    const filename = encoder.encode(name);
    const data = encoder.encode(content);
    const checksum = crc32(data);
    const localHeader = new Uint8Array(30 + filename.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 33, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, filename.length, true);
    localHeader.set(filename, 30);
    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + filename.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 33, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, filename.length, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(filename, 46);
    centralParts.push(centralHeader);
    localOffset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, centralParts.length, true);
  endView.setUint16(10, centralParts.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);
  return new Blob([...localParts, ...centralParts, endRecord], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function reportXlsx(summary, filters) {
  const rows = [
    ["BÁO CÁO LƯỢT ĐẶT PHÒNG"],
    ["Từ ngày", filters.start, "Đến ngày", filters.end, "Cơ sở", filters.campusCode || "Tất cả"],
    ["Múi giờ", ZONE, "Phân kỳ theo giờ bắt đầu lượt đặt"],
    ["Cơ sở", "Mã phòng", "Tên phòng", "Tổng lượt", "Đã đến", "Đã hủy", "Vắng mặt", "Giờ đã đặt (không tính hủy/vắng mặt)"],
    ...summary.rooms.map((room) => [room.campus, room.code, room.name, room.total, room.checkedIn, room.cancelled, room.noShow, room.hours]),
  ];
  const lastRow = rows.length;
  const worksheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${spreadsheetColumn(columnIndex)}${rowIndex + 1}`;
      const style = rowIndex === 0 ? ' s="1"' : rowIndex === 3 ? ' s="2"' : rowIndex > 3 && columnIndex === 7 ? ' s="3"' : "";
      if (typeof value === "number" && Number.isFinite(value)) {
        return `<c r="${ref}"${style}><v>${value}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="28" customHeight="1"' : ""}>${cells}</row>`;
  }).join("");

  return zipStore({
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Chi tiết phòng" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "xl/styles.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="16"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF006B5D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:H${lastRow}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols><col min="1" max="1" width="12" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/><col min="3" max="3" width="30" customWidth="1"/><col min="4" max="7" width="13" customWidth="1"/><col min="8" max="8" width="42" customWidth="1"/></cols><sheetData>${worksheetRows}</sheetData><autoFilter ref="A4:H${lastRow}"/><mergeCells count="1"><mergeCell ref="A1:H1"/></mergeCells><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>`,
  });
}
