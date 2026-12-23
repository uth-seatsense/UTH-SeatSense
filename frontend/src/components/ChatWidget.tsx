import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { sendChatMessage } from "../services/api.js";
import LibraryOwl from "./LibraryOwl";
import "../styles/chat-widget.css";

import { DensityCard, QuickBook, type Action, type RoomCard } from "./ChatCards";
type Message = {
  role: "user" | "assistant";
  content: string;
  actions?: Action[];
  warnings?: string[];
  rooms?: RoomCard[];
  citations?: string[];
};
type Position = { right: number; bottom: number };

function constrainPosition(position: Position, width: number, height: number) {
  return {
    right: Math.max(
      12,
      Math.min(position.right, window.innerWidth - width - 12),
    ),
    bottom: Math.max(
      12,
      Math.min(position.bottom, window.innerHeight - height - 12),
    ),
  };
}

function normalizeSuggestedQuestion(value: string) {
  return value
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase()
    .replace(/[.!?？。、]+$/g, "");
}

function actionPath(action: Action) {
  if (action.type === "view_booking") return "/booking";
  if (
    action.type === "view_availability" &&
    Number.isSafeInteger(action.room_id) &&
    action.room_id! > 0
  ) {
    const params = new URLSearchParams({ roomId: String(action.room_id) });
    if (typeof action.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.date)) {
      params.set("date", action.date);
    }
    return `/booking?${params}`;
  }
  if (action.type === "view_my_bookings") return "/my-bookings";
  if (action.type === "view_librarian_bookings") return "/librarian/bookings";
  return null;
}

