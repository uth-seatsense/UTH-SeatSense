package vn.edu.uth.seatsense.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.ApiConfig
import vn.edu.uth.seatsense.data.AvailabilitySlot
import vn.edu.uth.seatsense.data.Booking
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

internal object SeatSenseColors {
    val BrandTeal = Color(0xFF006B5D)
    val BrandTealMid = Color(0xFF03867A)
    val BrandTealDark = Color(0xFF00594C)
    val BrandSlateTeal = Color(0xFF3B665D)
    val BrandMint = Color(0xFFBBE9DD)
    val BrandMintText = Color(0xFF406A61)
    val BrandAqua = Color(0xFF56D5BE)
    val BrandAquaGlow = Color(0xFF7BF7DF)
    val BrandMintSoft = Color(0xFFA2D0C4)

    val BgMint = Color(0xFFF5FBF8)
    val BgProfile = Color(0xFFF8F9FF)
    val BgSoft = Color(0xFFEFF5F2)
    val BgSoftStrong = Color(0xFFEAEFEC)
    val BgTrack = Color(0xFFE4E9E7)
    val BorderSubtle = Color(0xFFBCCAC5)
    val BorderCard = Color(0xFFDEE4E1)

    val TextPrimary = Color(0xFF171D1B)
    val TextSecondary = Color(0xFF3D4946)
    val TextMuted = Color(0xFF6C7A76)
    val TextNavy = Color(0xFF002452)
    val TextBlueLink = Color(0xFF0055C7)

    val ErrorRed = Color(0xFFBA1A1A)
    val ErrorBg = Color(0xFFFFDAD6)
    val ErrorText = Color(0xFF93000A)

    val WarnAmber = Color(0xFFB45309)
    val WarnBg = Color(0xFFFFDCC2)
    val WarnText = Color(0xFF6D3A00)

    val SuccessGreen = Color(0xFF047857)
    val SuccessBg = Color(0xFFECFDF5)
    val SuccessBorder = Color(0xFFA7F3D0)

    val ProfileBlueBg = Color(0xFFE5EEFF)
    val ProfilePillBg = Color(0xFFDCE9FF)
}

internal val UthColorScheme = lightColorScheme(
    primary = SeatSenseColors.BrandTeal,
    onPrimary = Color.White,
    background = SeatSenseColors.BgMint,
    surface = Color.White,
    onBackground = SeatSenseColors.TextPrimary,
    onSurface = SeatSenseColors.TextPrimary,
    error = SeatSenseColors.ErrorRed,
)

internal enum class HomeTab(
    val label: String,
    @DrawableRes val iconRes: Int,
) {
    Home("Trang chủ", R.drawable.ic_nav_home),
    Booking("Đặt phòng", R.drawable.ic_nav_booking),
    MyBookings("Lịch đặt", R.drawable.ic_nav_tickets),
    Profile("Cá nhân", R.drawable.ic_nav_profile),
}

internal enum class DensityTone {
    Low,
    Medium,
    High,
    Full,
    Unavailable,
}

internal data class DensityAppearance(
    val percent: Int?,
    val availableSeats: Int?,
    val pillLabel: String,
    val summaryLabel: String,
    val tone: DensityTone,
)

internal enum class SlotState {
    Past,
    BookedByUser,
    Busy,
    Available,
}

internal data class BookingSlotOption(
    val id: String,
    val startTime: LocalTime,
    val endTime: LocalTime,
    val startsAt: OffsetDateTime,
    val endsAt: OffsetDateTime,
    val state: SlotState,
    val isFollowUp: Boolean = false,
) {
    val label: String
        get() = "%02d:%02d - %02d:%02d".format(
            Locale.US,
            startTime.hour,
            startTime.minute,
            endTime.hour,
            endTime.minute,
        )
}

internal data class BookingProfileMetrics(
    val totalBookings: Int,
    val activeBookings: Int,
    val checkedInOrDone: Int,
    val cancelledCount: Int,
    val noShowCount: Int,
    val trustScore: Int,
)

