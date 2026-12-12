import AppSidebar from "../components/AppSidebar.tsx";
import AppTopbar from "../components/AppTopbar.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { getRoomById } from "../services/api.js";
import "../styles/booking-figma.css";
import {
  createBooking,
  getBookableRooms,
  getBookingAvailability,
  type AvailabilitySlot,
  type BookingRoom,
} from "../services/bookingApi";

const CLOSING_TIME = "19:30";
const MIN_PARTICIPANTS = 6;
const CANDIDATE_STARTS = [450, 570, 690, 810, 930, 1050].map((minute) => {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
});

function toDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function libraryDateInputValue(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function addCalendarDays(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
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
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(`${date}T12:00:00+07:00`));
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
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
    user: { display_name?: string; email?: string; student_code?: string } | null;
  };
  const [searchParams] = useSearchParams();
  const today = libraryDateInputValue(new Date());
  const maxDate = addCalendarDays(today, 7);
  const requestedDate = searchParams.get("date") || "";
  const validRequestedDate =
    /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) &&
    toDateInputValue(new Date(`${requestedDate}T12:00:00`)) === requestedDate &&
    requestedDate >= today && requestedDate <= maxDate;
  const [campus, setCampus] = useState("CS1");
  const [date, setDate] = useState(validRequestedDate ? requestedDate : today);
  const datePickerRef = useRef<HTMLInputElement>(null);
  const [rooms, setRooms] = useState<BookingRoom[]>([]);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [availabilityByRoom, setAvailabilityByRoom] = useState<
    Record<number, AvailabilitySlot[]>
  >({});
  const [startTime, setStartTime] = useState("");
  const durationMinutes = 120;
  const [participantInput, setParticipantInput] = useState(String(MIN_PARTICIPANTS));
  const participants = Number(participantInput);
  const [studentId, setStudentId] = useState(() => {
    const candidate = user?.student_code || user?.email?.split("@")[0] || "";
    return /^[0-9]+$/.test(candidate) ? candidate : "";
  });
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitErrorTone, setSubmitErrorTone] = useState<"warning" | "error">("warning");
  const [success, setSuccess] = useState("");
  const [bookingNoticeOpen, setBookingNoticeOpen] = useState(false);
  const [shortSlotWarning, setShortSlotWarning] = useState("");
  const [shortSlotConfirmed, setShortSlotConfirmed] = useState(false);
  const bookingFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (validRequestedDate) {
      setDate(requestedDate);
      setStartTime("");
    }
  }, [requestedDate, validRequestedDate]);
  const requestedRoomId = Number(searchParams.get("roomId")) || null;
  useEffect(() => {
    if (!requestedRoomId || !Number.isSafeInteger(requestedRoomId) || requestedRoomId < 1) return;
    const controller = new AbortController();
    getRoomById(requestedRoomId, { signal: controller.signal })
      .then((room) => {
        if (!controller.signal.aborted && ["CS1", "CS3"].includes(room?.campus_code)) {
          setCampus(room.campus_code);
        }
      })
      .catch(() => {
        // The normal room list remains usable if a suggestion is no longer available.
      });
    return () => controller.abort();
  }, [requestedRoomId]);
  useEffect(() => {
    if (requestedRoomId && rooms.some((room) => room.id === requestedRoomId)) {
      setRoomId(requestedRoomId);
      setStartTime("");
    }
  }, [requestedRoomId, rooms]);
  const [search, setSearch] = useState(searchParams.get("q") || "");
  useEffect(() => { setSearch(searchParams.get("q") || ""); }, [searchParams]);
  const [purpose, setPurpose] = useState<"group" | "research" | "discussion">(
    "group",
  );
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setAvailabilityRefresh((value) => value + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const tomorrow = addCalendarDays(today, 1);
  const visibleRooms = useMemo(
    () =>
      rooms.filter(
        (room) =>
          `${room.name} ${room.code} ${room.location ?? ""} ${(room.equipment ?? []).map((item) => item.label).join(" ")}`
            .toLocaleLowerCase("vi")
            .includes(search.toLocaleLowerCase("vi")),
      ),
    [rooms, search],
  );
  function clearFeedback() {
    setSubmitError("");
    setSubmitErrorTone("warning");
    setSuccess("");
    setBookingNoticeOpen(false);
    setShortSlotWarning("");
    setShortSlotConfirmed(false);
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
  function openDatePicker() {
    const picker = datePickerRef.current;
    if (!picker) return;
    const nativePicker = picker as HTMLInputElement & { showPicker?: () => void };
    if (nativePicker.showPicker) nativePicker.showPicker();
    else picker.click();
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
  const maxParticipants = selectedRoom?.capacity ?? MIN_PARTICIPANTS;
  const participantError =
    participants < MIN_PARTICIPANTS
      ? `Cần ít nhất ${MIN_PARTICIPANTS} sinh viên để mượn phòng.`
      : !Number.isInteger(participants)
        ? "Vui lòng nhập số sinh viên là số nguyên."
        : participants > maxParticipants
          ? `Phòng này chỉ chứa tối đa ${maxParticipants} sinh viên.`
          : "";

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
            const shiftStillOpen = endsAt.getTime() > now && endsAt.getTime() - now >= 5 * 60_000;
            const available =
              shiftStillOpen &&
              date <= maxDate &&
              end <= CLOSING_TIME &&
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
  }, [rooms, date, retryCount, availabilityRefresh]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSubmitErrorTone("warning");
    setSuccess("");
    setBookingNoticeOpen(false);
    setShortSlotWarning("");
    if (
      !selectedRoom ||
      !selectedStart ||
      !selectedEnd ||
      !selectedSlotAvailable ||
      selectedEnd.getTime() <= Date.now() ||
      selectedEnd.getTime() - Date.now() < 5 * 60_000
    ) {
      setSubmitError("Vui lòng chọn phòng và khung giờ còn trống.");
      setBookingNoticeOpen(true);
      return;
    }
    if (!/^[0-9]+$/.test(studentId)) {
      setSubmitError("Vui lòng nhập MSSV (chỉ gồm chữ số).");
      setBookingNoticeOpen(true);
      return;
    }
    if (!Number.isInteger(participants) || participants < MIN_PARTICIPANTS || participants > maxParticipants) {
      setSubmitError(
        `Số người phải từ ${MIN_PARTICIPANTS} đến ${maxParticipants}, phù hợp sức chứa phòng.`,
      );
      setBookingNoticeOpen(true);
      return;
    }

    const timeRemaining = selectedEnd.getTime() - Date.now();
    if (timeRemaining < 30 * 60_000 && !shortSlotConfirmed) {
      const returnBefore = timeSlots.find((slot) => slot.start === startTime)?.end ?? time(selectedEnd.toISOString());
      setShortSlotWarning(`Ca này còn dưới 30 phút. Bạn vẫn có thể đặt; vui lòng trả phòng trước ${returnBefore}.`);
      setBookingNoticeOpen(true);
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
        `Đặt phòng thành công · Mã lượt đặt #${booking.id} · ${selectedRoom.name}, ${formatDate(date)}, ${formatTime(booking.starts_at)}–${formatTime(booking.ends_at)}.`,
      );
      setBookingNoticeOpen(true);
    } catch (error) {
      const code = (error as { code?: string })?.code ?? "";
      const timedOut = error instanceof Error && /timeout|timed out|network|fetch/i.test(error.message);
      const warningCodes = [
        "booking_conflict",
        "booking_too_late",
        "booking_advance_limit",
        "invalid_booking_time",
        "participant_limit_exceeded",
      ];
      setSubmitErrorTone(warningCodes.includes(code) ? "warning" : "error");
      setSubmitError(
        code === "daily_limit_exceeded"
          ? `Bạn đã đạt giới hạn lượt đặt của ngày ${formatDate(date)}.`
          : timedOut
            ? "Chưa nhận được phản hồi từ máy chủ. Hãy kiểm tra Lịch đặt trước khi thử lại để tránh đặt trùng."
            : getErrorMessage(error),
      );
      setBookingNoticeOpen(true);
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

  function closeBookingNotice() {
    setBookingNoticeOpen(false);
    setShortSlotWarning("");
    setShortSlotConfirmed(false);
  }

  function confirmShortSlotBooking() {
    setShortSlotConfirmed(true);
    setShortSlotWarning("");
    setBookingNoticeOpen(false);
    window.setTimeout(() => bookingFormRef.current?.requestSubmit(), 0);
  }

  return (
    <div className="fp-shell uth-app-shell">
      <AppSidebar />
      <div className="fp-workspace uth-app-workspace">
        <AppTopbar />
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
                : "Cơ sở 3"}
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
            aria-label="Chọn ngày sử dụng"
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
                      ref={datePickerRef}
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
                <small className="fp-date-range-hint">
                  Chọn ngày từ hôm nay đến {formatDate(maxDate)} (tối đa 7 ngày) bằng biểu tượng lịch.
                </small>
                {date !== today && date !== tomorrow && (
                  <small className="fp-custom-date">{formatDate(date)}</small>
                )}
              </div>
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
                  {visibleRooms.map((room) => {
                    const slots = (slotsByRoom[room.id] ?? []).filter(
                      (slot) => slot.end <= CLOSING_TIME,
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
                          <span className="fp-room-code">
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
                                  className={`${isSelected && startTime === slot.start ? "selected" : ""} ${slot.past && !slot.available ? "past" : ""}`}
                                  onClick={() =>
                                    chooseRoom(room.id, slot.start)
                                  }
                                >
                                  <strong>
                                    {slot.start} - {slot.end}
                                  </strong>
                                  <small>
                                    {slot.past && slot.available
                                      ? "Đang diễn ra · nhận đặt nhanh"
                                      : slot.past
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
                        Thử thay đổi từ khóa tìm kiếm.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearch("");
                        }}
                      >
                        Xóa tìm kiếm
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
                  <form ref={bookingFormRef} onSubmit={submit}>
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
                              Chọn phòng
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
                      <button
                        type="button"
                        className="fp-date-summary"
                        aria-label={`Đổi ngày sử dụng, hiện chọn ${formatDate(date)}`}
                        onClick={openDatePicker}
                      >
                        <Icon>calendar_month</Icon>Ngày sử dụng:{" "}
                        <strong>{formatDate(date)}</strong>
                      </button>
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
                    <p className="fp-form-note">Mỗi ca kéo dài 2 giờ; tối đa một lượt chưa hủy cho mỗi ngày sử dụng. Hủy lượt sẽ trả quota của ngày đó.</p>
                    {selectedEnd && selectedEnd.getTime() - now < 30 * 60_000 && selectedEnd.getTime() > now && (
                      <p className="fp-notice fp-notice--warning" role="status"><Icon>warning</Icon>Ca này còn dưới 30 phút. Bạn vẫn có thể đặt; vui lòng trả phòng trước {timeSlots.find((slot) => slot.start === startTime)?.end}.</p>
                    )}
                    <label className="fp-field">
                      <span>
                        Số lượng sinh viên tham gia{" "}
                        <small>Quy định: {MIN_PARTICIPANTS} - {maxParticipants} người</small>
                      </span>
                      <span className={`fp-number ${participantError ? "fp-number-invalid" : ""}`}>
                        <input
                          aria-label="Số người tham gia"
                          type="number"
                          min={MIN_PARTICIPANTS}
                          max={maxParticipants}
                          value={participantInput}
                          aria-invalid={Boolean(participantError)}
                          aria-describedby={participantError ? "booking-participant-error" : undefined}
                          disabled={submitting}
                          onChange={(event) => {
                            const value = event.target.value.replace(/^0+(?=\d)/, "");
                            event.target.value = value;
                            setParticipantInput(value);
                            clearFeedback();
                          }}
                          required
                        />
                        <small>sinh viên</small>
                      </span>
                      <small
                        id="booking-participant-error"
                        className="fp-field-error"
                        aria-live="polite"
                      >
                        {participantError}
                      </small>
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
                            Ca đặt trước: quét từ 15 phút trước đến đúng giờ
                            bắt đầu. Ca nhận thêm: quét trong 15 phút từ lúc đặt.
                          </li>
                          <li>
                            Đảm bảo số lượng từ {MIN_PARTICIPANTS} đến {maxParticipants} sinh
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
      {bookingNoticeOpen && (success || submitError || shortSlotWarning) && (
        <div
          className="fp-notice-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeBookingNotice();
          }}
        >
          <section
            className={`fp-notice-dialog fp-notice-dialog--${success ? "success" : shortSlotWarning ? "warning" : submitErrorTone}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="booking-notice-title"
            aria-describedby="booking-notice-message"
          >
            <button
              className="fp-notice-close"
              type="button"
              aria-label="Đóng thông báo"
              onClick={closeBookingNotice}
            >
              <Icon>close</Icon>
            </button>
            <div className="fp-notice-dialog-icon" aria-hidden="true">
              <Icon>{success ? "check" : shortSlotWarning || submitErrorTone === "warning" ? "warning" : "close"}</Icon>
            </div>
            <h2 id="booking-notice-title">
              {success ? "Đặt phòng thành công" : shortSlotWarning ? "Lưu ý thời gian trả phòng" : "Đặt phòng không thành công"}
            </h2>
            <p id="booking-notice-message">{success || shortSlotWarning || submitError}</p>
            <div className="fp-notice-dialog-actions">
              {success && <Link to="/my-bookings">Xem lịch đặt</Link>}
              {shortSlotWarning ? (
                <>
                  <button type="button" onClick={() => { closeBookingNotice(); setStartTime(""); }}>Chọn ca khác</button>
                  <button type="button" onClick={confirmShortSlotBooking}>Tiếp tục đặt</button>
                </>
              ) : (
                <button type="button" onClick={closeBookingNotice}>{success ? "Đóng" : "Đã hiểu"}</button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
