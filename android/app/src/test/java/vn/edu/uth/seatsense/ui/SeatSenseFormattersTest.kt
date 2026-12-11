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
        assertEquals(SlotState.Past, slots[1].state) // 09:30-11:30
        assertEquals(SlotState.Available, slots[2].state) // 11:30-13:30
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

        assertEquals(SlotState.Past, slots[0].state) // 07:30-09:30
        assertEquals(SlotState.Available, slots[1].state) // 09:30-11:30
        assertEquals(SlotState.Busy, slots[2].state) // 11:30-13:30 overlaps 11:45-13:15
        assertEquals(SlotState.Busy, slots[3].state) // 13:30-15:30 overlaps 13:30-15:30
        assertEquals(SlotState.Available, slots[4].state) // 15:30-17:30 boundary touch allowed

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
        val endsAt = "2026-12-01T09:00:00Z"
        val zone = ZoneOffset.UTC
        assertEquals(
            "06:45" to "07:00",
            SeatSenseFormatters.checkInWindowRange(startsAt, endsAt, zoneId = zone),
        )

        val beforeOpen = Instant.parse("2026-12-01T06:50:00Z")
        val (beforeText, beforeActive) = SeatSenseFormatters.checkInCountdownText(
            startsAt, endsAt, beforeOpen, zoneId = zone,
        )
        assertFalse(beforeActive)
        assertTrue(beforeText.contains("10:00"))

        val insideWindow = Instant.parse("2026-12-01T06:55:00Z")
        val (insideText, insideActive) = SeatSenseFormatters.checkInCountdownText(
            startsAt, endsAt, insideWindow, zoneId = zone,
        )
        assertTrue(insideActive)
        assertTrue(insideText.contains("05:00"))

        val followUpStart = "2026-12-01T11:00:00Z"
        val followUpDeadline = "2026-12-01T11:15:00Z"
        assertEquals(
            "11:00" to "11:15",
            SeatSenseFormatters.checkInWindowRange(
                followUpStart,
                "2026-12-01T11:30:00Z",
                zoneId = zone,
                checkinOpenAtIso = followUpStart,
                checkinDeadlineIso = followUpDeadline,
            ),
        )
        val (followUpText, followUpActive) = SeatSenseFormatters.checkInCountdownText(
            followUpStart,
            "2026-12-01T11:30:00Z",
            Instant.parse("2026-12-01T11:05:00Z"),
            zoneId = zone,
            checkinOpenAtIso = followUpStart,
            checkinDeadlineIso = followUpDeadline,
        )
        assertTrue(followUpActive)
        assertTrue(followUpText.contains("10:00"))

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
}
