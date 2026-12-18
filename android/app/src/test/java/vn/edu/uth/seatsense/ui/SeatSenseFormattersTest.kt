package vn.edu.uth.seatsense.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uth.seatsense.data.AvailabilitySlot
import vn.edu.uth.seatsense.data.Booking
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset

class SeatSenseFormattersTest {
    @Test
    fun densityAppearance_handlesAllFourStatuses_andOverCapacity() {
        val low = SeatSenseFormatters.densityAppearance(20, 100, "fresh", "low")
        assertEquals(20, low.percent)
        assertEquals(80, low.availableSeats)
        assertEquals(DensityTone.Low, low.tone)

        val legacyMedium = SeatSenseFormatters.densityAppearance(35, 60, "fresh", "vua")
        assertEquals(25, legacyMedium.availableSeats)
        assertEquals(DensityTone.Medium, legacyMedium.tone)

        val overCap = SeatSenseFormatters.densityAppearance(
            currentCount = 15,
            capacity = 12,
            occupancyStatus = "fresh",
            crowdLevel = "high",
            overCapacity = true,
            serverAvailableSeats = 0,
        )
        assertEquals(125, overCap.percent)
        assertEquals(0, overCap.availableSeats)
        assertEquals(DensityTone.Full, overCap.tone)
        assertTrue(overCap.pillLabel.contains("Quá tải"))
        assertTrue(overCap.summaryLabel.contains("Quá tải"))

        val stale = SeatSenseFormatters.densityAppearance(25, 60, "stale")
        assertNull(stale.percent)
        assertNull(stale.availableSeats)
        assertEquals("Dữ liệu cũ", stale.pillLabel)
        assertEquals(DensityTone.Medium, stale.tone)

        val offline = SeatSenseFormatters.densityAppearance(10, 50, "offline")
        assertNull(offline.percent)
        assertNull(offline.availableSeats)
        assertEquals("Mất kết nối", offline.pillLabel)
        assertEquals(DensityTone.Unavailable, offline.tone)

        val insufficient = SeatSenseFormatters.densityAppearance(null, 50, "insufficient")
        assertNull(insufficient.percent)
        assertNull(insufficient.availableSeats)
        assertEquals("Chưa có dữ liệu", insufficient.pillLabel)
        assertEquals(DensityTone.Unavailable, insufficient.tone)
    }

    @Test
    fun generatePresetSlots_marksPastAndBookedSlotsCorrectly() {
        val zone = ZoneOffset.ofHours(7)
        val date = LocalDate.of(2026, 12, 1)
        val now = OffsetDateTime.of(2026, 12, 1, 10, 0, 0, 0, zone)
        val ownBooking = Booking(
            id = 9,
            roomId = 2,
            roomName = "Phòng Chuyên Đề 1",
            participantCount = 7,
            status = "booked",
            startsAt = OffsetDateTime.of(2026, 12, 1, 13, 30, 0, 0, zone).toString(),
            endsAt = OffsetDateTime.of(2026, 12, 1, 15, 30, 0, 0, zone).toString(),
        )

        val slots = SeatSenseFormatters.generatePresetSlots(
            date = date,
            now = now,
            existingBookings = listOf(ownBooking),
            roomId = 2,
            zoneId = zone,
        )

        assertEquals(6, slots.size)
        assertEquals(SlotState.Past, slots[0].state) // 07:30-09:30
        assertEquals(SlotState.Available, slots[1].state) // 09:30-11:30 ongoing follow-up >= 5m remaining
        assertTrue(slots[1].isFollowUp)
        assertEquals(SlotState.Available, slots[2].state) // 11:30-13:30
        assertFalse(slots[2].isFollowUp)
        assertEquals(SlotState.BookedByUser, slots[3].state) // 13:30-15:30
        assertEquals(SlotState.Available, slots[4].state) // 15:30-17:30

        val restricted = SeatSenseFormatters.generatePresetSlots(
            date = date,
            now = now,
            existingBookings = emptyList(),
            roomId = 2,
            zoneId = zone,
            availabilityWindows = listOf(
                AvailabilitySlot(
                    startsAt = OffsetDateTime.of(2026, 12, 1, 11, 30, 0, 0, zone).toString(),
                    endsAt = OffsetDateTime.of(2026, 12, 1, 13, 30, 0, 0, zone).toString(),
                ),
            ),
        )
        assertEquals(SlotState.Available, restricted[2].state) // 11:30-13:30 inside server window
        assertEquals(SlotState.Busy, restricted[3].state) // blocked by server window
    }

