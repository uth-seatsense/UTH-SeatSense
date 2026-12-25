package vn.edu.uth.seatsense.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.produceState
import kotlinx.coroutines.delay
import vn.edu.uth.seatsense.data.Booking
import java.time.Instant
import java.time.ZoneId

internal val libraryZoneId = ZoneId.of("Asia/Ho_Chi_Minh")

@Composable
internal fun rememberLibraryTime() = produceState(Instant.now()) {
    while (true) {
        val now = Instant.now()
        value = now
        delay(1000L - now.toEpochMilli() % 1000L)
    }
}

internal object StudentId {
    const val error = "MSSV phải gồm đúng 12 chữ số."
    fun input(raw: String) = raw.filter { it in '0'..'9' }.take(12)
    fun valid(code: String) = code.length == 12 && code.all { it in '0'..'9' }
    fun prefill(code: String?, email: String? = null): String =
        code?.takeIf(::valid) ?: email?.substringBefore('@')?.takeIf(::valid).orEmpty()
}

// Compare absolute times even when the API mixes UTC and local offsets.
internal fun List<Booking>.nearestFirst(now: Instant): List<Booking> {
    val (active, history) = partition {
        (it.status == "booked" || it.status == "checked_in") &&
            SeatSenseFormatters.parseInstantOrNull(it.endsAt)?.isAfter(now) == true
    }
    return active.sortedWith(compareBy<Booking> {
        SeatSenseFormatters.parseInstantOrNull(it.startsAt) ?: Instant.MAX
    }.thenBy { it.id }) + history.sortedByDescending {
        SeatSenseFormatters.parseInstantOrNull(it.startsAt)
    }
}
