package vn.edu.uth.seatsense.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.CheckInToken
import java.time.Instant

class MyBookingsTicketHelperTest {
    private val booked = Booking(
        id = 41,
        roomId = 2,
        roomName = "Phòng chuyên đề 1",
        roomCode = "PCD1",
        participantCount = 7,
        status = "booked",
        startsAt = "2026-12-09T07:00:00Z",
        endsAt = "2026-12-09T09:00:00Z",
    )

    @Test
    fun isFallbackCodeValid_checksCodePresenceAndFutureExpiry() {
        val now = Instant.parse("2026-12-09T07:03:00Z")
        val validToken = CheckInToken(
            bookingId = 41,
            token = "v1.41.tok",
            validFrom = "2026-12-09T07:00:00Z",
            expiresAt = "2026-12-09T07:15:00Z",
            fallbackCode = "A7K9M",
            fallbackCodeExpiresAt = "2026-12-09T07:05:00Z",
        )
        assertTrue(MyBookingsTicketHelper.isFallbackCodeValid(validToken, now))
        assertFalse(
            MyBookingsTicketHelper.isFallbackCodeValid(
                validToken,
                Instant.parse("2026-12-09T07:05:00Z"),
            ),
        )
        assertFalse(
            MyBookingsTicketHelper.isFallbackCodeValid(
                validToken.copy(fallbackCode = null),
                now,
            ),
        )
    }

    @Test
    fun isFallbackCodeWindowOpen_matchesCheckInStartAndExpiryWindow() {
        val token = CheckInToken(
            bookingId = 41,
            token = "v1.41.tok",
            validFrom = "2026-12-09T07:00:00Z",
            expiresAt = "2026-12-09T07:15:00Z",
        )
        assertFalse(
            MyBookingsTicketHelper.isFallbackCodeWindowOpen(
                booked,
                token,
                Instant.parse("2026-12-09T06:59:59Z"),
            ),
        )
        assertTrue(
            MyBookingsTicketHelper.isFallbackCodeWindowOpen(
                booked,
                token,
                Instant.parse("2026-12-09T07:00:00Z"),
            ),
        )
        assertTrue(
            MyBookingsTicketHelper.isFallbackCodeWindowOpen(
                booked,
                token,
                Instant.parse("2026-12-09T07:14:59Z"),
            ),
        )
        assertFalse(
            MyBookingsTicketHelper.isFallbackCodeWindowOpen(
                booked,
                token,
                Instant.parse("2026-12-09T07:15:00Z"),
            ),
        )
        assertFalse(
            MyBookingsTicketHelper.isFallbackCodeWindowOpen(
                booked.copy(status = "checked_in"),
                token,
                Instant.parse("2026-12-09T07:02:00Z"),
            ),
        )
    }

    @Test
    fun isQrTokenActive_requiresNonNullFutureExpiry() {
        val token = CheckInToken(
            bookingId = 41,
            token = "v1.41.tok",
            validFrom = "2026-12-09T07:00:00Z",
            expiresAt = "2026-12-09T07:15:00Z",
        )
        assertFalse(MyBookingsTicketHelper.isQrTokenActive(null, Instant.parse("2026-12-09T07:01:00Z")))
        assertTrue(MyBookingsTicketHelper.isQrTokenActive(token, Instant.parse("2026-12-09T07:01:00Z")))
        assertFalse(MyBookingsTicketHelper.isQrTokenActive(token, Instant.parse("2026-12-09T07:15:00Z")))
    }
}
