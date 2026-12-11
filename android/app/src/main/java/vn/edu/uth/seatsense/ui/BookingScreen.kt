package vn.edu.uth.seatsense.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import org.json.JSONException
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.ApiFailure
import vn.edu.uth.seatsense.data.AvailabilitySlot
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.MobileMockData
import vn.edu.uth.seatsense.data.Room
import java.io.IOException
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
internal fun BookingTopBar(
    onBack: () -> Unit,
    onOpenHelp: () -> Unit,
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
                .padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .clickable { onBack() },
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_arrow_back,
                        contentDescription = "Quay lại",
                        tint = SeatSenseColors.TextPrimary,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Text(
                    text = "Đặt phòng học nhóm",
                    color = SeatSenseColors.TextPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .clickable { onOpenHelp() },
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_help,
                    contentDescription = "Quy định đặt phòng",
                    tint = SeatSenseColors.TextSecondary,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

@Composable
internal fun BookingScreen(
    topicRooms: List<Room>,
    existingBookings: List<Booking>,
    initialSelectedRoomId: Int?,
    defaultStudentCode: String = "",
    busy: Boolean,
    error: String?,
    notice: String?,
    onClearFeedback: () -> Unit,
    onError: (String) -> Unit,
    onCreateBooking: (
        roomId: Int,
        startsAt: OffsetDateTime,
        endsAt: OffsetDateTime,
        participants: Int,
        studentCode: String?,
        purpose: String?,
    ) -> Unit,
    onLoadAvailability: suspend (roomId: Int, date: String) -> List<AvailabilitySlot> = { _, _ -> emptyList() },
    onSessionExpired: (String?) -> Unit = {},
    showHelpDialog: Boolean,
    onDismissHelpDialog: () -> Unit,
) {
    var selectedRoomId by remember(topicRooms, initialSelectedRoomId) {
        mutableStateOf(
            initialSelectedRoomId?.takeIf { id -> topicRooms.any { it.id == id } }
                ?: topicRooms.firstOrNull()?.id,
        )
    }
    val selectedRoom = remember(topicRooms, selectedRoomId) {
        topicRooms.firstOrNull { it.id == selectedRoomId }
    }

    val today = remember { LocalDate.now() }
    val advanceDates = remember(today) { (0L..7L).map { today.plusDays(it) } }
    var selectedDateIndex by remember { mutableIntStateOf(0) }
    val selectedDate = advanceDates[selectedDateIndex]

    var serverBusySlots by remember { mutableStateOf<List<AvailabilitySlot>?>(null) }
    var loadingAvailability by remember { mutableStateOf(false) }
    var availabilityError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(selectedRoomId, selectedDate, existingBookings.size) {
        val rId = selectedRoomId
        if (rId == null) {
            serverBusySlots = null
            loadingAvailability = false
            availabilityError = null
        } else {
            loadingAvailability = true
            availabilityError = null
            try {
                val collected = onLoadAvailability(rId, selectedDate.toString())
                serverBusySlots = collected.distinctBy { it.startsAt to it.endsAt }
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                serverBusySlots = null
                if (failure.requiresRelogin) {
                    onSessionExpired(failure.message)
                } else {
                    availabilityError = failure.message
                }
            } catch (_: IOException) {
                serverBusySlots = null
                availabilityError = "Không tải được khung giờ bận từ máy chủ."
            } catch (_: JSONException) {
                serverBusySlots = null
                availabilityError = "Dữ liệu lịch phòng từ máy chủ không hợp lệ."
            } finally {
                loadingAvailability = false
            }
        }
    }

    val now = OffsetDateTime.now()
    val presetSlots = remember(
        selectedDate,
        selectedRoomId,
        existingBookings,
        serverBusySlots,
        now.hour,
        now.minute,
    ) {
        SeatSenseFormatters.generatePresetSlots(
            date = selectedDate,
            now = OffsetDateTime.now(),
            existingBookings = existingBookings,
            roomId = selectedRoomId,
            busySlots = serverBusySlots,
        )
    }
    var useCustomTime by remember { mutableStateOf(false) }
    var selectedSlotId by remember(selectedDate, selectedRoomId) {
        mutableStateOf(
            presetSlots.firstOrNull { it.state == SlotState.Available }?.id,
        )
    }
    LaunchedEffect(presetSlots, useCustomTime) {
        if (!useCustomTime && presetSlots.none { it.id == selectedSlotId && it.state == SlotState.Available }) {
            selectedSlotId = presetSlots.firstOrNull { it.state == SlotState.Available }?.id
        }
    }

    // Legacy custom-time state is retained for state restoration; only fixed shifts are selectable.
    var customStartTime by remember(selectedDate) {
        mutableStateOf(
            if (selectedDate == today) {
                LocalTime.now().plusMinutes(15).withSecond(0).withNano(0)
            } else {
                LocalTime.of(8, 0)
            },
        )
    }
    var customDurationMinutes by remember { mutableIntStateOf(60) }

    val minParticipants = 7
    val maxParticipants = remember(selectedRoom) {
        (selectedRoom?.capacity ?: minParticipants).coerceAtLeast(minParticipants)
    }
    var participants by remember(selectedRoomId, maxParticipants) {
        mutableIntStateOf(minParticipants.coerceAtMost(maxParticipants))
    }
    var studentCode by remember(defaultStudentCode) {
        mutableStateOf(defaultStudentCode.filter(Char::isDigit))
    }
    var selectedPurpose by remember { mutableStateOf("group") }

    val selectedPreset = presetSlots.firstOrNull { it.id == selectedSlotId && it.state == SlotState.Available }
    val computedWindow: Pair<OffsetDateTime, OffsetDateTime>? = remember(
        useCustomTime,
        selectedPreset,
        selectedDate,
        customStartTime,
        customDurationMinutes,
    ) {
        if (!useCustomTime) {
            selectedPreset?.let { it.startsAt to it.endsAt }
        } else {
            val zone = OffsetDateTime.now().offset
            val start = selectedDate.atTime(customStartTime).atZone(zone).toOffsetDateTime()
            val end = start.plusMinutes(customDurationMinutes.toLong())
            start to end
        }
    }
    val customOverlapsBusy = remember(useCustomTime, computedWindow, serverBusySlots) {
        useCustomTime && computedWindow != null && SeatSenseFormatters.windowOverlapsBusySlots(
            startsInstant = computedWindow.first.toInstant(),
            endsInstant = computedWindow.second.toInstant(),
            busySlots = serverBusySlots,
        )
    }

    val hmFormatter = remember { DateTimeFormatter.ofPattern("HH:mm", Locale.US) }
    val summaryTimeLabel = computedWindow?.let { (start, end) ->
        "${start.toLocalTime().format(hmFormatter)} - ${end.toLocalTime().format(hmFormatter)}"
    } ?: "Chưa chọn giờ"

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SeatSenseColors.BgMint),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(bottom = 128.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            if (error != null || notice != null) {
                StatusFeedbackBanner(
                    error = error,
                    notice = notice,
                    onDismiss = onClearFeedback,
                )
            }

            // Step 1: Select Topic Room
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                StepHeader(
                    number = 1,
                    title = "Chọn phòng học chuyên đề",
                    trailingBadge = selectedRoom?.campusCode?.let {
                        if (it == "CS1") "CS1 - Võ Oanh" else "CS3 - Tòa K"
                    } ?: "CS1 - Võ Oanh",
                )
                if (topicRooms.isEmpty()) {
                    Surface(
                        color = Color.White,
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.5f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = "Hiện chưa có phòng học chuyên đề đang hoạt động để đặt.",
                            color = SeatSenseColors.TextMuted,
                            fontSize = 12.5.sp,
                            modifier = Modifier.padding(16.dp),
                        )
                    }
                } else {
                    topicRooms.chunked(2).forEach { rowRooms ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            rowRooms.forEach { room ->
                                TopicRoomSelectCard(
                                    room = room,
                                    selected = room.id == selectedRoomId,
                                    onSelect = { selectedRoomId = room.id },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            if (rowRooms.size == 1) {
                                Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }

            // Step 2: Select Date
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                    StepHeader(
                        number = 2,
                        title = "Chọn ngày sử dụng",
                        trailingText = SeatSenseFormatters.formatMonthYear(selectedDate),
                    )
                }
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    itemsIndexed(advanceDates) { index, date ->
                        val active = index == selectedDateIndex
                        Surface(
                            color = if (active) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(12.dp),
                            shadowElevation = if (active) 2.dp else 0.dp,
                            modifier = Modifier
                                .width(66.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable { selectedDateIndex = index },
                        ) {
                            Column(
                                modifier = Modifier.padding(vertical = 10.dp, horizontal = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    text = SeatSenseFormatters.dayTitleLabel(index, date),
                                    color = if (active) Color.White.copy(alpha = 0.9f) else SeatSenseColors.TextSecondary,
                                    fontSize = 10.sp,
                                    fontWeight = if (active) FontWeight.Medium else FontWeight.Normal,
                                    maxLines = 1,
                                )
                                Text(
                                    text = date.dayOfMonth.toString(),
                                    color = if (active) Color.White else SeatSenseColors.TextPrimary,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    text = SeatSenseFormatters.weekdayLabel(date),
                                    color = if (active) Color.White.copy(alpha = 0.9f) else SeatSenseColors.TextSecondary,
                                    fontSize = 10.sp,
                                )
                            }
                        }
                    }
                }
            }

            // Step 3: Select Time Slot (Preset 2h grid + Custom 30–120m toggle)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                StepHeader(
                    number = 3,
                    title = "Chọn khung giờ",
                trailingText = if (loadingAvailability) "Đang kiểm tra..." else "Mỗi ca 2 giờ · đóng cửa 19:30",
                )

                if (availabilityError != null) {
                    Surface(
                        color = SeatSenseColors.WarnBg,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = availabilityError.orEmpty(),
                            color = SeatSenseColors.WarnText,
                            fontSize = 11.5.sp,
                            modifier = Modifier.padding(10.dp),
                        )
                    }
                } else {
                    val busyOnDay = remember(serverBusySlots, selectedDate) {
                        val dayStart = selectedDate.atStartOfDay(java.time.ZoneId.systemDefault()).toInstant()
                        val dayEnd = selectedDate.plusDays(1).atStartOfDay(java.time.ZoneId.systemDefault()).toInstant()
                        serverBusySlots.orEmpty().filter { slot ->
                            val s = SeatSenseFormatters.parseInstantOrNull(slot.startsAt)
                            val e = SeatSenseFormatters.parseInstantOrNull(slot.endsAt)
                            s != null && e != null && s < dayEnd && e > dayStart
                        }
                    }
                    if (busyOnDay.isNotEmpty()) {
                        Surface(
                            color = SeatSenseColors.ErrorBg.copy(alpha = 0.65f),
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.25f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(
                                modifier = Modifier.padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text(
                    text = "Khung giờ đã có lượt đặt:",
                                    color = SeatSenseColors.ErrorText,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    text = busyOnDay.joinToString(" • ") {
                                        SeatSenseFormatters.formatTimeRange(it.startsAt, it.endsAt)
                                    },
                                    color = SeatSenseColors.ErrorRed,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }

                presetSlots.chunked(2).forEach { pair ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        pair.forEach { slot ->
                            TimeSlotCard(
                                slot = slot,
                                selected = !useCustomTime && slot.id == selectedSlotId && slot.state == SlotState.Available,
                                onSelect = {
                                    useCustomTime = false
                                    selectedSlotId = slot.id
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }

                // Custom time mode for bookings outside 2h fixed slots (e.g. evening testing or 30-90m)
                Surface(
                    color = if (useCustomTime) Color.White else SeatSenseColors.BgSoft.copy(alpha = 0.7f),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(
                        width = if (useCustomTime) 1.5.dp else 1.dp,
                        color = if (useCustomTime) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle.copy(alpha = 0.5f),
                    ),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                        .clickable { /* Reservations use fixed two-hour shifts. */ },
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "Chỉ nhận đặt theo ca cố định",
                                    color = SeatSenseColors.TextPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "Chọn một trong sáu khung giờ phía trên",
                                    color = SeatSenseColors.TextMuted,
                                    fontSize = 10.5.sp,
                                )
                            }
                            Surface(
                                color = if (useCustomTime) SeatSenseColors.BrandTeal else Color.White,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, SeatSenseColors.BrandTeal.copy(alpha = 0.4f)),
                            ) {
                                Text(
                                    text = "Ca cố định",
                                    color = if (useCustomTime) Color.White else SeatSenseColors.BrandTeal,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                )
                            }
                        }

                        if (false) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "Bắt đầu: ${customStartTime.format(hmFormatter)}",
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    SmallChipButton("-15p") {
                                        customStartTime = customStartTime.minusMinutes(15)
                                    }
                                    SmallChipButton("+15p") {
                                        customStartTime = customStartTime.plusMinutes(15)
                                    }
                                    if (selectedDate == today) {
                                        SmallChipButton("Sau 10p") {
                                            customStartTime = LocalTime.now().plusMinutes(10).withSecond(0).withNano(0)
                                        }
                                    }
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                listOf(30, 60, 90, 120).forEach { mins ->
                                    val chosen = customDurationMinutes == mins
                                    Surface(
                                        color = if (chosen) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                                        shape = RoundedCornerShape(8.dp),
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(8.dp))
                                            .clickable { customDurationMinutes = mins },
                                    ) {
                                        Text(
                                            text = "${mins}p",
                                            color = if (chosen) Color.White else SeatSenseColors.TextSecondary,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(vertical = 7.dp),
                                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                                        )
                                    }
                                }
                            }
                            if (customOverlapsBusy) {
                                Text(
                                    text = "Khung giờ đang chọn giao với lịch bận của phòng (gồm 15p đệm). Nếu gửi vẫn có thể bị từ chối (409).",
                                    color = SeatSenseColors.ErrorRed,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }
            }

            // Step 4: Participants & Study Purpose
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.4f)),
                shadowElevation = 1.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    StepHeader(number = 4, title = "Thành viên & Mục đích")

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Số lượng sinh viên",
                                color = SeatSenseColors.TextPrimary,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Medium,
                            )
                            Text(
                                text = "Quy định: $minParticipants – $maxParticipants thành viên",
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.sp,
                            )
                        }
                        Surface(
                            color = SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                StepperIconButton(
                                    iconRes = R.drawable.ic_minus,
                                    contentDescription = "Giảm số lượng",
                                    enabled = participants > minParticipants && !busy,
                                    onClick = { if (participants > minParticipants) participants -= 1 },
                                )
                                Text(
                                    text = participants.toString(),
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                StepperIconButton(
                                    iconRes = R.drawable.ic_plus,
                                    contentDescription = "Tăng số lượng",
                                    enabled = participants < maxParticipants && !busy,
                                    onClick = { if (participants < maxParticipants) participants += 1 },
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = SeatSenseColors.BgSoftStrong)

                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "Mục đích sử dụng phòng",
                            color = SeatSenseColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        val purposeOptions = listOf(
                            "group" to "Học nhóm",
                            "research" to "Nghiên cứu",
                            "discussion" to "Thảo luận",
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            purposeOptions.forEach { (code, label) ->
                                val active = selectedPurpose == code
                                Surface(
                                    color = if (active) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable(enabled = !busy) { selectedPurpose = code },
                                ) {
                                    Text(
                                        text = label,
                                        color = if (active) Color.White else SeatSenseColors.TextSecondary,
                                        fontSize = 11.5.sp,
                                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                        textAlign = TextAlign.Center,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 10.dp),
                                    )
                                }
                            }
                        }

                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "MSSV người đặt (tuỳ chọn, chỉ nhập chữ số)",
                            color = SeatSenseColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        OutlinedTextField(
                            value = studentCode,
                            onValueChange = { raw -> studentCode = raw.filter(Char::isDigit).take(20) },
                            placeholder = { Text("VD: 2151050123", fontSize = 12.sp) },
                            enabled = !busy,
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedContainerColor = SeatSenseColors.BgSoft,
                                unfocusedContainerColor = SeatSenseColors.BgSoft,
                                focusedBorderColor = SeatSenseColors.BrandTeal,
                                unfocusedBorderColor = Color.Transparent,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }

        // Sticky Bottom Summary & Confirm Action
        Surface(
            color = Color.White.copy(alpha = 0.96f),
            shadowElevation = 8.dp,
            border = BorderStroke(1.dp, SeatSenseColors.BgSoftStrong),
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Phiếu đặt phòng",
                            color = SeatSenseColors.TextSecondary,
                            fontSize = 11.sp,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = selectedRoom?.name ?: "Chọn phòng",
                                color = SeatSenseColors.BrandTeal,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text("•", color = SeatSenseColors.BorderSubtle, fontWeight = FontWeight.Bold)
                            Text(
                                text = summaryTimeLabel,
                                color = SeatSenseColors.TextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }
                    Surface(
                        color = SeatSenseColors.BrandMint,
                        shape = RoundedCornerShape(999.dp),
                    ) {
                        Text(
                            text = selectedRoom?.campusCode?.let {
                                if (it == "CS1") "CS1 - Võ Oanh" else "CS3 - Tòa K"
                            } ?: "CS1",
                            color = SeatSenseColors.BrandMintText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                        )
                    }
                }

                Button(
                    onClick = {
                        val room = selectedRoom
                        val window = computedWindow
                        if (room == null) {
                            onError("Vui lòng chọn phòng học chuyên đề.")
                        } else if (window == null) {
                            onError("Vui lòng chọn khung giờ còn trống.")
                        } else if (!window.second.isAfter(OffsetDateTime.now().plusMinutes(5))) {
                            onError("Không thể đặt trong năm phút cuối của ca.")
                        } else if (participants < minParticipants || participants > maxParticipants) {
                            onError("Số lượng thành viên phải từ $minParticipants đến $maxParticipants người.")
                        } else {
                            onCreateBooking(
                                room.id,
                                window.first,
                                window.second,
                                participants,
                                studentCode.trim().takeIf { it.isNotEmpty() },
                                selectedPurpose,
                            )
                        }
                    },
                    enabled = !busy && selectedRoom != null && computedWindow != null,
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp),
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_check,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(14.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (busy) "Đang xác nhận..." else "Xác nhận đặt phòng",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }

                computedWindow?.takeIf {
                    it.second.isAfter(OffsetDateTime.now()) &&
                        java.time.Duration.between(OffsetDateTime.now(), it.second).toMinutes() < 30
                }?.let { window ->
                    Text(
                        text = "Ca còn dưới 30 phút. Bạn vẫn có thể đặt; vui lòng trả phòng trước ${window.second.toLocalTime().format(hmFormatter)}.",
                        color = SeatSenseColors.WarnText,
                        fontSize = 11.sp,
                    )
                }
            }
        }
    }

    if (showHelpDialog) {
        AlertDialog(
            onDismissRequest = onDismissHelpDialog,
            title = { Text("Quy định Đặt phòng Chuyên đề", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "• Số lượng thành viên: 7 – 12 sinh viên (tối thiểu 7, không vượt sức chứa phòng).\n" +
                        "• Sáu ca mỗi ngày: 07:30, 09:30, 11:30, 13:30, 15:30, 17:30; mỗi ca 2 giờ, đóng cửa 19:30.\n" +
                        "• Đặt trước tối đa 7 ngày; mỗi sinh viên một lượt/ngày.\n" +
                        "• Ca đặt trước: check-in từ 15 phút trước đến đúng giờ ca. Ca nhận thêm: check-in trong 15 phút từ lúc đặt.\n" +
                        "• Quá hạn tự chuyển no-show; còn dưới 5 phút của ca thì không nhận đặt.\n" +
                        "• Hủy trước hạn check-in, kể cả đã check-in sớm nhưng chưa đến giờ ca.",
                    fontSize = 12.sp,
                    color = SeatSenseColors.TextSecondary,
                    lineHeight = 18.sp,
                )
            },
            confirmButton = {
                OutlinedButton(onClick = onDismissHelpDialog) {
                    Text("Đã hiểu")
                }
            },
        )
    }
}