    @Test
    fun generatePresetSlots_disablesBusySlotsAndResolvesUtcQueryDates() {
        val zone = ZoneOffset.ofHours(7)
        val date = LocalDate.of(2026, 12, 5)
        val now = OffsetDateTime.of(2026, 12, 5, 9, 0, 0, 0, zone)
        // Booking 12:00-13:00 (+07:00) padded by 15m => busy 11:45-13:15 (+07:00),
        // which overlaps 11:30-13:30 while touching 13:30 only inside 11:45..13:15 (no overlap on 13:30-15:30).
        val busy = listOf(
            AvailabilitySlot(
                startsAt = OffsetDateTime.of(2026, 12, 5, 11, 45, 0, 0, zone).toInstant().toString(),
                endsAt = OffsetDateTime.of(2026, 12, 5, 13, 15, 0, 0, zone).toInstant().toString(),
            ),
            // Boundary touch at 15:30 should NOT block 15:30-17:30.
            AvailabilitySlot(
                startsAt = OffsetDateTime.of(2026, 12, 5, 13, 30, 0, 0, zone).toInstant().toString(),
                endsAt = OffsetDateTime.of(2026, 12, 5, 15, 30, 0, 0, zone).toInstant().toString(),
            ),
        )

        val slots = SeatSenseFormatters.generatePresetSlots(
            date = date,
            now = now,
            existingBookings = emptyList(),
            roomId = 1,
            zoneId = zone,
            busySlots = busy,
        )

        assertEquals(SlotState.Available, slots[0].state) // 07:30-09:30 still open at 09:00 (30m left)
        assertTrue(slots[0].isFollowUp)
        assertEquals(SlotState.Available, slots[1].state) // 09:30-11:30
        assertEquals(SlotState.Busy, slots[2].state) // 11:30-13:30 overlaps 11:45-13:15
        assertEquals(SlotState.Busy, slots[3].state) // 13:30-15:30 overlaps 13:30-15:30
        assertEquals(SlotState.Available, slots[4].state) // 15:30-17:30 boundary touch allowed

        val closingCutoff = SeatSenseFormatters.generatePresetSlots(
            date = date,
            now = OffsetDateTime.of(2026, 12, 5, 9, 26, 0, 0, zone),
            existingBookings = emptyList(),
            roomId = 1,
            zoneId = zone,
            busySlots = busy,
        )
        assertEquals(SlotState.Past, closingCutoff[0].state) // < 5m left before 09:30

        val utcToday = LocalDate.of(2026, 12, 5)
        assertEquals(
            listOf(LocalDate.of(2026, 12, 5)),
            SeatSenseFormatters.utcQueryDatesForLocalDate(LocalDate.of(2026, 12, 5), zone, utcToday),
        )
        assertEquals(
            listOf(LocalDate.of(2026, 12, 5), LocalDate.of(2026, 12, 6)),
            SeatSenseFormatters.utcQueryDatesForLocalDate(LocalDate.of(2026, 12, 6), zone, utcToday),
        )
    }

    @Test
    fun checkInCountdownAndMetrics_matchBackendRules() {
        val startsAt = "2026-12-01T07:00:00Z"
        val zone = ZoneOffset.UTC
        assertEquals("07:00" to "07:15", SeatSenseFormatters.checkInWindowRange(startsAt, 15, zone))
        assertEquals("06:30", SeatSenseFormatters.cancelDeadlineHm(startsAt, 30, zone))

        val beforeOpen = Instant.parse("2026-12-01T06:50:00Z")
        val (beforeText, beforeActive) = SeatSenseFormatters.checkInCountdownText(startsAt, beforeOpen, 15, zone)
        assertFalse(beforeActive)
        assertTrue(beforeText.contains("10:00"))

        val insideWindow = Instant.parse("2026-12-01T07:05:00Z")
        val (insideText, insideActive) = SeatSenseFormatters.checkInCountdownText(startsAt, insideWindow, 15, zone)
        assertTrue(insideActive)
        assertTrue(insideText.contains("10:00"))

        val metrics = SeatSenseFormatters.bookingMetrics(
            listOf(
                Booking(1, 2, "P1", 3, "completed", startsAt, startsAt),
                Booking(2, 2, "P1", 3, "no_show", startsAt, startsAt),
            ),
        )
        assertEquals(2, metrics.totalBookings)
        assertEquals(1, metrics.noShowCount)
        assertEquals(85, metrics.trustScore)
    }

