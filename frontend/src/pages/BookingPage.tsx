import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import "../styles/booking-figma.css";
import {
  createBooking,
  getBookableRooms,
  getBookingAvailability,
  type AvailabilitySlot,
  type BookingRoom,
} from "../services/bookingApi";

const DISPLAY_STARTS = ["07:30", "09:30", "12:30", "14:30", "16:30"];
const CANDIDATE_STARTS = Array.from({ length: 27 }, (_, index) => {
  const minute = 450 + index * 30;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
});

function toDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localDateTime(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

function formatDate(date: string) {
  if (!date) return "Chọn ngày";
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}

function Icon({ children }: { children: string }) {
  return (
    <span className="material-symbols-outlined" aria-hidden="true">
      {children}
    </span>
  );
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
}

export default function BookingPage() {
  const { user } = useAuth() as {
    user: { display_name?: string; email?: string } | null;
  };
  const today = toDateInputValue(new Date());
  const maxDate = toDateInputValue(new Date(Date.now() + 7 * 86_400_000));
  const [campus, setCampus] = useState("CS1");
  const [date, setDate] = useState(today);
  const [rooms, setRooms] = useState<BookingRoom[]>([]);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [availabilityByRoom, setAvailabilityByRoom] = useState<
    Record<number, AvailabilitySlot[]>
  >({});
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [participants, setParticipants] = useState(2);
  const [studentId, setStudentId] = useState(() => {
    const candidate = user?.email?.split("@")[0] || "";
    return /^[0-9]+$/.test(candidate) ? candidate : "";
  });
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitErrorCode, setSubmitErrorCode] = useState("");
  const [success, setSuccess] = useState("");

  const [search, setSearch] = useState("");
  const [capacity, setCapacity] = useState(0);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [purpose, setPurpose] = useState<"group" | "research" | "discussion">(
    "group",
  );
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = toDateInputValue(tomorrowDate);
  const visibleRooms = useMemo(
    () =>
      rooms.filter(
        (room) =>
          room.capacity >= capacity &&
          `${room.name} ${room.code} ${room.location ?? ""} ${(room.equipment ?? []).map((item) => item.label).join(" ")}`
            .toLocaleLowerCase("vi")
            .includes(search.toLocaleLowerCase("vi")) &&
          amenities.every((key) => room.amenities?.includes(key)),
      ),
    [rooms, search, capacity, amenities],
  );
  function clearFeedback() {
    setSubmitError("");
    setSubmitErrorCode("");
    setSuccess("");
  }
  function chooseRoom(id: number, start = "") {
    setRoomId(id);
    setStartTime(start);
    clearFeedback();
  }
  function chooseDate(value: string) {
    setDate(value);
    setStartTime("");
    clearFeedback();
  }
  useEffect(() => {
    if (!visibleRooms.some((room) => room.id === roomId)) {
      setRoomId(visibleRooms[0]?.id ?? null);
      setStartTime("");
    }
  }, [visibleRooms, roomId]);
  const selectedRoom = rooms.find((room) => room.id === roomId) ?? null;
  const selectedStart =
    date && startTime ? localDateTime(date, startTime) : null;
  const selectedEnd = selectedStart
    ? new Date(selectedStart.getTime() + durationMinutes * 60_000)
    : null;
  const maxParticipants = Math.min(6, selectedRoom?.capacity ?? 6);

  const slotsByRoom = useMemo(
    () =>
      Object.fromEntries(
        rooms.map((room) => [
          room.id,
          CANDIDATE_STARTS.map((start) => {
            const startsAt = localDateTime(date, start);
            const endsAt = new Date(
              startsAt.getTime() + durationMinutes * 60_000,
            );
            const end = `${String(endsAt.getHours()).padStart(2, "0")}:${String(endsAt.getMinutes()).padStart(2, "0")}`;
            const past = startsAt.getTime() <= now;
            const available =
              !past &&
              startsAt.getTime() <= now + 7 * 86_400_000 &&
              end <= "21:00" &&
              (availabilityByRoom[room.id] ?? []).some(
                (slot) =>
                  startsAt >= new Date(slot.starts_at) &&
                  endsAt <= new Date(slot.ends_at),
              );
            return { start, end, available, past };
          }),
        ]),
      ),
    [rooms, availabilityByRoom, date, durationMinutes, now],
  );
  const timeSlots = roomId === null ? [] : (slotsByRoom[roomId] ?? []);
  const selectedSlotAvailable =
    !loadingAvailability &&
    timeSlots.some((slot) => slot.start === startTime && slot.available);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoadingRooms(true);
    setLoadError("");
    setRooms([]);
    setRoomId(null);
    setAvailabilityByRoom({});
    setStartTime("");

    getBookableRooms(campus, controller.signal)
      .then((items) => {
        if (!active) return;
        const topicRooms = items.filter(
          (room) => room.is_active && room.room_type === "topic_room",
        );
        setRooms(topicRooms);
        setRoomId(topicRooms[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (active && (error as Error)?.name !== "AbortError")
          setLoadError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setLoadingRooms(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [campus, retryCount]);

  useEffect(() => {
    if (!rooms.length || !date) {
      setAvailabilityByRoom({});
      return;
    }
    const controller = new AbortController();
    setLoadingAvailability(true);
    setLoadError("");
    setAvailabilityByRoom({});
    setStartTime("");
    Promise.all(
      rooms.map(async (room) => {
        const response = await getBookingAvailability(
          room.id,
          date,
          controller.signal,
        );
        return [room.id, response.slots] as const;
      }),
    )
      .then((entries) => {
        if (!controller.signal.aborted)
          setAvailabilityByRoom(Object.fromEntries(entries));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(getErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingAvailability(false);
      });
    return () => controller.abort();
  }, [rooms, date, retryCount]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSubmitErrorCode("");
    setSuccess("");
    if (
      !selectedRoom ||
      !selectedStart ||
      !selectedEnd ||
      !selectedSlotAvailable ||
      selectedStart.getTime() <= Date.now()
    ) {
      setSubmitError("Vui lòng chọn phòng và khung giờ còn trống.");
      return;
    }
    if (!/^[0-9]+$/.test(studentId)) {
      setSubmitError("Vui lòng nhập MSSV (chỉ gồm chữ số).");
      return;
    }
    if (participants < 2 || participants > maxParticipants) {
      setSubmitError(
        `Số người phải từ 2 đến ${maxParticipants}, phù hợp sức chứa phòng.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const booking = await createBooking({
        roomId: selectedRoom.id,
        startsAt: selectedStart.toISOString(),
        endsAt: selectedEnd.toISOString(),
        participantCount: participants,
        studentCode: studentId,
        purpose,
      });
      setSuccess(
        `Đặt phòng thành công · Mã lượt đặt #${booking.id} · ${selectedRoom.name}, ${formatDate(date)}, ${startTime}–${timeSlots.find((slot) => slot.start === startTime)?.end}.`,
      );
    } catch (error) {
      setSubmitError(getErrorMessage(error));
      const code = (error as { code?: string })?.code ?? "";
      setSubmitErrorCode(code);
      if (code === "booking_conflict") {
        try {
          const latest = await getBookingAvailability(selectedRoom.id, date);
          setAvailabilityByRoom((current) => ({
            ...current,
            [selectedRoom.id]: latest.slots,
          }));
        } catch {
          // Keep the conflict visible if refreshing availability also fails.
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fp-shell">
      <aside className="fp-sidebar">
        <Link className="fp-brand" to="/dashboard">
          <span>
            <Icon>school</Icon>
          </span>
          <div>
            <strong>UTH-SeatSense</strong>
            <small>Đại học Giao thông Vận tải</small>
          </div>
        </Link>
        <nav aria-label="Điều hướng chính">
          <Link to="/dashboard">
            <Icon>dashboard</Icon>Tổng quan
          </Link>
          <Link className="active" to="/booking" aria-current="page">
            <Icon>meeting_room</Icon>Đặt phòng học
          </Link>
          <Link to="/my-bookings">
            <Icon>history</Icon>Lịch đặt
          </Link>
        </nav>
        <div className="fp-side-bottom">
          <Link to="/checkin">
            <Icon>help</Icon>Hỗ trợ & Hướng dẫn
          </Link>
          <Link to="/profile">
            <Icon>settings</Icon>Cài đặt tài khoản
          </Link>
        </div>
      </aside>
      <div className="fp-workspace">
        <header className="fp-topbar">
          <label className="fp-search">
            <Icon>search</Icon>
            <input
              type="search"
              aria-label="Tìm phòng"
              placeholder="Tìm theo tên phòng, tầng, thiết bị..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Link className="fp-map" to="/dashboard">
            <Icon>map</Icon>Sơ đồ trường
          </Link>
          <a
            className="fp-portal"
            href="https://portal.ut.edu.vn"
            target="_blank"
            rel="noreferrer"
          >
            <Icon>school</Icon>Cổng Portal UTH<Icon>open_in_new</Icon>
          </a>
          <div className="fp-notification">
            <button
              aria-label="Thông báo đặt phòng"
              aria-expanded={noticesOpen}
              onClick={() => setNoticesOpen((value) => !value)}
            >
              <Icon>notifications</Icon>
            </button>
            {noticesOpen && (
              <div className="fp-notification-panel">
                <strong>Thông báo đặt phòng</strong>
                <p>
                  Check-in trong 15 phút từ giờ bắt đầu. Bạn có thể hủy trước ít
                  nhất 30 phút tại trang Lịch đặt.
                </p>
                <Link to="/my-bookings">Xem lịch đặt của tôi →</Link>
              </div>
            )}
          </div>
        </header>
        <main className="fp-content">
          <header className="fp-heading">
            <label className="fp-campus">
              <span className="fp-sr-only">Cơ sở</span>
              <select
                aria-label="Cơ sở"
                value={campus}
                onChange={(event) => {
                  setCampus(event.target.value);
                  clearFeedback();
                }}
              >
                <option value="CS1">Cơ sở 1</option>
                <option value="CS3">Cơ sở 3</option>
              </select>
            </label>
            <h1>
              {campus === "CS1"
                ? "Cơ sở 1 (Số 2 Võ Oanh - Thư viện B301A)"
                : "Cơ sở 3"}{" "}
              - Đặt &amp; Quản lý Phòng Chuyên Đề
            </h1>
            <span className="fp-room-count">
              <i />
              {rooms.length} Phòng Chuyên đề
            </span>
            <p>
              Khu vực phòng học nhóm và nghiên cứu chuyên đề chuyên sâu tại Thư
              viện {campus === "CS1" ? "Cơ sở Võ Oanh" : "Cơ sở 3"}. Kiểm soát
              ra vào tự động bằng mã QR thông minh UTH.
            </p>
          </header>
          <section
            className="fp-filters"
            aria-label="Lọc phòng và ngày sử dụng"
          >
            <div className="fp-filter-main">
              <div>
                <label className="fp-filter-title" htmlFor="booking-date">
                  <Icon>calendar_month</Icon>Chọn ngày học
                </label>
                <div className="fp-date-tabs">
                  <button
                    type="button"
                    aria-pressed={date === today}
                    className={date === today ? "active" : ""}
                    disabled={submitting}
                    onClick={() => chooseDate(today)}
                  >
                    Hôm nay {today.split("-").reverse().join("/")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={date === tomorrow}
                    className={date === tomorrow ? "active" : ""}
                    disabled={submitting}
                    onClick={() => chooseDate(tomorrow)}
                  >
                    Ngày mai {tomorrow.split("-").slice(1).reverse().join("/")}
                  </button>
                  <label
                    className={`fp-date-custom ${date !== today && date !== tomorrow ? "active" : ""}`}
                    title="Chọn ngày khác"
                  >
                    <Icon>edit_calendar</Icon>
                    <input
                      id="booking-date"
                      aria-label="Ngày sử dụng"
                      type="date"
                      min={today}
                      max={maxDate}
                      value={date}
                      onChange={(event) => {
                        if (event.target.value) chooseDate(event.target.value);
                      }}
                    />
                  </label>
                </div>
                {date !== today && date !== tomorrow && (
                  <small className="fp-custom-date">{formatDate(date)}</small>
                )}
              </div>
              <label className="fp-capacity">
                <span className="fp-filter-title">
                  <Icon>groups</Icon>Sức chứa phòng
                </span>
                <select
                  aria-label="Sức chứa phòng"
                  value={capacity}
                  onChange={(event) => setCapacity(Number(event.target.value))}
                >
                  <option value={0}>Tất cả phòng chuyên đề</option>
                  <option value={6}>Từ 6 người</option>
                  <option value={10}>Từ 10 người</option>
                  <option value={12}>Từ 12 người</option>
                </select>
              </label>
            </div>
            <div className="fp-amenities">
              <strong>
                <Icon>devices</Icon>Thiết bị cần thiết:
              </strong>
              {[
                ["air_conditioning", "Điều hòa trung tâm"],
                ["screen", 'Màn hình TV 65"'],
                ["whiteboard", "Bảng kính viết bút"],
                ["hdmi", "Cổng HDMI / Type-C"],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className={amenities.includes(key) ? "active" : ""}
                >
                  <input
                    type="checkbox"
                    checked={amenities.includes(key)}
                    onChange={() =>
                      setAmenities((current) =>
                        current.includes(key)
                          ? current.filter((item) => item !== key)
                          : [...current, key],
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>
          {loadError && (
            <div className="fp-error" role="alert">
              {loadError}{" "}
              <button
                onClick={() => setRetryCount((value) => value + 1)}
                type="button"
              >
                Thử lại
              </button>
            </div>
          )}
          {submitError && (
            <p
              className={`fp-error ${submitErrorCode === "booking_conflict" ? "fp-conflict" : ""}`}
              role="alert"
            >
              {submitError}
            </p>
          )}
          {success && (
            <p className="fp-success" role="status">
              {success} <Link to="/my-bookings">Xem lịch đặt →</Link>
            </p>
          )}
          {loadingRooms ? (
            <p className="fp-state" role="status">
              Đang tải danh sách phòng…
            </p>
          ) : !loadError && rooms.length === 0 ? (
            <p className="fp-state" role="status">
              Cơ sở {campus} hiện chưa có phòng chuyên đề khả dụng.
            </p>
          ) : (
            !loadError && (
              <div className="fp-columns">
                <section
                  className="fp-room-list"
                  aria-label="Danh sách phòng chuyên đề"
                >
                  {visibleRooms.map((room, index) => {
                    const slots = (slotsByRoom[room.id] ?? []).filter(
                      (slot) =>
                        DISPLAY_STARTS.includes(slot.start) ||
                        (room.id === roomId && slot.start === startTime),
                    );
                    const isSelected = room.id === roomId;
                    const openCount = slots.filter(
                      (slot) => slot.available,
                    ).length;
                    return (
                      <article
                        key={room.id}
                        className={`fp-room-card ${isSelected ? "selected" : ""}`}
                      >
                        <button
                          className="fp-room-select"
                          disabled={submitting}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => chooseRoom(room.id)}
                        >
                          <span
                            className={`fp-room-code ${index % 2 ? "blue" : ""}`}
                          >
                            <small>
                              MÃ
                              <br />
                              PHÒNG
                            </small>
                            <strong>{room.code.replace("PCD", "CĐ-0")}</strong>
                          </span>
                          <span className="fp-room-information">
                            <span className="fp-room-title">
                              <strong>{room.name}</strong>
                              <code>
                                {campus}-{room.code}
                              </code>
                            </span>
                            <span className="fp-room-status">
                              <i />
                              {loadingAvailability
                                ? "Đang kiểm tra lịch phòng"
                                : openCount
                                  ? "Có khung giờ trống để đặt"
                                  : "Không còn ca phù hợp"}
                            </span>
                            <span className="fp-room-capacity">
                              <Icon>groups</Icon>Sức chứa tối đa:{" "}
                              <b>{room.capacity} người</b>
                            </span>
                            <span className="fp-room-location">
                              <Icon>meeting_room</Icon>
                              {room.location ||
                                room.building ||
                                "Vị trí chưa cập nhật"}{" "}
                              · Cơ sở{" "}
                              {room.campus_code?.replace("CS", "") ||
                                campus.replace("CS", "")}{" "}
                              {campus === "CS1" ? "Võ Oanh" : ""}
                            </span>
                          </span>
                          <span className="fp-open-count">
                            <i />
                            {loadingAvailability
                              ? "Đang tải lịch"
                              : `Trống ${openCount}/${slots.length} khung giờ`}
                          </span>
                        </button>
                        <div className="fp-equipment">
                          {room.equipment?.length ? (
                            room.equipment.map((item) => (
                              <span key={item.label}>
                                <Icon>{item.icon}</Icon>
                                {item.label}
                              </span>
                            ))
                          ) : (
                            <span>
                              <Icon>info</Icon>Thông tin thiết bị đang cập nhật
                            </span>
                          )}
                        </div>
                        <div className="fp-slot-heading">
                          <strong>
                            Lịch trống chi tiết các khung giờ (
                            {date.split("-").reverse().join("/")}):
                          </strong>
                          <span>
                            {isSelected && startTime
                              ? `Đang chọn: ${startTime} - ${timeSlots.find((slot) => slot.start === startTime)?.end}`
                              : "Bấm vào khung giờ để chọn"}
                          </span>
                        </div>
                        {loadingAvailability ? (
                          <p className="fp-state" role="status">
                            Đang kiểm tra khung giờ…
                          </p>
                        ) : (
                          <>
                            <div
                              className="fp-slots"
                              role="group"
                              aria-label={`Khung giờ ${room.name}`}
                            >
                              {slots.map((slot) => (
                                <button
                                  key={slot.start}
                                  type="button"
                                  disabled={!slot.available || submitting}
                                  aria-pressed={
                                    isSelected && startTime === slot.start
                                  }
                                  aria-label={`${room.name} ${slot.start} đến ${slot.end} ${slot.available ? "còn trống" : "không khả dụng"}`}
                                  className={`${isSelected && startTime === slot.start ? "selected" : ""} ${slot.past ? "past" : ""}`}
                                  onClick={() =>
                                    chooseRoom(room.id, slot.start)
                                  }
                                >
                                  <strong>
                                    {slot.start} - {slot.end}
                                  </strong>
                                  <small>
                                    {slot.past
                                      ? "Đã qua giờ"
                                      : !slot.available
                                        ? "Không khả dụng"
                                        : isSelected && startTime === slot.start
                                          ? "Đang chọn"
                                          : "Trống (Đặt ngay)"}
                                  </small>
                                </button>
                              ))}
                            </div>
                            {!openCount && isSelected && (
                              <p className="fp-no-slots">
                                Không còn khung giờ phù hợp trong ngày đã chọn.
                              </p>
                            )}
                          </>
                        )}
                      </article>
                    );
                  })}
                  {!visibleRooms.length && (
                    <div className="fp-state">
                      <h2>Không tìm thấy phòng phù hợp</h2>
                      <p>
                        Thử thay đổi sức chứa, thiết bị hoặc từ khóa tìm kiếm.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearch("");
                          setCapacity(0);
                          setAmenities([]);
                        }}
                      >
                        Xóa bộ lọc
                      </button>
                    </div>
                  )}
                </section>
                <aside className="fp-reservation">
                  <header>
                    <Icon>confirmation_number</Icon>
                    <h2>Thông tin phiếu đặt phòng</h2>
                    <span>
                      Bước
                      <br />
                      1/2
                    </span>
                  </header>
                  <form onSubmit={submit}>
                    <div className="fp-selected-room">
                      <span className="fp-selected-code">
                        {campus}-<br />
                        {selectedRoom?.code || "—"}
                      </span>
                      <p className="fp-selected-eyebrow">
                        CƠ SỞ {campus.replace("CS", "")} • PHÒNG ĐÃ CHỌN
                      </p>
                      <strong>
                        {selectedRoom?.name || "Chọn phòng"} ({campus}-
                        {selectedRoom?.code})
                      </strong>
                      <p>
                        {selectedRoom?.location || selectedRoom?.building} (Sức
                        chứa tối đa: {selectedRoom?.capacity})
                      </p>
                      <div className="fp-selected-controls">
                        <label>
                          Đổi phòng:
                          <select
                            aria-label="Đổi phòng"
                            value={roomId ?? ""}
                            disabled={submitting}
                            onChange={(event) =>
                              chooseRoom(Number(event.target.value))
                            }
                          >
                            <option value="" disabled>
                              Ch?n ph?ng
                            </option>
                            {visibleRooms.map((room) => (
                              <option key={room.id} value={room.id}>
                                {room.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Khung giờ chọn:
                          <select
                            aria-label="Khung giờ chọn"
                            value={startTime}
                            disabled={loadingAvailability || submitting}
                            onChange={(event) => {
                              setStartTime(event.target.value);
                              clearFeedback();
                            }}
                          >
                            <option value="">Chọn khung giờ</option>
                            {timeSlots
                              .filter((slot) => slot.available)
                              .map((slot) => (
                                <option key={slot.start} value={slot.start}>
                                  {slot.start} - {slot.end}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                      <p className="fp-date-summary">
                        <Icon>calendar_month</Icon>Ngày sử dụng:{" "}
                        <strong>{formatDate(date)}</strong>
                      </p>
                    </div>
                    <label className="fp-field">
                      <span>Mục đích sử dụng phòng chuyên đề</span>
                      <select
                        aria-label="Mục đích sử dụng"
                        value={purpose}
                        onChange={(event) =>
                          setPurpose(event.target.value as typeof purpose)
                        }
                      >
                        <option value="group">Học nhóm Đồ án môn học</option>
                        <option value="research">Nghiên cứu chuyên đề</option>
                        <option value="discussion">Thảo luận nhóm</option>
                      </select>
                    </label>
                    <label className="fp-field">
                      <span>Thời lượng phiên học</span>
                      <select
                        aria-label="Thời lượng"
                        value={durationMinutes}
                        disabled={submitting}
                        onChange={(event) => {
                          setDurationMinutes(Number(event.target.value));
                          setStartTime("");
                          clearFeedback();
                        }}
                      >
                        {[30, 60, 90, 120].map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {minutes} phút
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="fp-field">
                      <span>
                        Số lượng sinh viên tham gia{" "}
                        <small>Quy định: 2 - {maxParticipants} người</small>
                      </span>
                      <span className="fp-number">
                        <input
                          aria-label="Số người tham gia"
                          type="number"
                          min={2}
                          max={maxParticipants}
                          value={participants}
                          disabled={submitting}
                          onChange={(event) =>
                            setParticipants(Number(event.target.value))
                          }
                          required
                        />
                        <small>sinh viên</small>
                      </span>
                    </label>
                    <label className="fp-field">
                      <span>
                        MSSV người đặt <small>Bắt buộc · Chỉ nhập chữ số</small>
                      </span>
                      <input
                        aria-label="MSSV người đặt"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]+"
                        required
                        value={studentId}
                        disabled={submitting}
                        onChange={(event) =>
                          setStudentId(
                            event.target.value.replace(/[^0-9]/g, ""),
                          )
                        }
                        placeholder="Nhập MSSV..."
                      />
                    </label>
                    <div className="fp-policy">
                      <Icon>gavel</Icon>
                      <div>
                        <strong>
                          Quy định Phòng Chuyên Đề Thư viện{" "}
                          {campus === "CS1" ? "B301A (CS1)" : "(CS3)"}:
                        </strong>
                        <ul>
                          <li>
                            Trưởng nhóm quét mã QR từ giờ bắt đầu đến 15 phút
                            sau.
                          </li>
                          <li>
                            Đảm bảo số lượng từ 2 đến {maxParticipants} sinh
                            viên theo quy định hiện tại.
                          </li>
                          <li>
                            Tắt toàn bộ thiết bị điện tử, Smart TV và điều hòa
                            trước khi bàn giao lại ca.
                          </li>
                        </ul>
                      </div>
                    </div>
                    <button
                      className="fp-submit"
                      disabled={
                        submitting ||
                        loadingAvailability ||
                        !selectedSlotAvailable ||
                        Boolean(success)
                      }
                      type="submit"
                    >
                      <Icon>qr_code_scanner</Icon>
                      {submitting
                        ? "Đang gửi đặt phòng…"
                        : "Xác nhận đặt phòng & Nhận mã QR"}
                    </button>
                    <p className="fp-form-note">
                      QR được lấy tại <Link to="/my-bookings">Lịch đặt</Link>{" "}
                      sau khi đặt thành công. MSSV và mục đích được lưu cùng
                      phiếu đặt; tài khoản đăng nhập xác định người sở hữu.
                    </p>
                  </form>
                </aside>
              </div>
            )
          )}
        </main>
        <footer className="fp-footer">
          Hệ thống Quản lý Không gian Thư viện Thông minh UTH-SeatSense ©{" "}
          {new Date().getFullYear()} Trường Đại học Giao thông Vận tải Thành phố
          Hồ Chí Minh
        </footer>
      </div>
    </div>
  );
}
