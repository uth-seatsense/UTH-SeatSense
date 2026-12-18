package vn.edu.uth.seatsense.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.CheckInToken
import vn.edu.uth.seatsense.data.UserProfile
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.time.Instant

private enum class BookingFilter(
    val label: String,
    val statusKey: String?,
) {
    All("Tất cả", null),
    Booked("Chờ check-in", "booked"),
    CheckedIn("Đã check-in", "checked_in"),
    Completed("Hoàn thành", "completed"),
    Cancelled("Đã hủy", "cancelled"),
    NoShow("Không đến", "no_show"),
}

internal object MyBookingsTicketHelper {
    fun isQrTokenActive(token: CheckInToken?, nowInstant: Instant): Boolean {
        if (token == null) return false
        val expiresAt = SeatSenseFormatters.parseInstantOrNull(token.expiresAt) ?: return false
        return expiresAt.isAfter(nowInstant)
    }

    fun isFallbackCodeValid(token: CheckInToken?, nowInstant: Instant): Boolean {
        if (token == null || token.fallbackCode.isNullOrBlank()) return false
        val expiresAt = SeatSenseFormatters.parseInstantOrNull(token.fallbackCodeExpiresAt) ?: return false
        return expiresAt.isAfter(nowInstant)
    }

    fun isFallbackCodeWindowOpen(
        booking: Booking,
        token: CheckInToken?,
        nowInstant: Instant,
    ): Boolean {
        if (booking.status != "booked" || token == null) return false
        val validFrom = SeatSenseFormatters.parseInstantOrNull(token.validFrom)
            ?: SeatSenseFormatters.effectiveCheckInOpenInstant(booking)
            ?: return false
        val expiresAt = SeatSenseFormatters.parseInstantOrNull(token.expiresAt)
            ?: SeatSenseFormatters.effectiveCheckInDeadlineInstant(booking)
            ?: validFrom.plusSeconds(15 * 60L)
        return !nowInstant.isBefore(validFrom) && nowInstant.isBefore(expiresAt)
    }
}

@Composable
internal fun MyBookingsTopBar(
    busy: Boolean,
    onScanQr: () -> Unit,
    onRefresh: () -> Unit,
) {
    Surface(
        color = SeatSenseColors.BgMint,
        shadowElevation = 2.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .height(56.dp)
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f),
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SeatSenseColors.BgSoft),
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_book,
                        contentDescription = null,
                        tint = SeatSenseColors.BrandTeal,
                        modifier = Modifier.size(width = 16.dp, height = 19.dp),
                    )
                }
                Column {
                    Text(
                        text = "Lịch đặt & Vé điện tử",
                        color = SeatSenseColors.TextPrimary,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = "UTH-SeatSense Smart Campus",
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    color = SeatSenseColors.BrandMint,
                    shape = RoundedCornerShape(999.dp),
                    modifier = Modifier
                        .height(32.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .clickable(enabled = !busy) { onScanQr() },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_qr_mini,
                            contentDescription = "Quét QR",
                            tint = SeatSenseColors.BrandMintText,
                            modifier = Modifier.size(13.dp),
                        )
                        Text(
                            text = "Quét QR",
                            color = SeatSenseColors.BrandMintText,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(enabled = !busy) { onRefresh() },
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_refresh,
                        contentDescription = "Làm mới",
                        tint = SeatSenseColors.TextPrimary,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }
        }
    }
}

