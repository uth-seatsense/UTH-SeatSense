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
    busy: Boolean,
    error: String?,
    notice: String?,
    onClearFeedback: () -> Unit,
    onFeedbackNotice: (String) -> Unit,
    onFeedbackError: (String) -> Unit,
    onGenerateQr: (Int) -> Unit,
    onCancelBooking: (Int) -> Unit,
    onReturnBooking: (Int) -> Unit,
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
    var returnTarget by remember { mutableStateOf<Booking?>(null) }
    var returnConfirmStep by remember { mutableIntStateOf(1) }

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
                        nowInstant = nowInstant,
                        busy = busy,
                        onGenerateQr = { onGenerateQr(booking.id) },
                        onCopyToken = { code ->
                            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            if (clipboard != null) {
                                clipboard.setPrimaryClip(ClipData.newPlainText("UTH SeatSense Check-in Code", code))
                                onFeedbackNotice("Đã sao chép mã check-in.")
                            } else {
                                onFeedbackError("Không thể sao chép tự động. Hãy chạm giữ mã để sao chép.")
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
                        onRequestReturn = { returnTarget = booking; returnConfirmStep = 1 },
                    )
                }
            }

            items(nonBookedList, key = { "card-${it.id}" }) { booking ->
                Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                    BookingHistoryCard(booking = booking)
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
                    "Bạn có chắc muốn hủy lượt đặt ${target.roomName} (${SeatSenseFormatters.formatTimeRange(target.startsAt, target.endsAt)})? Lượt đặt được hủy đến hạn check-in ghi trên vé.",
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
    returnTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { returnTarget = null },
            title = { Text(if (returnConfirmStep == 1) "Bạn muốn trả phòng sớm?" else "Xác nhận kết thúc lượt sử dụng?", fontWeight = FontWeight.Bold) },
            text = { Text(if (returnConfirmStep == 1) "Phòng ${target.roomName} sẽ được mở ngay cho người khác." else "Sau xác nhận này, lượt đặt kết thúc và không thể hoàn tác.") },
            confirmButton = {
                Button(onClick = {
                    if (returnConfirmStep == 1) returnConfirmStep = 2
                    else { val id = target.id; returnTarget = null; onReturnBooking(id) }
                }, enabled = !busy) { Text(if (returnConfirmStep == 1) "Tiếp tục" else "Xác nhận trả phòng") }
            },
            dismissButton = { OutlinedButton(onClick = { returnTarget = null }, enabled = !busy) { Text("Quay lại") } },
        )
    }
}

@Composable
private fun BoardingPassTicketCard(
    booking: Booking,
    user: UserProfile,
    token: CheckInToken?,
    nowInstant: Instant,
    busy: Boolean,
    onGenerateQr: () -> Unit,
    onCopyToken: (String) -> Unit,
    onSaveQr: (Bitmap) -> Unit,
    onScanQr: () -> Unit,
    onRequestCancel: () -> Unit,
    onRequestReturn: () -> Unit,
) {
    val qrPayload = remember(token) {
        token?.let {
            JSONObject()
                .put("booking_id", it.bookingId)
                .put("qr_token", it.token)
                .toString()
        }
    }
    val qrBitmap = remember(qrPayload) {
        qrPayload?.let { generateQrBitmap(it) }
    }
    val (countdownText, insideOrPastWindow) = SeatSenseFormatters.checkInCountdownText(
        startsAtIso = booking.startsAt,
        endsAtIso = booking.endsAt,
        nowInstant = nowInstant,
        checkinOpenAtIso = booking.checkinOpenAt,
        checkinDeadlineIso = booking.checkinDeadline,
    )
    val (winStartDefault, winEndDefault) = remember(
        booking.startsAt, booking.endsAt, booking.checkinOpenAt, booking.checkinDeadline,
    ) {
        SeatSenseFormatters.checkInWindowRange(
            startsAtIso = booking.startsAt,
            endsAtIso = booking.endsAt,
            checkinOpenAtIso = booking.checkinOpenAt,
            checkinDeadlineIso = booking.checkinDeadline,
        )
    }
    val winStart = token?.validFrom?.takeIf { it.isNotBlank() }?.let { SeatSenseFormatters.formatLocalTimeHm(it) }?.takeIf { it != "--:--" } ?: winStartDefault
    val winEnd = remember(token, winEndDefault) {
        token?.expiresAt
            ?.takeIf { it.isNotBlank() }
            ?.let { SeatSenseFormatters.formatLocalTimeHm(it) }
            ?.takeIf { it != "--:--" }
            ?: winEndDefault
    }
    val cancelDeadline = token?.expiresAt?.takeIf { it.isNotBlank() }
        ?.let { SeatSenseFormatters.formatLocalTimeHm(it) }?.takeIf { it != "--:--" } ?: winEndDefault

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
                                        text = "Bấm để cấp mã QR dùng một lần",
                                        color = SeatSenseColors.TextSecondary,
                                        fontSize = 11.5.sp,
                                        textAlign = TextAlign.Center,
                                    )
                                    Button(
                                        onClick = onGenerateQr,
                                        enabled = !busy,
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
                            if (token != null) {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = "Mã xác nhận nhận phòng",
                                        color = SeatSenseColors.TextPrimary,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Surface(
                                        color = SeatSenseColors.BgSoft,
                                        shape = RoundedCornerShape(8.dp),
                                        border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        SelectionContainer {
                                            Text(
                                                text = token.token,
                                                color = SeatSenseColors.TextNavy,
                                                fontSize = 10.5.sp,
                                                fontFamily = FontFamily.Monospace,
                                                lineHeight = 14.sp,
                                                modifier = Modifier.padding(10.dp),
                                            )
                                        }
                                    }
                                    Text(
                                        text = "Đưa ID lượt đặt (${booking.id}) và mã này cho thủ thư. Mã vé #UTH-BK${booking.id} không dùng để check-in.",
                                        color = SeatSenseColors.TextMuted,
                                        fontSize = 10.sp,
                                        lineHeight = 14.sp,
                                    )
                                    OutlinedButton(
                                        onClick = { onCopyToken(token.token) },
                                        enabled = !busy,
                                        shape = RoundedCornerShape(8.dp),
                                        border = BorderStroke(1.dp, SeatSenseColors.BrandTeal),
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Text(
                                            text = "Sao chép mã check-in",
                                            color = SeatSenseColors.BrandTeal,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }
                                }
                            } else {
                                Text(
                                    text = "Bấm \"Cấp mã QR\" ở trên để nhận mã QR và mã xác nhận nhận phòng thật từ máy chủ (dùng khi quét hoặc đưa cho thủ thư).",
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
                                text = if (booking.bookingKind == "follow_up")
                                    "Ca nhận thêm: check-in trong 15 phút từ lúc đặt; mã QR chỉ dùng một lần."
                                else
                                    "Ca đặt trước: check-in từ 15 phút trước đến đúng giờ bắt đầu; mã QR chỉ dùng một lần.",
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
                    if (booking.status == "checked_in") {
                        OutlinedButton(onClick = onRequestReturn, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                            Text("Trả phòng sớm")
                        }
                    }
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
                        enabled = !busy,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.35f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_cancel,
                            contentDescription = null,
                            tint = SeatSenseColors.ErrorRed,
                            modifier = Modifier.size(12.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "Hủy đặt phòng",
                            color = SeatSenseColors.ErrorRed,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }

                    Text(
                        text = "* Bạn có thể hủy trước hạn check-in $cancelDeadline.",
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
private fun BookingHistoryCard(booking: Booking) {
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
