import { useEffect, useMemo, useState } from "react";
import {
  loadBookingReport, reportCsv, reportDateKey, reportPreset,
  reportRangeError, summarizeBookings,
} from "../services/reports.js";
import AuditLogsPanel from "../components/AuditLogsPanel.jsx";
import "../styles/reports.css";

const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const dateLabel = (date) => date.split("-").reverse().join("/");
const icon = (name) => <span className="material-symbols-outlined" aria-hidden="true">{name}</span>;

export default function ReportsPage() {
  const [filters, setFilters] = useState(() => ({ ...reportPreset("week"), campusCode: "" }));
  const [applied, setApplied] = useState(filters);
  const [preset, setPreset] = useState("week");
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState({ status: "loading", bookings: [], error: "", updatedAt: null });
  const [exportError, setExportError] = useState("");
  const validation = reportRangeError(filters);
  const pending = JSON.stringify(filters) !== JSON.stringify(applied);
  const ready = state.status === "ready";
  const summary = useMemo(() => ready ? summarizeBookings(state.bookings, applied) : null, [ready, state.bookings, applied]);
  const peakHours = summary?.hours.filter((hour) => hour.count > 0).sort((a, b) => b.count - a.count || a.hour - b.hour).slice(0, 5) ?? [];

  useEffect(() => {
    const controller = new AbortController();
    loadBookingReport({ ...applied, signal: controller.signal })
      .then((bookings) => {
        if (!controller.signal.aborted) setState({ status: "ready", bookings, error: "", updatedAt: new Date() });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", bookings: [], error: error.message || "Không thể tải báo cáo.", updatedAt: null });
        controller.abort();
      });
    return () => controller.abort();
  }, [applied, retry]);

  function reload(event) {
    event?.preventDefault();
    if (validation) return;
    setExportError("");
    setState({ status: "loading", bookings: [], error: "", updatedAt: null });
    setApplied({ ...filters });
    setRetry((value) => value + 1);
  }

  function choosePreset(value) {
    setPreset(value);
    if (value !== "custom") setFilters((current) => ({ ...current, ...reportPreset(value) }));
  }

  function exportCsv() {
    setExportError("");
    let url;
    try {
      const blob = new Blob([reportCsv(summary, applied)], { type: "text/csv;charset=utf-8;" });
      url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `bao-cao-${applied.campusCode || "tat-ca"}-${applied.start}-${applied.end}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      setExportError("Không thể xuất CSV. Vui lòng thử lại.");
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  const canExport = ready && summary.total > 0 && !pending;
  const dailyMax = Math.max(1, ...(summary?.days.map((day) => day.total) ?? []));
  const campusLabel = applied.campusCode ? `Cơ sở ${applied.campusCode.slice(2)}` : "Tất cả cơ sở";

  return (
    <main className="feature-page reports-page">
      <header className="feature-heading reports-heading">
        <div><p className="eyebrow">THƯ VIỆN UTH / PHÂN TÍCH DỮ LIỆU</p><h1>Thống kê & báo cáo</h1><p>Theo dõi lượt đặt, tình hình nhận phòng và mức khai thác phòng chuyên đề.</p></div>
        <div className="reports-actions">
          <button className="button button--quiet" disabled={!canExport} type="button" onClick={() => window.print()}>{icon("print")}In / lưu PDF</button>
          <button className="button button--primary" disabled={!canExport} type="button" onClick={exportCsv}>{icon("download")}Xuất CSV</button>
        </div>
      </header>

      <form className="feature-panel reports-filters" onSubmit={reload} aria-label="Bộ lọc báo cáo">
        <div className="reports-filter-row"><strong>{icon("tune")}Bộ lọc phân tích</strong>
          <div className="reports-segments" role="group" aria-label="Chọn cơ sở">
            {[["", "Tất cả cơ sở"], ["CS1", "Cơ sở 1"], ["CS3", "Cơ sở 3"]].map(([value, label]) => <button key={value} type="button" aria-pressed={filters.campusCode === value} onClick={() => setFilters((current) => ({ ...current, campusCode: value }))}>{label}</button>)}
          </div>
          <div className="reports-segments" role="group" aria-label="Khoảng thời gian">
            {[["today", "Hôm nay"], ["week", "Tuần này"], ["month", "Tháng này"], ["custom", "Tùy chọn"]].map(([value, label]) => <button key={value} type="button" aria-pressed={preset === value} onClick={() => choosePreset(value)}>{label}</button>)}
          </div>
        </div>
        <div className="reports-date-row">
          <label className="form-field"><span>Từ ngày</span><input type="date" required value={filters.start} onChange={(event) => { setPreset("custom"); setFilters((current) => ({ ...current, start: event.target.value })); }} /></label>
          <label className="form-field"><span>Đến ngày</span><input type="date" required value={filters.end} onChange={(event) => { setPreset("custom"); setFilters((current) => ({ ...current, end: event.target.value })); }} /></label>
          <button className="button button--primary" type="submit" disabled={Boolean(validation)}>{icon("analytics")}{state.status === "loading" ? "Tải lại báo cáo" : "Xem báo cáo"}</button>
          <p>Tối đa 31 ngày · Giờ Việt Nam (UTC+7)<br />Phân kỳ theo thời điểm bắt đầu lượt đặt.</p>
        </div>
        {validation && <p className="feedback feedback--error" role="alert">{validation}</p>}
        {pending && <p className="reports-pending" role="status">Bộ lọc đã thay đổi. Bấm “Xem báo cáo” để cập nhật số liệu.</p>}
      </form>

      <div className="reports-scope"><span>{icon("date_range")}{campusLabel} · {dateLabel(applied.start)} – {dateLabel(applied.end)}</span>
        {state.updatedAt && <span>Cập nhật {new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" }).format(state.updatedAt)}</span>}
      </div>
      {exportError && <p role="alert" className="feedback feedback--error">{exportError}</p>}
      {state.status === "loading" && <section className="feature-panel reports-state" role="status" aria-live="polite">{icon("hourglass_top")}Đang tải và tổng hợp đầy đủ các lượt đặt…</section>}
      {state.status === "error" && <section className="feature-panel reports-state"><p role="alert">{state.error}</p><p>Không hiển thị số liệu chưa đầy đủ hoặc báo cáo cũ.</p><button type="button" className="button button--primary" disabled={Boolean(validation)} onClick={reload}>Thử lại</button></section>}

      {ready && <>
        <div className="reports-metrics">
          <section className="feature-panel"><div><span>Tổng lượt đặt</span>{icon("event_note")}</div><strong>{NUMBER.format(summary.total)}<small> lượt</small></strong><p>Bao gồm mọi trạng thái trong khoảng đã chọn.</p></section>
          <section className="feature-panel"><div><span>Đã đến nhận phòng</span>{icon("how_to_reg")}</div><strong>{NUMBER.format(summary.checkedIn)}<small> lượt</small></strong><p>Gồm lượt đã check-in và đã hoàn tất.</p></section>
          <section className="feature-panel"><div><span>Tỷ lệ vắng mặt</span>{icon("event_busy")}</div><strong>{summary.noShowRate === null ? "—" : NUMBER.format(summary.noShowRate) + "%"}</strong><p>{summary.counts.no_show} vắng / {summary.resolved} lượt có kết quả đến hoặc vắng; không tính đã hủy, đang đặt.</p></section>
          <section className="feature-panel"><div><span>Thời lượng đã đặt</span>{icon("schedule")}</div><strong>{NUMBER.format(summary.bookedHours)}<small> giờ</small></strong><p>Không tính hủy/vắng mặt. Không phải thời gian sử dụng thực tế.</p></section>
        </div>

        {summary.total === 0 && <section className="reports-empty"><span>{icon("query_stats")}</span><div><h2>Chưa có lượt đặt trong khoảng này</h2><p>{applied.campusCode === "CS3" ? "CS3 là không gian tự học chung, không đặt phòng trước. Không có lượt đặt không có nghĩa là không có người sử dụng." : "Thử chọn khoảng ngày hoặc cơ sở khác. Số liệu chỉ phản ánh lượt đặt phòng, không phản ánh toàn bộ lượt đến thư viện."}</p></div></section>}

        <div className="reports-chart-grid">
          <section className="feature-panel reports-daily" aria-labelledby="reports-daily-title">
            <div className="reports-panel-heading"><div><h2 id="reports-daily-title">Xu hướng lượt đặt theo ngày</h2><p>Số lượt bắt đầu trong ngày, bao gồm lượt đã hủy.</p></div><span className="reports-unit">Đơn vị: lượt</span></div>
            <div className="reports-legend"><span><i className="reports-cs1" />Cơ sở 1</span><span><i className="reports-cs3" />Cơ sở 3</span>{summary.days.some((day) => day.other) && <span><i className="reports-other" />Khác</span>}</div>
            <div className="reports-chart-scroll" role="region" tabIndex={0} aria-label="Biểu đồ lượt đặt theo ngày, cuộn ngang để xem thêm">
              <div className="reports-bars" style={{ minWidth: `${Math.max(300, summary.days.length * 54)}px` }}>
                {summary.days.map((day) => <div className="reports-day" role="img" key={day.date} aria-label={`${dateLabel(day.date)}: ${day.total} lượt, CS1 ${day.CS1}, CS3 ${day.CS3}, khác ${day.other}`}>
                  <strong>{day.total}</strong><div className="reports-bar-track">
                    {["CS1", "CS3", "other"].map((campus) => <span key={campus} className={`reports-bar reports-${campus.toLowerCase()}`} style={{ height: `${day[campus] / dailyMax * 100}%` }} title={`${campus}: ${day[campus]} lượt`} />)}
                  </div><span>{day.date.slice(8)}/{day.date.slice(5, 7)}</span>
                </div>)}
              </div>
            </div>
            <p className="reports-footnote">{icon("info")}Biểu đồ lượt đặt, không phải tỷ lệ lấp đầy từ camera.</p>
          </section>

          <section className="feature-panel reports-hours" aria-labelledby="reports-hours-title">
            <h2 id="reports-hours-title">Giờ bắt đầu được đặt nhiều</h2><p>5 khung giờ có nhiều lượt bắt đầu nhất, gồm mọi trạng thái.</p>
            {peakHours.length ? <ol>{peakHours.map(({ hour, count }) => <li key={hour}><div><span>{String(hour).padStart(2, "0")}:00 – {String(hour + 1).padStart(2, "0")}:00</span><strong>{count} lượt</strong></div><div className="reports-hour-track"><span style={{ width: `${count / peakHours[0].count * 100}%` }} /></div></li>)}</ol> : <p className="reports-no-hours">Chưa có lượt đặt để xác định khung giờ.</p>}
            <p className="reports-footnote">{icon("info")}Không dùng để kết luận giờ cao điểm hay tình trạng quá tải thực tế.</p>
          </section>
        </div>

        <section className="feature-panel reports-room-breakdown" aria-labelledby="reports-rooms-title">
          <div className="reports-panel-heading"><div><h2 id="reports-rooms-title">Chi tiết lượt đặt theo phòng</h2><p>Chỉ hiển thị phòng có lượt đặt trong khoảng đã chọn, kể cả phòng đã ngừng hoạt động.</p></div><span className="reports-unit">{summary.rooms.length} phòng có lượt đặt</span></div>
          <div className="reports-table-scroll" role="region" tabIndex={0} aria-label="Bảng chi tiết báo cáo">
            <table><thead><tr><th scope="col">Cơ sở & phòng</th><th scope="col">Tổng lượt</th><th scope="col">Đã đến</th><th scope="col">Đã hủy</th><th scope="col">Vắng mặt</th><th scope="col">Giờ đã đặt</th></tr></thead>
              <tbody>{summary.rooms.map((room) => <tr key={room.key}><th scope="row"><strong>{room.name}</strong><small>{room.campus || "Chưa xác định cơ sở"} · {room.code}</small></th><td>{room.total}</td><td>{room.checkedIn}</td><td>{room.cancelled}</td><td>{room.noShow}</td><td>{NUMBER.format(room.hours)} giờ</td></tr>)}
                {!summary.rooms.length && <tr><td colSpan={6}>Chưa có dữ liệu lượt đặt phù hợp.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="reports-footnote">“Đã đến” gồm check-in và hoàn tất. “Giờ đã đặt” loại trừ hủy/vắng mặt, không đo thời gian ở lại thực tế.</p>
        </section>
      </>}
      <AuditLogsPanel />
      {ready && <>
        <section className="reports-data-note">{icon("sensors_off")}<div><h2>Mật độ & thời gian lưu lại</h2><p>Chưa có dữ liệu lịch sử camera để tính tỷ lệ lấp đầy, lượt phục vụ tại khu tự học hoặc thời gian lưu lại trung bình. Những chỉ số này chưa được đưa vào báo cáo; xem Tổng quan để theo dõi số người hiện tại.</p></div></section>
        <p className="reports-print-note">Báo cáo theo giờ Việt Nam · Ngày xuất {dateLabel(reportDateKey())} · Nguồn: lượt đặt phòng UTH-SeatSense.</p>
      </>}
    </main>
  );
}