internal object SeatSenseFormatters {
    private val hmFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.US)
    private val hmsFormatter = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.US)
    private val dmFormatter = DateTimeFormatter.ofPattern("dd/MM", Locale.US)
    private val dmyHmFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm", Locale.US)
    private val monthYearFormatter = DateTimeFormatter.ofPattern("MM/yyyy", Locale.US)

    private val presetTimeWindows = listOf(
        LocalTime.of(7, 30) to LocalTime.of(9, 30),
        LocalTime.of(9, 30) to LocalTime.of(11, 30),
        LocalTime.of(11, 30) to LocalTime.of(13, 30),
        LocalTime.of(13, 30) to LocalTime.of(15, 30),
        LocalTime.of(15, 30) to LocalTime.of(17, 30),
        LocalTime.of(17, 30) to LocalTime.of(19, 30),
    )

    fun parseInstantOrNull(iso: String?): Instant? {
        if (iso.isNullOrBlank()) return null
        return runCatching { OffsetDateTime.parse(iso.trim()).toInstant() }
            .recoverCatching { Instant.parse(iso.trim()) }
            .getOrNull()
    }

    fun formatLocalTimeWithSeconds(iso: String?, zoneId: ZoneId = ZoneId.systemDefault()): String {
        val instant = parseInstantOrNull(iso) ?: return "Chưa có dữ liệu"
        return instant.atZone(zoneId).format(hmsFormatter)
    }

    fun formatLocalTimeHm(iso: String?, zoneId: ZoneId = ZoneId.systemDefault()): String {
        val instant = parseInstantOrNull(iso) ?: return "--:--"
        return instant.atZone(zoneId).format(hmFormatter)
    }

    fun formatLocalShortDate(iso: String?, zoneId: ZoneId = ZoneId.systemDefault()): String {
        val instant = parseInstantOrNull(iso) ?: return "--/--"
        return instant.atZone(zoneId).format(dmFormatter)
    }

    fun formatLocalDateTime(iso: String?, zoneId: ZoneId = ZoneId.systemDefault()): String {
        val instant = parseInstantOrNull(iso) ?: return "Chưa có dữ liệu"
        return instant.atZone(zoneId).format(dmyHmFormatter)
    }

    fun formatTimeRange(
        startsAtIso: String,
        endsAtIso: String,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): String {
        return "${formatLocalTimeHm(startsAtIso, zoneId)} – ${formatLocalTimeHm(endsAtIso, zoneId)}"
    }

    fun formatMonthYear(date: LocalDate): String = "Tháng ${date.format(monthYearFormatter)}"

    fun weekdayLabel(date: LocalDate): String = when (date.dayOfWeek.value) {
        1 -> "Thứ 2"
        2 -> "Thứ 3"
        3 -> "Thứ 4"
        4 -> "Thứ 5"
        5 -> "Thứ 6"
        6 -> "Thứ 7"
        else -> "CN"
    }

    fun dayTitleLabel(dayOffset: Int, date: LocalDate): String = when (dayOffset) {
        0 -> "Hôm nay"
        1 -> "Ngày mai"
        else -> weekdayLabel(date)
    }

    fun densityAppearance(
        currentCount: Int?,
        capacity: Int,
        occupancyStatus: String? = null,
        crowdLevel: String? = null,
        overCapacity: Boolean? = null,
        serverAvailableSeats: Int? = null,
        bookingStatus: String? = null,
        capacityConfirmed: Boolean = true,
    ): DensityAppearance {
        if (!capacityConfirmed) {
            return DensityAppearance(
                percent = null,
                availableSeats = null,
                pillLabel = "Chưa xác nhận",
                summaryLabel = "Chờ xác nhận",
                tone = DensityTone.Unavailable,
            )
        }
        if (occupancyStatus == "offline" || occupancyStatus == "disconnected") {
            return DensityAppearance(
                percent = null,
                availableSeats = null,
                pillLabel = "Mất kết nối",
                summaryLabel = "Camera ngoại tuyến",
                tone = DensityTone.Unavailable,
            )
        }
        if (occupancyStatus == "stale") {
            return DensityAppearance(
                percent = null,
                availableSeats = null,
                pillLabel = "Dữ liệu cũ",
                summaryLabel = "Số liệu đã cũ",
                tone = DensityTone.Medium,
            )
        }
        if (currentCount == null || capacity <= 0) {
            return DensityAppearance(
                percent = null,
                availableSeats = null,
                pillLabel = "Chưa có dữ liệu",
                summaryLabel = "Chờ tín hiệu",
                tone = DensityTone.Unavailable,
            )
        }

        val percent = ((currentCount.toFloat() / capacity.toFloat()) * 100f).toInt().coerceAtLeast(0)
        val isOverCapacity = overCapacity == true || currentCount > capacity
        val available = if (isOverCapacity) {
            0
        } else {
            (serverAvailableSeats ?: (capacity - currentCount)).coerceAtLeast(0)
        }
        val normalizedBooking = bookingStatus?.trim()?.lowercase(Locale.US)
        if (normalizedBooking == "in_use" || normalizedBooking == "awaiting_checkin" || normalizedBooking == "available") {
            return when {
                isOverCapacity -> DensityAppearance(
                    percent = percent,
                    availableSeats = 0,
                    pillLabel = "Vượt sức chứa ($percent%)",
                    summaryLabel = "0 chỗ (Quá tải)",
                    tone = DensityTone.Full,
                )
                normalizedBooking == "in_use" -> DensityAppearance(
                    percent = percent,
                    availableSeats = 0,
                    pillLabel = "Đang sử dụng",
                    summaryLabel = "Hết chỗ trống",
                    tone = DensityTone.Full,
                )
                normalizedBooking == "awaiting_checkin" -> DensityAppearance(
                    percent = percent,
                    availableSeats = 0,
                    pillLabel = "Chờ check-in",
                    summaryLabel = "Đã giữ chỗ",
                    tone = DensityTone.Medium,
                )
                else -> DensityAppearance(
                    percent = percent,
                    availableSeats = available,
                    pillLabel = "Phòng trống",
                    summaryLabel = "Còn $available chỗ",
                    tone = DensityTone.Low,
                )
            }
        }
        if (occupancyStatus == "insufficient") {
            return DensityAppearance(
                percent = percent,
                availableSeats = available,
                pillLabel = "Chờ camera",
                summaryLabel = "Còn $available chỗ",
                tone = DensityTone.Low,
            )
        }
        val normalizedCrowd = crowdLevel?.trim()?.lowercase(Locale.US)
        return when {
            isOverCapacity -> DensityAppearance(
                percent = percent,
                availableSeats = 0,
                pillLabel = "Quá tải ($percent%)",
                summaryLabel = "0 chỗ (Quá tải)",
                tone = DensityTone.Full,
            )
            available == 0 || percent >= 100 -> DensityAppearance(
                percent = percent,
                availableSeats = 0,
                pillLabel = "Hết chỗ",
                summaryLabel = "0 chỗ trống",
                tone = DensityTone.Full,
            )
            normalizedCrowd == "high" || normalizedCrowd == "dong" || (normalizedCrowd == null && percent >= 80) -> DensityAppearance(
                percent = percent,
                availableSeats = available,
                pillLabel = "Khá đông ($percent%)",
                summaryLabel = "Còn $available chỗ",
                tone = DensityTone.High,
            )
            normalizedCrowd == "medium" || normalizedCrowd == "vua" || (normalizedCrowd == null && percent >= 50) -> DensityAppearance(
                percent = percent,
                availableSeats = available,
                pillLabel = "Đông vừa ($percent%)",
                summaryLabel = "Còn $available chỗ",
                tone = DensityTone.Medium,
            )
            else -> DensityAppearance(
                percent = percent,
                availableSeats = available,
                pillLabel = "$percent% Thoáng đãng",
                summaryLabel = "Còn $available chỗ",
                tone = DensityTone.Low,
            )
        }
    }

    /** Returns true when a candidate interval intersects any server busy interval (adjacent boundaries allowed). */
    fun windowOverlapsBusySlots(
        startsInstant: Instant,
        endsInstant: Instant,
        busySlots: List<AvailabilitySlot>?,
    ): Boolean {
        if (busySlots.isNullOrEmpty()) return false
        return busySlots.any { slot ->
            val bStart = parseInstantOrNull(slot.startsAt)
            val bEnd = parseInstantOrNull(slot.endsAt)
            bStart != null && bEnd != null && startsInstant < bEnd && endsInstant > bStart
        }
    }

    /**
     * Resolves valid UTC dates `[utcToday .. utcToday + maxAdvanceDays]` needed to query busy intervals
     * for all instants falling within a local calendar [localDate].
     */
    fun utcQueryDatesForLocalDate(
        localDate: LocalDate,
        zoneId: ZoneId = ZoneId.systemDefault(),
        utcToday: LocalDate = LocalDate.now(ZoneOffset.UTC),
        maxAdvanceDays: Long = 7L,
    ): List<LocalDate> {
        val startUtc = localDate.atStartOfDay(zoneId).toInstant().atZone(ZoneOffset.UTC).toLocalDate()
        val endUtc = localDate.atTime(23, 59, 59).atZone(zoneId).toInstant().atZone(ZoneOffset.UTC).toLocalDate()
        val maxDate = utcToday.plusDays(maxAdvanceDays)
        return linkedSetOf(startUtc, endUtc)
            .filter { !it.isBefore(utcToday) && !it.isAfter(maxDate) }
            .sorted()
    }

    fun generatePresetSlots(
        date: LocalDate,
        now: OffsetDateTime,
        existingBookings: List<Booking>,
        roomId: Int?,
        zoneId: ZoneId = now.offset,
        availabilityWindows: List<AvailabilitySlot>? = null,
        busySlots: List<AvailabilitySlot>? = null,
    ): List<BookingSlotOption> {
        val activeRoomBookings = if (roomId == null) {
            emptyList()
        } else {
            existingBookings.filter {
                it.roomId == roomId && (it.status == "booked" || it.status == "checked_in")
            }
        }
        val parsedWindows = availabilityWindows?.mapNotNull { slot ->
            val start = parseInstantOrNull(slot.startsAt)
            val end = parseInstantOrNull(slot.endsAt)
            if (start != null && end != null) start to end else null
        }
        return presetTimeWindows.mapIndexed { index, (startLocal, endLocal) ->
            val startZoned = date.atTime(startLocal).atZone(zoneId).toOffsetDateTime()
            val endZoned = date.atTime(endLocal).atZone(zoneId).toOffsetDateTime()
            val startsInstant = startZoned.toInstant()
            val endsInstant = endZoned.toInstant()
            val overlapsOwn = activeRoomBookings.any { booking ->
                val bStart = parseInstantOrNull(booking.startsAt)
                val bEnd = parseInstantOrNull(booking.endsAt)
                bStart != null && bEnd != null && startsInstant < bEnd && endsInstant > bStart
            }
            val overlapsBusy = windowOverlapsBusySlots(startsInstant, endsInstant, busySlots)
            val blockedByServerAvailability = parsedWindows != null && parsedWindows.none { (wStart, wEnd) ->
                !startsInstant.isBefore(wStart) && !endsInstant.isAfter(wEnd)
            }
            val nowInstant = now.toInstant()
            val endedOrClosing = !endsInstant.isAfter(nowInstant.plusSeconds(5 * 60L))
            val ongoingFollowUp = !endedOrClosing && !startsInstant.isAfter(nowInstant)
            val state = when {
                endedOrClosing -> SlotState.Past
                overlapsOwn -> SlotState.BookedByUser
                overlapsBusy || blockedByServerAvailability -> SlotState.Busy
                else -> SlotState.Available
            }
            BookingSlotOption(
                id = "slot-${index + 1}",
                startTime = startLocal,
                endTime = endLocal,
                startsAt = startZoned,
                endsAt = endZoned,
                state = state,
                isFollowUp = ongoingFollowUp && state == SlotState.Available,
            )
        }
    }

    fun effectiveCheckInOpenInstant(booking: Booking): Instant? {
        parseInstantOrNull(booking.checkinOpenAt)?.let { return it }
        val start = parseInstantOrNull(booking.startsAt) ?: return null
        return if (booking.bookingKind == "follow_up") start else start.minusSeconds(15 * 60L)
    }

    fun effectiveCheckInDeadlineInstant(booking: Booking): Instant? {
        parseInstantOrNull(booking.checkinDeadline)?.let { return it }
        val start = parseInstantOrNull(booking.startsAt) ?: return null
        if (booking.bookingKind == "follow_up") {
            val end = parseInstantOrNull(booking.endsAt)
            val fallback = start.plusSeconds(15 * 60L)
            return if (end != null && end.isBefore(fallback)) end else fallback
        }
        return start
    }

    fun canCancelBooking(booking: Booking, nowInstant: Instant = Instant.now()): Boolean {
        val startsInstant = parseInstantOrNull(booking.startsAt) ?: return false
        val deadlineInstant = effectiveCheckInDeadlineInstant(booking) ?: startsInstant
        val statusAllowed = booking.status == "booked" ||
            (booking.status == "checked_in" && nowInstant.isBefore(startsInstant))
        return statusAllowed && nowInstant.isBefore(deadlineInstant)
    }

    fun checkInWindowRangeForBooking(
        booking: Booking,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): Pair<String, String> {
        val openAt = effectiveCheckInOpenInstant(booking) ?: return "--:--" to "--:--"
        val deadline = effectiveCheckInDeadlineInstant(booking) ?: return "--:--" to "--:--"
        return openAt.atZone(zoneId).format(hmFormatter) to deadline.atZone(zoneId).format(hmFormatter)
    }

    fun checkInCountdownText(
        booking: Booking,
        nowInstant: Instant,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): Pair<String, Boolean> {
        val openAt = effectiveCheckInOpenInstant(booking) ?: return "Chưa rõ thời gian" to false
        val deadline = effectiveCheckInDeadlineInstant(booking) ?: openAt
        return formatCheckInCountdownWindow(openAt, deadline, nowInstant, zoneId)
    }

    fun checkInWindowRange(
        startsAtIso: String,
        graceMinutes: Long = 15L,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): Pair<String, String> {
        val start = parseInstantOrNull(startsAtIso) ?: return "--:--" to "--:--"
        val end = start.plusSeconds(graceMinutes * 60L)
        return start.atZone(zoneId).format(hmFormatter) to end.atZone(zoneId).format(hmFormatter)
    }

    fun cancelDeadlineHm(
        startsAtIso: String,
        cutoffMinutes: Long = 30L,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): String {
        val start = parseInstantOrNull(startsAtIso) ?: return "--:--"
        return start.minusSeconds(cutoffMinutes * 60L).atZone(zoneId).format(hmFormatter)
    }

    fun checkInCountdownText(
        startsAtIso: String,
        nowInstant: Instant,
        graceMinutes: Long = 15L,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): Pair<String, Boolean> {
        val start = parseInstantOrNull(startsAtIso) ?: return "Chưa rõ thời gian" to false
        val expiry = start.plusSeconds(graceMinutes * 60L)
        return formatCheckInCountdownWindow(start, expiry, nowInstant, zoneId)
    }

    private fun formatCheckInCountdownWindow(
        openAt: Instant,
        deadline: Instant,
        nowInstant: Instant,
        zoneId: ZoneId,
    ): Pair<String, Boolean> {
        return when {
            nowInstant.isBefore(openAt) -> {
                val untilOpen = Duration.between(nowInstant, openAt).seconds.coerceAtLeast(0)
                if (untilOpen <= 3600L) {
                    "Mở check-in sau: ${OtpLoginHelper.formatCountdown(untilOpen.toInt())}" to false
                } else {
                    "Mở check-in lúc ${openAt.atZone(zoneId).format(hmFormatter)} (${openAt.atZone(zoneId).format(dmFormatter)})" to false
                }
            }
            nowInstant.isBefore(deadline) -> {
                val remaining = Duration.between(nowInstant, deadline).seconds.coerceAtLeast(0)
                "Hạn check-in còn: ${OtpLoginHelper.formatCountdown(remaining.toInt())}" to true
            }
            else -> "Đã quá hạn check-in" to true
        }
    }

    fun bookingStatusLabel(status: String): String = when (status) {
        "booked" -> "Chờ check-in"
        "checked_in" -> "Đã check-in"
        "completed" -> "Hoàn thành"
        "cancelled" -> "Đã hủy"
        "no_show" -> "Không đến"
        else -> status
    }

    fun roleLabel(role: String): String = when (role) {
        "student" -> "Sinh viên UTH"
        "librarian" -> "Thủ thư"
        "admin" -> "Quản trị viên"
        else -> role
    }

    fun bookingMetrics(bookings: List<Booking>): BookingProfileMetrics {
        val total = bookings.size
        val active = bookings.count { it.status == "booked" }
        val done = bookings.count { it.status == "checked_in" || it.status == "completed" }
        val cancelled = bookings.count { it.status == "cancelled" }
        val noShow = bookings.count { it.status == "no_show" }
        val score = (100 - noShow * 15).coerceIn(0, 100)
        return BookingProfileMetrics(
            totalBookings = total,
            activeBookings = active,
            checkedInOrDone = done,
            cancelledCount = cancelled,
            noShowCount = noShow,
            trustScore = score,
        )
    }

    fun userInitials(displayName: String, email: String): String {
        val cleanName = displayName.trim()
        if (cleanName.isNotEmpty()) {
            val parts = cleanName.split(Regex("\\s+")).filter { it.isNotBlank() }
            if (parts.size >= 2) {
                return "${parts.first().first()}${parts.last().first()}".uppercase()
            }
            return parts.first().take(2).uppercase()
        }
        return email.substringBefore("@").take(2).uppercase().ifEmpty { "SV" }
    }
}

