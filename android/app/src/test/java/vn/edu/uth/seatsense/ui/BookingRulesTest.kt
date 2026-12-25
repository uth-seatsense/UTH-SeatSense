package vn.edu.uth.seatsense.ui

import java.time.Instant
import org.junit.Assert.*
import org.junit.Test
import vn.edu.uth.seatsense.data.Booking

class BookingRulesTest {
    @Test fun digitsOnlyWithLeadingZeroAndLimit() {
        assertEquals("012345678901", StudentId.input("0a12 345-6789012"))
        assertTrue(StudentId.valid("012345678901"))
        listOf("", "01234567890", "0123456789012", "01234567890x", "０12345678901").forEach {
            assertFalse(StudentId.valid(it))
        }
    }

    @Test fun prefillNeverInventsAnId() {
        assertEquals("", StudentId.prefill("1234567890123", "a012345678901@ut.edu.vn"))
        assertEquals("012345678901", StudentId.prefill(null, "012345678901@ut.edu.vn"))
        assertEquals("012345678901", StudentId.prefill("012345678901", "111111111111@ut.edu.vn"))
    }

    @Test fun nearestActiveBookingPrecedesHistoryAndLaterSlots() {
        val now = Instant.parse("2026-12-25T01:00:00Z")
        val late = Booking(5, 1, "PCD1", 6, "booked", "2026-12-25T04:30:00Z", "2026-12-25T06:30:00Z")
        val early = late.copy(id = 2, startsAt = "2026-12-25T09:30:00+07:00", endsAt = "2026-12-25T11:30:00+07:00")
        val expired = late.copy(id = 1, startsAt = "2026-12-24T23:00:00Z", endsAt = now.toString())
        val cancelled = early.copy(id = 3, status = "cancelled")
        val unknown = early.copy(id = 4, startsAt = "?", endsAt = "?")
        val items = listOf(late, unknown, expired, cancelled, early)
        assertEquals(listOf(2, 5, 3, 1, 4), items.nearestFirst(now).map { it.id })
        assertEquals(5, items.nearestFirst(Instant.parse(early.endsAt)).first().id)
    }

    @Test fun vietnamClockChangesDateAtLocalMidnight() {
        val time = Instant.parse("2026-12-25T16:59:59Z")
        assertEquals("23:59:59", SeatSenseFormatters.formatLocalTimeWithSeconds(time.toString(), libraryZoneId))
        assertEquals(26, time.plusSeconds(1).atZone(libraryZoneId).dayOfMonth)
    }
}