@Composable
internal fun MyBookingsScreen(
    user: UserProfile,
    bookings: List<Booking>,
    checkInTokens: Map<Int, CheckInToken>,
    fallbackCodeBusyIds: Set<Int> = emptySet(),
    fallbackCodeErrors: Map<Int, String> = emptyMap(),
    busy: Boolean,
    error: String?,
    notice: String?,
    onClearFeedback: () -> Unit,
    onFeedbackNotice: (String) -> Unit,
    onFeedbackError: (String) -> Unit,
    onGenerateQr: (Int) -> Unit,
    onCreateFallbackCode: (Int) -> Unit = {},
    onCancelBooking: (Int) -> Unit,
    onReturnBookingEarly: (Int) -> Unit = {},
    onScanQr: () -> Unit,
    onGoToBooking: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val counts = remember(bookings) {
        mapOf(
            BookingFilter.All to bookings.size,
            BookingFilter.Booked to bookings.count { it.status == "booked" },
            BookingFilter.CheckedIn to bookings.count { it.status == "checked_in" },
            BookingFilter.Completed to bookings.count { it.status == "completed" },
            BookingFilter.Cancelled to bookings.count { it.status == "cancelled" },
            BookingFilter.NoShow to bookings.count { it.status == "no_show" },
        )
    }

    var selectedFilter by remember {
        mutableStateOf(
            if (bookings.any { it.status == "booked" }) BookingFilter.Booked else BookingFilter.All,
        )
    }
    var cancelTarget by remember { mutableStateOf<Booking?>(null) }
    var earlyReturnTarget by remember { mutableStateOf<Booking?>(null) }

    var nowInstant by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1_000)
            nowInstant = Instant.now()
        }
    }

    val filteredBookings = remember(bookings, selectedFilter) {
        val key = selectedFilter.statusKey
        if (key == null) bookings else bookings.filter { it.status == key }
    }
    val activeBookedList = remember(filteredBookings) {
        filteredBookings.filter { it.status == "booked" }
    }
    val nonBookedList = remember(filteredBookings) {
        filteredBookings.filter { it.status != "booked" }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(SeatSenseColors.BgMint),
        contentPadding = PaddingValues(top = 10.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (error != null || notice != null) {
            item {
                StatusFeedbackBanner(
                    error = error,
                    notice = notice,
                    onDismiss = onClearFeedback,
                )
            }
        }

        // Status filter chips
        item {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(BookingFilter.entries) { filter ->
                    val selected = filter == selectedFilter
                    val count = counts[filter] ?: 0
                    val bgColor = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft
                    val textColor = if (selected) Color.White else SeatSenseColors.TextSecondary
                    Surface(
                        color = bgColor,
                        shape = RoundedCornerShape(999.dp),
                        border = if (selected) {
                            BorderStroke(2.dp, SeatSenseColors.BrandAqua)
                        } else {
                            null
                        },
                        shadowElevation = if (selected) 2.dp else 0.dp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .clickable { selectedFilter = filter },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (selected && filter == BookingFilter.Booked) {
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .clip(CircleShape)
                                        .background(SeatSenseColors.BrandAquaGlow),
                                )
                            }
                            Text(
                                text = "${filter.label} ($count)",
                                color = textColor,
                                fontSize = 12.sp,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            )
                        }
                    }
                }
            }
        }

        if (filteredBookings.isEmpty()) {
            item {
                EmptyBookingsPanel(
                    hasAnyBookings = bookings.isNotEmpty(),
                    filterLabel = selectedFilter.label,
                    onBookNow = onGoToBooking,
                    onShowAll = { selectedFilter = BookingFilter.All },
                )
            }
        } else {
            items(activeBookedList, key = { "epass-${it.id}" }) { booking ->
                Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                    BoardingPassTicketCard(
                        booking = booking,
                        user = user,
                        token = checkInTokens[booking.id],
                        creatingFallbackCode = booking.id in fallbackCodeBusyIds,
                        fallbackCodeError = fallbackCodeErrors[booking.id],
                        nowInstant = nowInstant,
                        busy = busy,
                        onGenerateQr = { onGenerateQr(booking.id) },
                        onCreateFallbackCode = { onCreateFallbackCode(booking.id) },
                        onCopyFallbackCode = { code ->
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            if (clipboard != null) {
                                clipboard.setPrimaryClip(ClipData.newPlainText("UTH SeatSense Fallback Code", code))
                                onFeedbackNotice("Đã sao chép mã dự phòng.")
                            } else {
                                onFeedbackError("Không thể sao chép tự động. Hãy đọc mã này cho thủ thư.")
                            }
                        },
                        onSaveQr = { bitmap ->
                            scope.launch {
                                val savedPath = saveQrBitmapToDevice(context, bitmap, booking.id)
                                if (savedPath != null) {
                                    onFeedbackNotice("Đã lưu ảnh QR vào $savedPath")
                                } else {
                                    onFeedbackError("Không thể lưu ảnh QR vào bộ nhớ thiết bị.")
                                }
                            }
                        },
                        onScanQr = onScanQr,
                        onRequestCancel = { cancelTarget = booking },
                    )
                }
            }

            items(nonBookedList, key = { "card-${it.id}" }) { booking ->
                Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                    BookingHistoryCard(
                        booking = booking,
                        canCancel = SeatSenseFormatters.canCancelBooking(booking, nowInstant),
                        busy = busy,
                        onRequestCancel = { cancelTarget = booking },
                        onRequestEarlyReturn = { earlyReturnTarget = booking },
                    )
                }
            }
        }
    }

    cancelTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { cancelTarget = null },
            title = { Text("Xác nhận hủy đặt phòng", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    "Bạn có chắc muốn hủy lượt đặt ${target.roomName} (${SeatSenseFormatters.formatTimeRange(target.startsAt, target.endsAt)})?\n\nLưu ý: Hệ thống cho phép hủy trước hạn check-in (kể cả khi đã check-in sớm trước giờ ca bắt đầu).",
                    fontSize = 12.5.sp,
                    color = SeatSenseColors.TextSecondary,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val id = target.id
                        cancelTarget = null
                        onCancelBooking(id)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.ErrorRed),
                ) {
                    Text("Hủy lượt đặt")
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { cancelTarget = null }) {
                    Text("Giữ lại")
                }
            },
        )
    }

    earlyReturnTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { earlyReturnTarget = null },
            title = { Text("Xác nhận trả phòng sớm", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    "Bạn xác nhận nhóm đã kết thúc sử dụng ${target.roomName} và trả lại phòng sớm ngay bây giờ?\n\nPhòng sẽ được giải phóng ngay để sinh viên khác có thể đặt.",
                    fontSize = 12.5.sp,
                    color = SeatSenseColors.TextSecondary,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val id = target.id
                        earlyReturnTarget = null
                        onReturnBookingEarly(id)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                ) {
                    Text("Xác nhận trả phòng")
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { earlyReturnTarget = null }) {
                    Text("Tiếp tục sử dụng")
                }
            },
        )
    }
}