@Composable
private fun StepHeader(
    number: Int,
    title: String,
    trailingBadge: String? = null,
    trailingText: String? = null,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(20.dp)
                    .clip(CircleShape)
                    .background(SeatSenseColors.BrandTeal),
            ) {
                Text(
                    text = number.toString(),
                    color = Color.White,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
            Text(
                text = title,
                color = SeatSenseColors.TextPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
        if (trailingBadge != null) {
            Surface(
                color = SeatSenseColors.BrandMint,
                shape = RoundedCornerShape(999.dp),
            ) {
                Text(
                    text = trailingBadge,
                    color = SeatSenseColors.BrandMintText,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
        }
        if (trailingText != null) {
            Text(
                text = trailingText,
                color = SeatSenseColors.TextSecondary,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.Medium,
            )
        }
    }
}

@Composable
private fun TopicRoomSelectCard(
    room: Room,
    selected: Boolean,
    onSelect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = if (selected) Color.White else SeatSenseColors.BgSoft,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(
            width = if (selected) 2.dp else 1.dp,
            color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle.copy(alpha = 0.6f),
        ),
        shadowElevation = if (selected) 2.dp else 0.dp,
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable { onSelect() },
    ) {
        Column(
            modifier = Modifier.padding(13.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = room.location ?: room.building ?: room.campusCode ?: "CS1",
                    color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.TextMuted,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Surface(
                    color = if (selected) SeatSenseColors.BrandMint else SeatSenseColors.BgSoftStrong,
                    shape = RoundedCornerShape(999.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (selected) {
                            Box(
                                modifier = Modifier
                                    .size(5.dp)
                                    .clip(CircleShape)
                                    .background(SeatSenseColors.BrandTeal),
                            )
                        }
                        Text(
                            text = if (selected) "Đã chọn" else "Sẵn sàng",
                            color = if (selected) SeatSenseColors.BrandMintText else SeatSenseColors.BrandSlateTeal,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = room.name,
                    color = SeatSenseColors.TextPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_group,
                        contentDescription = null,
                        tint = SeatSenseColors.TextSecondary,
                        modifier = Modifier.size(width = 11.dp, height = 8.dp),
                    )
                    Text(
                        text = "Tối đa ${room.capacity} người (nhóm 2–${minOf(6, room.capacity)})",
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 10.5.sp,
                    )
                }
            }

            val equipmentTags = remember(room.code) {
                MobileMockData.topicRoomEquipmentTags(room.code)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                ChipTag(room.code)
                room.campusCode?.let { ChipTag(it) }
            }
            LazyRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                items(equipmentTags.size) { idx ->
                    ChipTag(equipmentTags[idx])
                }
            }
        }
    }
}

@Composable
private fun ChipTag(text: String) {
    Surface(
        color = SeatSenseColors.BgSoftStrong,
        shape = RoundedCornerShape(4.dp),
    ) {
        Text(
            text = text,
            color = SeatSenseColors.TextSecondary,
            fontSize = 9.5.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

@Composable
private fun TimeSlotCard(
    slot: BookingSlotOption,
    selected: Boolean,
    onSelect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val enabled = slot.state == SlotState.Available
    val bgColor = when {
        !enabled -> SeatSenseColors.BgSoftStrong.copy(alpha = 0.65f)
        selected -> SeatSenseColors.BrandTeal
        else -> Color.White
    }
    val borderColor = when {
        !enabled -> SeatSenseColors.BorderSubtle.copy(alpha = 0.45f)
        selected -> SeatSenseColors.BrandTeal
        else -> SeatSenseColors.BorderSubtle
    }

    Surface(
        color = bgColor,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(if (selected) 2.dp else 1.dp, borderColor),
        modifier = modifier
            .height(58.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = enabled) { onSelect() },
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = slot.label,
                    color = when {
                        !enabled -> SeatSenseColors.TextMuted
                        selected -> Color.White
                        else -> SeatSenseColors.TextPrimary
                    },
                    fontSize = 12.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                    textDecoration = if (slot.state == SlotState.Past) TextDecoration.LineThrough else TextDecoration.None,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    when (slot.state) {
                        SlotState.Past -> {
                            DrawableIcon(
                                resId = R.drawable.ic_lock,
                                contentDescription = null,
                                tint = SeatSenseColors.TextMuted,
                                modifier = Modifier.size(9.dp),
                            )
                            Text("Đã qua", color = SeatSenseColors.TextMuted, fontSize = 10.sp)
                        }
                        SlotState.BookedByUser -> {
                            DrawableIcon(
                                resId = R.drawable.ic_lock,
                                contentDescription = null,
                                tint = SeatSenseColors.ErrorRed,
                                modifier = Modifier.size(9.dp),
                            )
                            Text("Bạn đã đặt", color = SeatSenseColors.ErrorRed, fontSize = 10.sp)
                        }
                        SlotState.Busy -> {
                            DrawableIcon(
                                resId = R.drawable.ic_block,
                                contentDescription = null,
                                tint = SeatSenseColors.WarnAmber,
                                modifier = Modifier.size(9.dp),
                            )
                            Text("Đã bận", color = SeatSenseColors.WarnAmber, fontSize = 10.sp, fontWeight = FontWeight.Medium)
                        }
                        SlotState.Available -> {
                            if (selected) {
                                DrawableIcon(
                                    resId = R.drawable.ic_check_circle,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(10.dp),
                                )
                                Text("Đang chọn", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Medium)
                            } else {
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(SeatSenseColors.BrandSlateTeal),
                                )
                                Text("Còn trống", color = SeatSenseColors.BrandSlateTeal, fontSize = 10.sp, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
            }

            DrawableIcon(
                resId = when {
                    !enabled -> R.drawable.ic_block
                    selected -> R.drawable.ic_radio_checked
                    else -> R.drawable.ic_clock
                },
                contentDescription = null,
                tint = when {
                    !enabled -> SeatSenseColors.TextMuted
                    selected -> Color.White
                    else -> SeatSenseColors.TextMuted
                },
                modifier = Modifier.size(14.dp),
            )
        }
    }
}

@Composable
private fun StepperIconButton(
    iconRes: Int,
    contentDescription: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier
            .size(28.dp)
            .clip(RoundedCornerShape(8.dp))
            .clickable(enabled = enabled) { onClick() },
    ) {
        Box(contentAlignment = Alignment.Center) {
            DrawableIcon(
                resId = iconRes,
                contentDescription = contentDescription,
                tint = if (enabled) SeatSenseColors.TextPrimary else SeatSenseColors.BorderSubtle,
                modifier = Modifier.size(10.dp),
            )
        }
    }
}

@Composable
private fun SmallChipButton(
    label: String,
    onClick: () -> Unit,
) {
    Surface(
        color = SeatSenseColors.BgSoft,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.6f)),
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .clickable { onClick() },
    ) {
        Text(
            text = label,
            color = SeatSenseColors.BrandTeal,
            fontSize = 10.5.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}