@Composable
internal fun DrawableIcon(
    @DrawableRes resId: Int,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color? = null,
) {
    Image(
        painter = painterResource(resId),
        contentDescription = contentDescription,
        colorFilter = tint?.let { ColorFilter.tint(it) },
        modifier = modifier,
    )
}

@Composable
internal fun SeatSenseBottomNavBar(
    selectedTab: HomeTab,
    activeCampusCode: String,
    onSelectTab: (HomeTab) -> Unit,
) {
    val barBg = if (selectedTab == HomeTab.Profile) {
        SeatSenseColors.BgProfile
    } else {
        SeatSenseColors.BgMint
    }
    Surface(
        color = barBg,
        shadowElevation = 6.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .defaultMinSize(minHeight = 64.dp)
                .padding(horizontal = 8.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceAround,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            HomeTab.entries.forEach { tab ->
                val selected = tab == selectedTab
                val isProfileSelected = selected && tab == HomeTab.Profile
                val pillBg = when {
                    isProfileSelected -> SeatSenseColors.BrandTealMid
                    selected -> SeatSenseColors.BrandMint
                    else -> Color.Transparent
                }
                val contentTint = when {
                    isProfileSelected -> Color.White
                    selected -> SeatSenseColors.BrandMintText
                    else -> SeatSenseColors.TextSecondary
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(pillBg)
                        .clickable { onSelectTab(tab) }
                        .padding(vertical = 6.dp, horizontal = 4.dp),
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier.size(width = 40.dp, height = 22.dp),
                        ) {
                            DrawableIcon(
                                resId = tab.iconRes,
                                contentDescription = tab.label,
                                tint = contentTint,
                                modifier = Modifier.size(16.dp),
                            )
                            if (tab == HomeTab.Booking && !selected) {
                                Surface(
                                    color = SeatSenseColors.BrandTeal,
                                    shape = RoundedCornerShape(999.dp),
                                    modifier = Modifier
                                        .align(Alignment.TopEnd)
                                        .offset(x = 4.dp, y = (-3).dp),
                                ) {
                                    Text(
                                        text = activeCampusCode,
                                        color = Color.White,
                                        fontSize = 8.sp,
                                        lineHeight = 9.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp),
                                    )
                                }
                            }
                        }
                        Text(
                            text = tab.label,
                            color = contentTint,
                            fontSize = 11.5.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun StatusFeedbackBanner(
    error: String?,
    notice: String?,
    onDismiss: () -> Unit,
) {
    if (error != null) {
        Surface(
            color = SeatSenseColors.ErrorBg.copy(alpha = 0.7f),
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.25f)),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
                .clickable { onDismiss() },
        ) {
            Row(
                modifier = Modifier.padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_error,
                    contentDescription = null,
                    tint = SeatSenseColors.ErrorRed,
                    modifier = Modifier.size(18.dp),
                )
                Text(
                    text = error,
                    color = SeatSenseColors.ErrorText,
                    fontSize = 12.sp,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
    if (notice != null) {
        Surface(
            color = SeatSenseColors.SuccessBg,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, SeatSenseColors.SuccessBorder),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
                .clickable { onDismiss() },
        ) {
            Row(
                modifier = Modifier.padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_check_circle,
                    contentDescription = null,
                    tint = SeatSenseColors.SuccessGreen,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = notice,
                    color = SeatSenseColors.SuccessGreen,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
internal fun ApiServerEditDialog(
    currentUrl: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var draftUrl by remember(currentUrl) { mutableStateOf(currentUrl) }
    val normalizedDraft = remember(draftUrl) {
        runCatching { ApiConfig.normalizeBaseUrl(draftUrl) }.getOrNull()
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Địa chỉ máy chủ API", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Mặc định kết nối Cloud API (đồng bộ camera & web uth-seatsense.pages.dev). Nếu chạy Docker trên máy tính, chọn Docker máy ảo hoặc nhập IP Wi-Fi LAN.",
                    fontSize = 12.sp,
                    color = SeatSenseColors.TextSecondary,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    ApiConfig.SERVER_PRESETS.forEach { preset ->
                        val selected = normalizedDraft == preset.url
                        Surface(
                            color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(
                                1.dp,
                                if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle,
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(999.dp))
                                .clickable { draftUrl = preset.url },
                        ) {
                            Text(
                                text = preset.label,
                                color = if (selected) Color.White else SeatSenseColors.TextSecondary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = draftUrl,
                    onValueChange = { draftUrl = it },
                    label = { Text("API Base URL") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(draftUrl) },
                colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
            ) {
                Text("Lưu")
            }
        },
        dismissButton = {
            OutlinedButton(onClick = onDismiss) {
                Text("Đóng")
            }
        },
    )
}