@Composable
private fun BoardingPassTicketCard(
    booking: Booking,
    user: UserProfile,
    token: CheckInToken?,
    creatingFallbackCode: Boolean,
    fallbackCodeError: String?,
    nowInstant: Instant,
    busy: Boolean,
    onGenerateQr: () -> Unit,
    onCreateFallbackCode: () -> Unit,
    onCopyFallbackCode: (String) -> Unit,
    onSaveQr: (Bitmap) -> Unit,
    onScanQr: () -> Unit,
    onRequestCancel: () -> Unit,
) {
    val qrActive = remember(token, nowInstant) {
        MyBookingsTicketHelper.isQrTokenActive(token, nowInstant)
    }
    val fallbackCodeValid = remember(token, nowInstant) {
        MyBookingsTicketHelper.isFallbackCodeValid(token, nowInstant)
    }
    val fallbackCodeWindowOpen = remember(booking, token, nowInstant) {
        MyBookingsTicketHelper.isFallbackCodeWindowOpen(booking, token, nowInstant)
    }
    val qrPayload = remember(token, qrActive) {
        if (!qrActive) {
            null
        } else {
            token?.let {
                JSONObject()
                    .put("booking_id", it.bookingId)
                    .put("qr_token", it.token)
                    .toString()
            }
        }
    }
    val qrBitmap = remember(qrPayload) {
        qrPayload?.let { generateQrBitmap(it) }
    }
    val (countdownText, insideOrPastWindow) = SeatSenseFormatters.checkInCountdownText(
        booking = booking,
        nowInstant = nowInstant,
    )
    val (winStartDefault, winEndDefault) = remember(
        booking.startsAt,
        booking.bookingKind,
        booking.checkinOpenAt,
        booking.checkinDeadline,
    ) {
        SeatSenseFormatters.checkInWindowRangeForBooking(booking)
    }
    val winStart = remember(token, winStartDefault) {
        token?.validFrom
            ?.takeIf { it.isNotBlank() }
            ?.let { SeatSenseFormatters.formatLocalTimeHm(it) }
            ?.takeIf { it != "--:--" }
            ?: winStartDefault
    }
    val winEnd = remember(token, winEndDefault) {
        token?.expiresAt
            ?.takeIf { it.isNotBlank() }
            ?.let { SeatSenseFormatters.formatLocalTimeHm(it) }
            ?.takeIf { it != "--:--" }
            ?: winEndDefault
    }
    val canCancel = SeatSenseFormatters.canCancelBooking(booking, nowInstant)
    val cancelDeadline = remember(booking.startsAt, booking.checkinDeadline, booking.bookingKind) {
        val deadlineInstant = SeatSenseFormatters.effectiveCheckInDeadlineInstant(booking)
        deadlineInstant?.let { SeatSenseFormatters.formatLocalTimeHm(it.toString()) } ?: "--:--"
    }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f)),
        shadowElevation = 4.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            // Top Teal Boarding Pass Header
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(SeatSenseColors.BrandTealMid)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        color = Color.White.copy(alpha = 0.15f),
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.2f)),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_epass,
                                contentDescription = null,
                                tint = SeatSenseColors.BrandAquaGlow,
                                modifier = Modifier.size(width = 11.dp, height = 9.dp),
                            )
                            Text(
                                text = "UTH-SeatSense E-Pass",
                                color = SeatSenseColors.BrandAquaGlow,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }

                    Surface(
                        color = Color.White.copy(alpha = 0.1f),
                        shape = RoundedCornerShape(4.dp),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.15f)),
                    ) {
                        Text(
                            text = "#UTH-BK${booking.id}",
                            color = Color.White,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                        )
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = booking.roomName,
                            color = Color.White,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Spacer(Modifier.width(8.dp))
                        Surface(
                            color = Color.White.copy(alpha = 0.12f),
                            shape = RoundedCornerShape(4.dp),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                DrawableIcon(
                                    resId = R.drawable.ic_group,
                                    contentDescription = null,
                                    tint = Color.White.copy(alpha = 0.9f),
                                    modifier = Modifier.size(width = 11.dp, height = 8.dp),
                                )
                                Text(
                                    text = "Nhóm ${booking.participantCount} người",
                                    color = Color.White.copy(alpha = 0.95f),
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_location,
                            contentDescription = null,
                            tint = Color(0xFFBEECE0),
                            modifier = Modifier.size(width = 8.dp, height = 10.dp),
                        )
                        val place = buildString {
                            if (!booking.location.isNullOrBlank()) append("${booking.location} • ")
                            append(booking.campusCode ?: booking.building ?: "Thư viện UTH")
                            if (booking.roomCode.isNotBlank()) append(" (${booking.roomCode})")
                        }
                        Text(
                            text = place,
                            color = Color(0xFFBEECE0),
                            fontSize = 12.sp,
                        )
                    }
                }

                HorizontalDivider(color = Color.White.copy(alpha = 0.18f))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "THỜI GIAN",
                            color = SeatSenseColors.BrandAquaGlow.copy(alpha = 0.85f),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(
                            text = "${SeatSenseFormatters.formatTimeRange(booking.startsAt, booking.endsAt)} (${SeatSenseFormatters.formatLocalShortDate(booking.startsAt)})",
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "NGƯỜI ĐẶT",
                            color = SeatSenseColors.BrandAquaGlow.copy(alpha = 0.85f),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(
                            text = "${user.displayName} (${user.email.substringBefore("@")})",
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            // Perforated Tear Line with Semicircle Notches
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(26.dp)
                    .background(Color.White),
                contentAlignment = Alignment.Center,
            ) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val radius = 13.dp.toPx()
                    drawCircle(
                        color = SeatSenseColors.BgMint,
                        radius = radius,
                        center = Offset(0f, size.height / 2f),
                    )
                    drawCircle(
                        color = SeatSenseColors.BgMint,
                        radius = radius,
                        center = Offset(size.width, size.height / 2f),
                    )
                    drawLine(
                        color = SeatSenseColors.BorderSubtle.copy(alpha = 0.7f),
                        start = Offset(radius + 8.dp.toPx(), size.height / 2f),
                        end = Offset(size.width - radius - 8.dp.toPx(), size.height / 2f),
                        strokeWidth = 2.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 10f), 0f),
                    )
                }
            }

            // Bottom QR Stub & Actions
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                // Countdown Pill
                Surface(
                    color = if (insideOrPastWindow) {
                        SeatSenseColors.ErrorBg.copy(alpha = 0.6f)
                    } else {
                        SeatSenseColors.BgSoft
                    },
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(
                        1.dp,
                        if (insideOrPastWindow) SeatSenseColors.ErrorBg else SeatSenseColors.BrandMint,
                    ),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 13.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_hourglass,
                            contentDescription = null,
                            tint = if (insideOrPastWindow) SeatSenseColors.ErrorRed else SeatSenseColors.BrandTeal,
                            modifier = Modifier.size(width = 10.dp, height = 12.dp),
                        )
                        Text(
                            text = countdownText,
                            color = if (insideOrPastWindow) SeatSenseColors.ErrorRed else SeatSenseColors.BrandTeal,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                // High Contrast QR Frame
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(2.dp, SeatSenseColors.BrandTeal.copy(alpha = 0.2f)),
                    shadowElevation = 2.dp,
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (qrBitmap != null) {
                            Image(
                                bitmap = qrBitmap.asImageBitmap(),
                                contentDescription = "Mã QR check-in lượt đặt #${booking.id}",
                                modifier = Modifier.size(176.dp),
                            )
                        } else {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .size(176.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(SeatSenseColors.BgSoft),
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.padding(14.dp),
                                ) {
                                    DrawableIcon(
                                        resId = R.drawable.ic_qr_mini,
                                        contentDescription = null,
                                        tint = SeatSenseColors.BrandTeal,
                                        modifier = Modifier.size(34.dp),
                                    )
                                    Text(
                                        text = if (token != null && !qrActive) {
                                            "Mã QR đã hết khung giờ check-in"
                                        } else {
                                            "Bấm để cấp mã QR dùng một lần"
                                        },
                                        color = SeatSenseColors.TextSecondary,
                                        fontSize = 11.5.sp,
                                        textAlign = TextAlign.Center,
                                    )
                                    Button(
                                        onClick = onGenerateQr,
                                        enabled = !busy && !(token != null && !qrActive),
                                        colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                                        shape = RoundedCornerShape(8.dp),
                                    ) {
                                        Text("Cấp mã QR", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }

                        HorizontalDivider(color = SeatSenseColors.BgTrack, modifier = Modifier.width(196.dp))

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "ID lượt đặt:",
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                            )
                            Surface(
                                color = SeatSenseColors.BgSoftStrong,
                                shape = RoundedCornerShape(4.dp),
                            ) {
                                Text(
                                    text = booking.id.toString(),
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                )
                            }
                            Text(
                                text = "(Mã vé #UTH-BK${booking.id})",
                                color = SeatSenseColors.TextMuted,
                                fontSize = 10.sp,
                                fontFamily = FontFamily.Monospace,
                            )
                        }

                        if (booking.status == "booked") {
                            if (token != null && qrActive) {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Text(
                                        text = buildAnnotatedString {
                                            append("Phòng: ")
                                            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = SeatSenseColors.TextPrimary)) {
                                                append(booking.roomCode.ifBlank { booking.roomName })
                                            }
                                            append(" · ID lượt đặt: ")
                                            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = SeatSenseColors.TextPrimary)) {
                                                append("#${booking.id}")
                                            }
                                        },
                                        color = SeatSenseColors.TextSecondary,
                                        fontSize = 11.5.sp,
                                    )

                                    Surface(
                                        color = Color(0xFFEAF3EF),
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 14.dp, vertical = 14.dp),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(5.dp),
                                        ) {
                                            Text(
                                                text = "Mã dự phòng 5 ký tự",
                                                color = SeatSenseColors.TextMuted,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                            if (fallbackCodeValid) {
                                                SelectionContainer {
                                                    Text(
                                                        text = token.fallbackCode.orEmpty(),
                                                        color = SeatSenseColors.TextNavy,
                                                        fontSize = 28.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        fontFamily = FontFamily.Monospace,
                                                        letterSpacing = 5.sp,
                                                    )
                                                }
                                                Text(
                                                    text = "Có hiệu lực đến ${SeatSenseFormatters.formatLocalTimeHm(token.fallbackCodeExpiresAt)}",
                                                    color = SeatSenseColors.TextMuted,
                                                    fontSize = 11.sp,
                                                )
                                            } else {
                                                Text(
                                                    text = if (fallbackCodeWindowOpen) {
                                                        "Chưa có mã đang hiệu lực. Tạo mã khi không thể quét QR."
                                                    } else {
                                                        "Mã dự phòng khả dụng trong khung giờ check-in."
                                                    },
                                                    color = SeatSenseColors.TextMuted,
                                                    fontSize = 11.sp,
                                                    textAlign = TextAlign.Center,
                                                )
                                            }
                                        }
                                    }

                                    if (!fallbackCodeError.isNullOrBlank()) {
                                        Surface(
                                            color = SeatSenseColors.ErrorBg,
                                            shape = RoundedCornerShape(8.dp),
                                            modifier = Modifier.fillMaxWidth(),
                                        ) {
                                            Text(
                                                text = fallbackCodeError,
                                                color = SeatSenseColors.ErrorText,
                                                fontSize = 11.sp,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                            )
                                        }
                                    }

                                    Button(
                                        onClick = onCreateFallbackCode,
                                        enabled = fallbackCodeWindowOpen && !creatingFallbackCode && !busy,
                                        shape = RoundedCornerShape(8.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Text(
                                            text = when {
                                                creatingFallbackCode -> "Đang tạo mã…"
                                                fallbackCodeValid -> "Tạo mã dự phòng mới"
                                                else -> "Tạo mã dự phòng"
                                            },
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }

                                    if (fallbackCodeValid) {
                                        OutlinedButton(
                                            onClick = { onCopyFallbackCode(token.fallbackCode.orEmpty()) },
                                            enabled = !busy,
                                            shape = RoundedCornerShape(8.dp),
                                            border = BorderStroke(1.dp, SeatSenseColors.BrandTeal),
                                            modifier = Modifier.fillMaxWidth(),
                                        ) {
                                            Text(
                                                text = "Sao chép mã dự phòng",
                                                color = SeatSenseColors.BrandTeal,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                        }
                                    }

                                    Text(
                                        text = "Nếu camera không quét được, đưa mã phòng và mã dự phòng này cho thủ thư; đọc ID lượt đặt nếu được yêu cầu. Mã hết hạn sau 5 phút và chỉ dùng một lần.",
                                        color = SeatSenseColors.TextMuted,
                                        fontSize = 10.5.sp,
                                        lineHeight = 14.5.sp,
                                    )
                                }
                            } else {
                                Text(
                                    text = if (token != null) {
                                        "QR chỉ khả dụng trong khung giờ check-in hợp lệ."
                                    } else {
                                        "Bấm \"Cấp mã QR\" ở trên để nhận mã QR từ máy chủ; khi vào khung giờ check-in có thể tạo mã dự phòng 5 ký tự."
                                    },
                                    color = SeatSenseColors.TextMuted,
                                    fontSize = 10.5.sp,
                                    lineHeight = 14.sp,
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }
                    }
                }

                // Guidance Box
                Surface(
                    color = SeatSenseColors.BgSoft,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.3f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(11.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_info,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandTeal,
                            modifier = Modifier
                                .padding(top = 2.dp)
                                .size(width = 13.dp, height = 15.dp),
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = buildAnnotatedString {
                                    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = SeatSenseColors.TextPrimary)) {
                                        append("Thời gian check-in hợp lệ: ")
                                    }
                                    withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = SeatSenseColors.BrandTeal)) {
                                        append("$winStart – $winEnd")
                                    }
                                },
                                fontSize = 11.sp,
                            )
                            Text(
                                text = if (booking.bookingKind == "follow_up") {
                                    "(Lượt nhận thêm: check-in trong 15 phút từ lúc đặt; mã QR chỉ dùng một lần)."
                                } else {
                                    "(Ca đặt trước: mở check-in từ 15 phút trước đến đúng giờ ca; mã QR chỉ dùng một lần)."
                                },
                                color = SeatSenseColors.TextMuted,
                                fontSize = 10.sp,
                                lineHeight = 14.sp,
                            )
                        }
                    }
                }

                // Action Buttons
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (qrBitmap != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Button(
                                onClick = { onSaveQr(qrBitmap) },
                                enabled = !busy,
                                shape = RoundedCornerShape(8.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                                modifier = Modifier.weight(1f),
                            ) {
                                DrawableIcon(
                                    resId = R.drawable.ic_download,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(11.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                                Text("Lưu ảnh QR", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(
                                onClick = onScanQr,
                                enabled = !busy,
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, SeatSenseColors.BrandTeal),
                                modifier = Modifier.weight(1f),
                            ) {
                                Text("Quét check-in", color = SeatSenseColors.BrandTeal, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    } else {
                        Button(
                            onClick = onScanQr,
                            enabled = !busy,
                            shape = RoundedCornerShape(8.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_qr_mini,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(13.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text("Quét QR check-in ngay", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }

                    OutlinedButton(
                        onClick = onRequestCancel,
                        enabled = !busy && canCancel,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(
                            1.dp,
                            if (canCancel) SeatSenseColors.ErrorRed.copy(alpha = 0.35f) else SeatSenseColors.BorderSubtle,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_cancel,
                            contentDescription = null,
                            tint = if (canCancel) SeatSenseColors.ErrorRed else SeatSenseColors.TextMuted,
                            modifier = Modifier.size(12.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (canCancel) "Hủy đặt phòng" else "Đã qua hạn hủy trực tuyến",
                            color = if (canCancel) SeatSenseColors.ErrorRed else SeatSenseColors.TextMuted,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }

                    Text(
                        text = if (canCancel) {
                            "* Được phép hủy trước hạn check-in $cancelDeadline (kể cả đã check-in sớm khi ca chưa bắt đầu)."
                        } else {
                            "* Đã qua hạn hủy trực tuyến; nếu cần hỗ trợ vui lòng liên hệ quầy thủ thư."
                        },
                        color = SeatSenseColors.TextMuted,
                        fontSize = 10.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun BookingHistoryCard(
    booking: Booking,
    canCancel: Boolean = false,
    busy: Boolean = false,
    onRequestCancel: () -> Unit = {},
    onRequestEarlyReturn: () -> Unit = {},
) {
    val statusColor = when (booking.status) {
        "checked_in", "completed" -> SeatSenseColors.SuccessGreen
        "cancelled" -> SeatSenseColors.TextMuted
        "no_show" -> SeatSenseColors.ErrorRed
        else -> SeatSenseColors.BrandTeal
    }
    val statusBg = when (booking.status) {
        "checked_in", "completed" -> SeatSenseColors.SuccessBg
        "cancelled" -> SeatSenseColors.BgSoftStrong
        "no_show" -> SeatSenseColors.ErrorBg
        else -> SeatSenseColors.BrandMint
    }
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f)),
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = booking.roomName,
                        color = SeatSenseColors.TextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = "#UTH-BK${booking.id} · ${booking.campusCode ?: booking.roomCode}",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 11.sp,
                    )
                }
                Surface(
                    color = statusBg,
                    shape = RoundedCornerShape(6.dp),
                ) {
                    Text(
                        text = SeatSenseFormatters.bookingStatusLabel(booking.status),
                        color = statusColor,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_clock,
                    contentDescription = null,
                    tint = SeatSenseColors.TextMuted,
                    modifier = Modifier.size(11.dp),
                )
                Text(
                    text = "${SeatSenseFormatters.formatTimeRange(booking.startsAt, booking.endsAt)} · ${SeatSenseFormatters.formatLocalShortDate(booking.startsAt)}",
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 11.5.sp,
                )
                Text("•", color = SeatSenseColors.BorderSubtle)
                Text(
                    text = "${booking.participantCount} thành viên",
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 11.5.sp,
                )
            }
            if (booking.status == "cancelled" && !booking.cancellationReason.isNullOrBlank()) {
                Surface(
                    color = SeatSenseColors.BgSoft,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "Lý do hủy: ${booking.cancellationReason}",
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 11.sp,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
            if (booking.status == "checked_in") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = onRequestEarlyReturn,
                        enabled = !busy,
                        shape = RoundedCornerShape(8.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = "Trả phòng sớm",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    if (canCancel) {
                        OutlinedButton(
                            onClick = onRequestCancel,
                            enabled = !busy,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.4f)),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(
                                text = "Hủy đặt phòng",
                                color = SeatSenseColors.ErrorRed,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyBookingsPanel(
    hasAnyBookings: Boolean,
    filterLabel: String,
    onBookNow: () -> Unit,
    onShowAll: () -> Unit,
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f)),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp),
    ) {
        Column(
            modifier = Modifier.padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = if (hasAnyBookings) "Không có lượt đặt ở trạng thái \"$filterLabel\"." else "Bạn chưa có lượt đặt phòng nào.",
                color = SeatSenseColors.TextSecondary,
                fontSize = 13.sp,
                textAlign = TextAlign.Center,
            )
            if (hasAnyBookings) {
                OutlinedButton(onClick = onShowAll, shape = RoundedCornerShape(10.dp)) {
                    Text("Xem tất cả lịch đặt", color = SeatSenseColors.BrandTeal)
                }
            } else {
                Button(
                    onClick = onBookNow,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                ) {
                    Text("Đặt phòng học nhóm ngay", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

internal fun generateQrBitmap(payload: String, sizePx: Int = 640): Bitmap {
    val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, sizePx, sizePx)
    val darkTeal = 0xFF00594C.toInt()
    return Bitmap.createBitmap(matrix.width, matrix.height, Bitmap.Config.ARGB_8888).apply {
        for (x in 0 until matrix.width) {
            for (y in 0 until matrix.height) {
                setPixel(x, y, if (matrix[x, y]) darkTeal else android.graphics.Color.WHITE)
            }
        }
    }
}

private suspend fun saveQrBitmapToDevice(
    context: Context,
    bitmap: Bitmap,
    bookingId: Int,
): String? = withContext(Dispatchers.IO) {
    val filename = "UTH_SeatSense_QR_BK${bookingId}_${System.currentTimeMillis()}.png"
    try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/UTH-SeatSense")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return@withContext null
            resolver.openOutputStream(uri)?.use { stream ->
                if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)) {
                    return@withContext null
                }
            } ?: return@withContext null
            values.clear()
            values.put(MediaStore.Images.Media.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            "Pictures/UTH-SeatSense/$filename"
        } else {
            val dir = context.getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: context.filesDir
            if (!dir.exists()) dir.mkdirs()
            val file = File(dir, filename)
            FileOutputStream(file).use { stream ->
                if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)) {
                    return@withContext null
                }
            }
            file.absolutePath
        }
    } catch (_: IOException) {
        null
    }
}
