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
    fun densityAppearance_handlesLowMediumFullAndOfflineStates() {
        val low = SeatSenseFormatters.densityAppearance(20, 100, "fresh")
        assertEquals(20, low.percent)
        assertEquals(80, low.availableSeats)
        assertEquals(DensityTone.Low, low.tone)

        val full = SeatSenseFormatters.densityAppearance(15, 12, "fresh")
        assertEquals(125, full.percent)
        assertEquals(0, full.availableSeats)
        assertEquals(DensityTone.Full, full.tone)

        val offline = SeatSenseFormatters.densityAppearance(10, 50, "offline")
        assertNull(offline.percent)
        assertEquals("Mất kết nối", offline.pillLabel)
        assertEquals(DensityTone.Unavailable, offline.tone)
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
            participantCount = 4,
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
        assertEquals(SlotState.BookedByUser, restricted[3].state) // blocked by server window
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
}