export default function ChatWidget({ role = "student", studentCode="" }: { role?: string; studentCode?:string }) {
  const [booking,setBooking]=useState<Action|null>(null);
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if(!seconds)return;
    const tick=setTimeout(()=>setSeconds(seconds-1),1000);
    return ()=>clearTimeout(tick);
  },[seconds]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(false);
  const [position, setPosition] = useState<Position>({ right: 24, bottom: 24 });
  const [dragging, setDragging] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1440 : window.innerWidth,
    height: typeof window === "undefined" ? 900 : window.innerHeight,
  }));
  const drag = useRef<{
    pointerId: number;
    x: number;
    y: number;
    origin: Position;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const staff = role === "librarian" || role === "admin";
  const prompts = staff
    ? ["Phòng nào đang mất tín hiệu?", "Xem mật độ phòng CS1", "Ngày mai PCD1 trống giờ nào?", "Quy định check-in QR"]
    : ["Bạn có thể đặt phòng cho tôi ngay bây giờ không?", "Xem mật độ phòng CS1", "Ngày mai PCD1 trống giờ nào?", "Quy định check-in QR", "Lịch đặt của tôi"];
  const askedPrompts = new Set(
    messages
      .filter((message) => message.role === "user")
      .map((message) => normalizeSuggestedQuestion(message.content)),
  );
  const visiblePrompts = prompts.filter(
    (prompt) => !askedPrompts.has(normalizeSuggestedQuestion(prompt)),
  );
  const drawerRight = Math.max(
    12,
    Math.min(position.right, viewport.width - 422),
  );
  const drawerBottom = Math.min(
    position.bottom + 160,
    Math.max(12, viewport.height - 380),
  );
  const floatingStyle = {
    "--chat-right": `${position.right}px`,
    "--chat-bottom": `${position.bottom}px`,
    "--chat-drawer-right": `${drawerRight}px`,
    "--chat-drawer-bottom": `${drawerBottom}px`,
  } as CSSProperties;

  useEffect(() => {
    function resize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const box = launcher.current?.getBoundingClientRect();
      if (box)
        setPosition((current) =>
          constrainPosition(
            current,
            Math.max(box.width, 256),
            Math.max(box.height, 270),
          ),
        );
      drag.current = null;
      setDragging(false);
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(
    () => () => {
      controller.current?.abort();
      clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, busy, open, booking]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  async function send(value: string) {
    const text = value.trim();
    if (!text || text.length > 500 || pending.current || booking || cooldown) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setDraft("");
    const history = messages;
    setMessages((items) => [...items, { role: "user", content: text }]);
    controller.current = new AbortController();
    try {
      const response = await sendChatMessage(text, history, {
        signal: controller.current.signal,
      });
      if (typeof response?.answer !== "string" || !response.answer.trim()) {
        throw new Error("invalid_response");
      }
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content: response.answer,
          rooms: response.room_links ?? [],
          citations: response.citations ?? [],
          actions: Array.isArray(response.suggested_actions)
            ? response.suggested_actions
            : [],
          warnings: Array.isArray(response.warnings)
            ? response.warnings.filter(
                (item: unknown) => typeof item === "string",
              )
            : [],
        },
      ]);
      setCooldown(true);
      timer.current = setTimeout(() => setCooldown(false), 1000);
    } catch (err) {
      if (controller.current.signal.aborted) return;
      const { status, code } = (err ?? {}) as { status?: number; code?: string };
      setError(
        status === 429
          ? "Bạn gửi quá nhiều câu hỏi. Vui lòng chờ để thử lại."
          : status === 504
            ? "Trợ lý phản hồi quá thời gian cho phép. Vui lòng thử lại sau."
            : status === 503
              ? code === "chat_disabled"
                ? "Trợ lý đang được tắt trên máy chủ."
                : code === "chat_unavailable"
                  ? "Trợ lý chưa được cấu hình trên máy chủ."
                  : code === "chat_llm_unavailable"
                    ? "Máy chủ chưa kết nối được với dịch vụ AI. Vui lòng thử lại sau."
                    : code === "chat_data_unavailable"
                      ? "Chưa thể tra cứu dữ liệu thư viện. Bạn có thể hỏi tại quầy thủ thư để biết thêm chi tiết."
                      : "Trợ lý hiện chưa sẵn sàng. Vui lòng thử lại sau."
              : "Không thể kết nối với trợ lý. Vui lòng kiểm tra mạng và thử lại.",
      );
      // Failed turns are not conversation context; keep the question available to retry.
      setMessages(history);
      setDraft(text);
      if (status === 429) {
        const wait=Math.max(1,Number((err as {retryAfterSeconds?:number}).retryAfterSeconds)||60);
        setSeconds(wait);
        setCooldown(true);
        timer.current = setTimeout(() => setCooldown(false), wait * 1000);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="chat-widget" style={floatingStyle}>
      <button
        ref={launcher}
        className={`chat-launcher${dragging ? " is-dragging" : ""}`}
        type="button"
        aria-label={open ? "Đóng Cú thủ thư" : "Mở Cú thủ thư"}
        aria-expanded={open}
        aria-controls="seatsense-chat"
        title="Kéo để di chuyển Cú; Alt + phím mũi tên cũng có thể di chuyển"
        onPointerDown={(event) => {
          if (event.button !== 0 || event.pointerType === "touch") return;
          const box = event.currentTarget.getBoundingClientRect();
          suppressClick.current = false;
          drag.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            origin: position,
            width: Math.max(box.width, 256),
            height: Math.max(box.height, 270),
            moved: false,
          };
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          const current = drag.current;
          if (!current || current.pointerId !== event.pointerId) return;
          const dx = event.clientX - current.x,
            dy = event.clientY - current.y;
          if (!current.moved && Math.hypot(dx, dy) < 5) return;
          current.moved = true;
          suppressClick.current = true;
          setDragging(true);
          setPosition(
            constrainPosition(
              {
                right: current.origin.right - dx,
                bottom: current.origin.bottom - dy,
              },
              current.width,
              current.height,
            ),
          );
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          drag.current = null;
          setDragging(false);
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setDragging(false);
        }}
        onKeyDown={(event) => {
          if (
            !event.altKey ||
            !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
              event.key,
            )
          )
            return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          setPosition((current) =>
            constrainPosition(
              {
                right:
                  current.right +
                  (event.key === "ArrowLeft"
                    ? 20
                    : event.key === "ArrowRight"
                      ? -20
                      : 0),
                bottom:
                  current.bottom +
                  (event.key === "ArrowUp"
                    ? 20
                    : event.key === "ArrowDown"
                      ? -20
                      : 0),
              },
              Math.max(box.width, 256),
              Math.max(box.height, 270),
            ),
          );
        }}
        onClick={(event) => {
          if (suppressClick.current && event.detail !== 0) {
            suppressClick.current = false;
            return;
          }
          suppressClick.current = false;
          open ? close() : setOpen(true);
        }}
      >
        {!open && (
          <span className="chat-character-thought">
            <span className="chat-character-greeting">
              Bạn cần giúp đỡ gì không?
            </span>
          </span>
        )}
        <LibraryOwl className="chat-launcher-avatar" portrait={false} />
        <span className="chat-character-name">Cú thủ thư</span>
      </button>
      {open && (
        <>
          <div className="chat-backdrop" onClick={close} />
          <div
            className="chat-thought-trail"
            aria-hidden="true"
            hidden={drawerBottom !== position.bottom + 160}
          />
          <section
            id="seatsense-chat"
            ref={dialog}
            className="chat-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="chat-title"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                close();
              }
              if (event.key !== "Tab") return;
              const nodes = dialog.current?.querySelectorAll<HTMLElement>(
                "button:not(:disabled), a[href], textarea:not(:disabled)",
              );
              if (!nodes?.length) return;
              const first = nodes[0],
                last = nodes[nodes.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }}
          >
            <header className="chat-header">
              <LibraryOwl className="chat-header-avatar" />
              <div className="chat-header-identity">
                <p>BẠN ĐỒNG HÀNH THƯ VIỆN</p>
                <h2 id="chat-title">Cú thủ thư</h2>
                <span className="chat-automation-note">
                  Trợ lý tự động · UTH-SeatSense
                </span>
              </div>
              <button
                type="button"
                aria-label="Đóng khung chat"
                onClick={close}
              >
                ×
              </button>
            </header>
            <div
              className="chat-log"
              ref={log}
              role="log"
              aria-label="Cuộc trò chuyện"
              aria-live="polite"
            >
              <p className="chat-intro">
                Chào bạn, ghé tìm chỗ học nhé? Mình là Cú, trợ lý tự động của
                thư viện. Bạn có thể hỏi mình về phòng trống hoặc cách check-in.
              </p>
              {messages.map((message, index) => (
                <div
                  key={index}
                  className={`chat-message chat-message--${message.role}`}
                >
                  <span className="chat-author">
                    {message.role === "user"
                      ? "Bạn"
                      : "Cú thủ thư · Trợ lý tự động"}
                  </span>
                  <p>{message.content}</p>
                  {message.citations?.map(c=><small className="owl-source" key={c}>Nguồn · {c}</small>)}
                  {message.rooms?.filter(r=>r.room_type==="free_area").map(r=><DensityCard key={r.room_id} room={r}/>)}
                  {message.rooms?.some(r=>r.room_type==="free_area")&&
                    <button className="owl-refresh" disabled={busy||cooldown||!!booking}
                      onClick={()=>void send("So sánh mật độ CS1 và CS3")}>Cập nhật và so sánh hai cơ sở</button>}
                  {message.warnings?.map((warning, i) => (
                    <p className="chat-warning" key={i}>
                      {warning}
                    </p>
                  ))}
                  {message.actions?.filter(Boolean).map((action, i) => {
                    const room=message.rooms?.find(r=>r.room_id===action.room_id);
                    if(action.type==="book_room"&&!staff&&action.room_id&&action.date&&action.available_shifts?.length)
                      return <button className="chat-action owl-refresh" disabled={busy||!!booking} key={i}
                        onClick={()=>setBooking(action)}>{action.label} · {action.available_shifts.length} ca</button>;
                    const path = action.type==="view_room"&&room?.room_type==="free_area"?"/dashboard":actionPath(action);
                    return path ? (
                      <Link
                        key={i}
                        to={path}
                        className="chat-action"
                        onClick={close}
                      >
                        {room && ["Xem lịch phòng","Đặt phòng ngay","Xem phòng"].includes(action.label||"") ? action.label+" · "+room.label : action.label || "Xem lịch đặt"}
                      </Link>
                    ) : null;
                  })}
                </div>
              ))}
              {booking&&<QuickBook action={booking} studentCode={studentCode} onCancel={()=>setBooking(null)}
                onBooked={content=>{
                  setBooking(null);
                  setMessages(items=>[...items,{role:"assistant",content,actions:[{type:"view_my_bookings", label:"Xem vé QR & Lịch đặt"}]}]);
                }}/>}
              {busy && <p role="status">Trợ lý đang trả lời…</p>}
            </div>
            {!booking&&visiblePrompts.length > 0 && (
              <div className="chat-prompts" aria-label="Câu hỏi gợi ý">
                {visiblePrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={busy || cooldown}
                    onClick={() => void send(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
            {error && (
              <p className="chat-error" role="alert">
                {error} {seconds>0&&seconds+" giây"}
              </p>
            )}
            <form hidden={!!booking}
              className="chat-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send(draft);
              }}
            >
              <label htmlFor="chat-message">Câu hỏi của bạn</label>
              <textarea
                ref={input}
                id="chat-message"
                rows={2}
                maxLength={500}
                value={draft}
                placeholder="Hỏi trợ lý thư viện…"
                readOnly={busy}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void send(draft);
                  }
                }}
              />
              <div>
                <small>{draft.length}/500 · {staff?"Tra cứu thư viện":"Tra cứu & đặt nhanh trong chat"}</small>
                <button
                  type="submit"
                  disabled={busy || cooldown || !draft.trim()}
                >
                  Gửi
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
