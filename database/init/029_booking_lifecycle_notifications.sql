ALTER TABLE bookings ADD COLUMN IF NOT EXISTS booking_kind VARCHAR(20) NOT NULL DEFAULT 'first';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checkin_open_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checkin_deadline TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS released_by VARCHAR(20);

UPDATE bookings SET booking_kind = CASE WHEN created_at >= start_time THEN 'follow_up' ELSE 'first' END
WHERE checkin_deadline IS NULL;
UPDATE bookings SET checkin_open_at = CASE WHEN booking_kind = 'follow_up' THEN created_at ELSE GREATEST(created_at, start_time - INTERVAL '15 minutes') END
WHERE checkin_open_at IS NULL;
UPDATE bookings SET checkin_deadline = CASE WHEN booking_kind = 'follow_up' THEN LEAST(created_at + INTERVAL '15 minutes', end_time) ELSE start_time END
WHERE checkin_deadline IS NULL;

CREATE TABLE IF NOT EXISTS notifications (
    notification_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    booking_id INTEGER REFERENCES bookings(booking_id) ON DELETE SET NULL,
    notification_type VARCHAR(40) NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at TIMESTAMPTZ,
    CONSTRAINT uq_notification_user_booking_type UNIQUE (user_id, booking_id, notification_type)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS staff_read_at TIMESTAMPTZ;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS uq_notification_booking_type;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'uq_notification_user_booking_type'
    ) THEN
        ALTER TABLE notifications ADD CONSTRAINT uq_notification_user_booking_type
            UNIQUE (user_id, booking_id, notification_type);
    END IF;
END $$;

INSERT INTO notifications (
    user_id, booking_id, notification_type, title, message, created_at
)
SELECT staff.user_id, n.booking_id, n.notification_type, n.title, n.message, n.created_at
FROM notifications n
JOIN users owner ON owner.user_id = n.user_id
CROSS JOIN users staff
WHERE owner.role = 'student'
  AND staff.role IN ('librarian', 'admin')
  AND n.booking_id IS NOT NULL
  AND n.notification_type IN (
      'no_show', 'checkin_reminder', 'early_release',
      'staff_early_release', 'auto_complete', 'staff_cancel'
  )
ON CONFLICT (user_id, booking_id, notification_type) DO NOTHING;

UPDATE notifications n
SET title = CASE n.notification_type
        WHEN 'no_show' THEN 'No-show · Booking #' || COALESCE(n.booking_id::text, '?')
        WHEN 'checkin_reminder' THEN 'Sắp đến hạn check-in · Booking #' || COALESCE(n.booking_id::text, '?')
        WHEN 'early_release' THEN 'Đã trả phòng · Booking #' || COALESCE(n.booking_id::text, '?')
        WHEN 'staff_early_release' THEN 'Đã xác nhận trả · Booking #' || COALESCE(n.booking_id::text, '?')
        WHEN 'auto_complete' THEN 'Ca kết thúc · Booking #' || COALESCE(n.booking_id::text, '?')
        WHEN 'staff_cancel' THEN 'Đã hủy · Booking #' || COALESCE(n.booking_id::text, '?')
        ELSE n.title
    END,
    message = CASE n.notification_type
        WHEN 'no_show' THEN 'Quá hạn check-in; phòng đã được giải phóng.'
        WHEN 'checkin_reminder' THEN 'Theo dõi check-in; hệ thống tự chuyển no-show khi hết hạn.'
        WHEN 'early_release' THEN 'Phòng đã sẵn sàng cho lượt tiếp theo.'
        WHEN 'staff_early_release' THEN 'Phòng đã sẵn sàng cho lượt tiếp theo.'
        WHEN 'auto_complete' THEN 'Ca tự kết thúc theo giờ đóng cửa.'
        WHEN 'staff_cancel' THEN 'Lượt đặt đã được thủ thư hủy.'
        ELSE n.message
    END
FROM users staff
WHERE n.user_id = staff.user_id
  AND staff.role IN ('librarian', 'admin')
  AND n.booking_id IS NOT NULL
  AND n.notification_type IN (
      'no_show', 'checkin_reminder', 'early_release',
      'staff_early_release', 'auto_complete', 'staff_cancel'
  );