    @Test
    fun densityAppearance_handlesBookingStatusesConfirmedBaselineAndUnconfirmed() {
        val unconfirmed = SeatSenseFormatters.densityAppearance(
            currentCount = null,
            capacity = 30,
            occupancyStatus = "insufficient",
            capacityConfirmed = false,
        )
        assertEquals("Chưa xác nhận", unconfirmed.pillLabel)
        assertEquals(DensityTone.Unavailable, unconfirmed.tone)

        val baseline = SeatSenseFormatters.densityAppearance(
            currentCount = 0,
            capacity = 60,
            occupancyStatus = "insufficient",
            serverAvailableSeats = 60,
            capacityConfirmed = true,
        )
        assertEquals(0, baseline.percent)
        assertEquals(60, baseline.availableSeats)
        assertEquals("Chờ camera", baseline.pillLabel)
        assertEquals(DensityTone.Low, baseline.tone)

        val available = SeatSenseFormatters.densityAppearance(
            currentCount = 0,
            capacity = 12,
            occupancyStatus = "fresh",
            serverAvailableSeats = 12,
            bookingStatus = "available",
        )
        assertEquals("Phòng trống", available.pillLabel)
        assertEquals(12, available.availableSeats)
        assertEquals(DensityTone.Low, available.tone)

        val awaiting = SeatSenseFormatters.densityAppearance(
            currentCount = 0,
            capacity = 12,
            occupancyStatus = "fresh",
            serverAvailableSeats = 0,
            bookingStatus = "awaiting_checkin",
        )
        assertEquals("Chờ check-in", awaiting.pillLabel)
        assertEquals(0, awaiting.availableSeats)
        assertEquals(DensityTone.Medium, awaiting.tone)

        val inUse = SeatSenseFormatters.densityAppearance(
            currentCount = 8,
            capacity = 12,
            occupancyStatus = "fresh",
            serverAvailableSeats = 0,
            bookingStatus = "in_use",
        )
        assertEquals("Đang sử dụng", inUse.pillLabel)
        assertEquals(0, inUse.availableSeats)
        assertEquals(DensityTone.Full, inUse.tone)
    }

    @Test
    fun bookingLifecycleHelpers_matchFixedShiftAndCheckInRules() {
        val firstBooking = Booking(
            id = 10,
            roomId = 1,
            roomName = "PCD1",
            participantCount = 6,
            status = "booked",
            startsAt = "2026-12-15T02:30:00Z", // 09:30 +07
            endsAt = "2026-12-15T04:30:00Z", // 11:30 +07
            bookingKind = "first",
            checkinOpenAt = "2026-12-15T02:15:00Z",
            checkinDeadline = "2026-12-15T02:30:00Z",
        )
        assertTrue(SeatSenseFormatters.canCancelBooking(firstBooking, Instant.parse("2026-12-15T02:29:00Z")))
        assertFalse(SeatSenseFormatters.canCancelBooking(firstBooking, Instant.parse("2026-12-15T02:30:00Z")))
        val earlyCheckedIn = firstBooking.copy(status = "checked_in")
        assertTrue(SeatSenseFormatters.canCancelBooking(earlyCheckedIn, Instant.parse("2026-12-15T02:20:00Z")))
        assertFalse(SeatSenseFormatters.canCancelBooking(earlyCheckedIn, Instant.parse("2026-12-15T02:35:00Z")))

        val zone = ZoneOffset.ofHours(7)
        assertEquals("09:15" to "09:30", SeatSenseFormatters.checkInWindowRangeForBooking(firstBooking, zone))

        val followUp = firstBooking.copy(
            bookingKind = "follow_up",
            checkinOpenAt = "2026-12-15T03:00:00Z",
            checkinDeadline = "2026-12-15T03:15:00Z",
        )
        assertEquals("10:00" to "10:15", SeatSenseFormatters.checkInWindowRangeForBooking(followUp, zone))
    }
}
