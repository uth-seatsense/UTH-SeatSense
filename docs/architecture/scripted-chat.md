# Scripted library chat

`POST /api/v1/chat` keeps the existing authenticated request/response contract.
Set `CHAT_ENABLED=true` and `CHAT_MODE=scripted` (the default mode).
No LLM key or external provider is needed. `CHAT_MODE=llm` explicitly opts into
the existing provider implementation and requires `LLM_API_KEY`.

Supported Vietnamese questions (with or without accents):

- `Xem mật độ phòng CS1`: current database occupancy, optionally CS1/CS3.
- `Ngày mai PCD1 trống giờ nào?`: live booking-calendar gaps for a specific active
  topic room, using Vietnam time (UTC+7), not occupancy or individual seats.
- `PCD1 ngày 15/12/2026 từ 9h đến 11h còn khung giờ nào?`: filter calendar gaps
  by an explicit date and optional time window; DD/MM/YYYY, DD/MM, YYYY-MM-DD,
  today, tomorrow, and the day after tomorrow are supported.
- `Đặt phòng`: active topic rooms with `/booking?roomId=...` links.
- `Quy định check-in QR`: instructions using configured grace period.
- `Quy định đặt phòng`: existing configured policy FAQ.
- `Lịch đặt của tôi`: authenticated user's bookings only.
- `Phòng nào đang mất tín hiệu?`: non-fresh rooms, staff only.

Calendar lookup asks for a day and room code when either is missing. Repeat
both in the next message; conversational follow-up filters are not inferred.
Results use the booking page's displayed 07:30-19:00 window, include configured
booking gaps and minimum duration, omit past times, and respect the configured
advance limit. This window is not a claim about approved library opening hours.
Each suggested link carries the room and date to the booking page. Results are
read-only snapshots, do not hold a room, and do not guarantee user eligibility.

This is keyword/phrase routing, not natural-language AI. Conversation history
does not establish facts, permissions, dates, or follow-up filters. Unrecognized
questions return supported examples. Unknown library policies are not invented.
Configured booking/check-in rules remain provisional pending library approval.
Current occupancy is not a forecast or a guarantee that a booking slot is free.
Stale/offline/unconfirmed counts never become authoritative free-seat numbers.
Booking links do not create bookings; the booking page validates date/time/rules.
All existing authentication, validation, feature flag and rate limits still apply.

Run backend tests:

```sh
python -m pytest tests/test_chat_api.py tests/test_scripted_chat.py -q
```

After changing configuration or backend code:

```sh
docker compose up -d --build backend frontend
```
