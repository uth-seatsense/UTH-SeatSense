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
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.ApiClient
import vn.edu.uth.seatsense.data.ApiFailure
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.BookingNotice
import vn.edu.uth.seatsense.data.CampusOccupancySummary
import vn.edu.uth.seatsense.data.LibraryNotification
import vn.edu.uth.seatsense.data.MobileMockData
import vn.edu.uth.seatsense.data.Room
import vn.edu.uth.seatsense.data.RoomOccupancy
import vn.edu.uth.seatsense.data.RoomOccupancyHistory
import vn.edu.uth.seatsense.data.RoomOccupancyStatusItem
import vn.edu.uth.seatsense.data.RoomOccupancyStatusOverview
import java.io.IOException
import java.time.Instant
import java.time.temporal.ChronoUnit

internal data class HomeRoomUiItem(
    val id: Int,
    val code: String,
    val name: String,
    val roomType: String,
    val campusCode: String,
    val building: String?,
    val location: String?,
    val capacity: Int,
    val currentCount: Int?,
    val availableSeats: Int?,
    val overCapacity: Boolean?,
    val updatedAt: String?,
    val isStale: Boolean,
    val occupancyStatus: String,
    val crowdLevel: String? = null,
    val recordedAt: String? = null,
    val capacityConfirmed: Boolean = true,
    val countSource: String? = null,
    val bookingStatus: String? = null,
    val activeBookingEndsAt: String? = null,
)

internal data class CampusCameraSummary(
    val totalCapacity: Int,
    val totalPresent: Int?,
    val totalAvailable: Int?,
    val sensorStatus: String,
    val overCapacity: Boolean,
    val latestUpdatedAt: String?,
    val totalMonitoredAreas: Int,
    val freshMonitoredAreas: Int,
    val lastRecordedPresent: Int?,
)

internal object HomeOccupancyHelper {
    private val STALE_OR_OFFLINE_STATUSES = setOf("stale", "offline", "disconnected")

    fun buildRoomsForCampus(
        rooms: List<Room>,
        selectedCampus: String,
        campusStatusOverview: RoomOccupancyStatusOverview?,
    ): List<HomeRoomUiItem> {
        val statusById = campusStatusOverview?.rooms
            ?.associateBy(RoomOccupancyStatusItem::roomId)
            .orEmpty()
        val roomTypeById = rooms.associate { it.id to it.roomType }
        val baseRooms = rooms.filter {
            (it.campusCode ?: "CS1").equals(selectedCampus, ignoreCase = true)
        }
        val mapped = baseRooms.map { room ->
            val st = statusById[room.id]
            val resolvedStatus = st?.dataStatus ?: st?.occupancyStatus ?: "insufficient"
            HomeRoomUiItem(
                id = room.id,
                code = room.code,
                name = room.name,
                roomType = room.roomType,
                campusCode = room.campusCode ?: selectedCampus,
                building = room.building,
                location = room.location,
                capacity = room.capacity,
                currentCount = st?.currentCount,
                availableSeats = st?.availableSeats,
                overCapacity = st?.overCapacity,
                updatedAt = st?.updatedAt ?: st?.recordedAt,
                isStale = st?.isStale ?: false,
                occupancyStatus = resolvedStatus,
                crowdLevel = st?.crowdLevel,
                recordedAt = st?.recordedAt,
                capacityConfirmed = st?.capacityConfirmed ?: room.capacityConfirmed,
                countSource = st?.countSource,
                bookingStatus = st?.bookingStatus,
                activeBookingEndsAt = st?.activeBookingEndsAt,
            )
        }
        val items = if (mapped.isNotEmpty()) {
            mapped
        } else {
            campusStatusOverview?.rooms.orEmpty().map { st ->
                val resolvedStatus = st.dataStatus ?: st.occupancyStatus
                HomeRoomUiItem(
                    id = st.roomId,
                    code = st.roomCode,
                    name = st.roomName,
                    roomType = st.roomType ?: roomTypeById[st.roomId] ?: "free_area",
                    campusCode = st.campusCode ?: selectedCampus,
                    building = st.campusName,
                    location = null,
                    capacity = st.capacity,
                    currentCount = st.currentCount,
                    availableSeats = st.availableSeats,
                    overCapacity = st.overCapacity,
                    updatedAt = st.updatedAt ?: st.recordedAt,
                    isStale = st.isStale,
                    occupancyStatus = resolvedStatus,
                    crowdLevel = st.crowdLevel,
                    recordedAt = st.recordedAt,
                    capacityConfirmed = st.capacityConfirmed,
                    countSource = st.countSource,
                    bookingStatus = st.bookingStatus,
                    activeBookingEndsAt = st.activeBookingEndsAt,
                )
            }
        }
        return items.sortedWith(
            compareBy<HomeRoomUiItem> { if (it.roomType == "free_area") 0 else 1 }
                .thenBy { it.id },
        )
    }

    /** Camera/CV-monitored study areas on a campus (excludes booking-tracked topic rooms unless CV-sourced). */
    fun monitoredRooms(roomsForCampus: List<HomeRoomUiItem>): List<HomeRoomUiItem> {
        val cameraRooms = roomsForCampus.filter {
            it.capacityConfirmed && (it.countSource == "cv" || (it.countSource == null && it.roomType == "free_area"))
        }
        return cameraRooms.ifEmpty { roomsForCampus.filter { it.capacityConfirmed }.ifEmpty { roomsForCampus } }
    }

    fun summarizeCampus(
        roomsForCampus: List<HomeRoomUiItem>,
        campusSummary: CampusOccupancySummary?,
        campusStatusOverview: RoomOccupancyStatusOverview?,
    ): CampusCameraSummary {
        val monitored = monitoredRooms(roomsForCampus)
        val freshCameras = monitored.filter {
            it.occupancyStatus == "fresh" && it.currentCount != null
        }
        val hasCameraAreas = monitored.any {
            it.countSource == "cv" || (it.countSource == null && it.roomType == "free_area")
        }
        val latestUpdatedAt = monitored.mapNotNull { it.recordedAt ?: it.updatedAt }.maxOrNull()
            ?: if (!hasCameraAreas) {
                campusSummary?.updatedAt
                    ?: roomsForCampus.mapNotNull { it.recordedAt ?: it.updatedAt }.maxOrNull()
                    ?: campusStatusOverview?.updatedAt
            } else {
                null
            }

        val sensorStatus = when {
            freshCameras.isNotEmpty() -> "fresh"
            monitored.any { it.occupancyStatus == "stale" } -> "stale"
            monitored.any { it.occupancyStatus == "offline" || it.occupancyStatus == "disconnected" } -> "offline"
            hasCameraAreas -> "insufficient"
            else -> when (campusSummary?.dataStatus) {
                "disconnected" -> "offline"
                else -> campusSummary?.dataStatus ?: "insufficient"
            }
        }

        val confirmedRooms = roomsForCampus.filter { it.capacityConfirmed && it.capacity > 0 }
        val nonStaleCounted = confirmedRooms.filter {
            it.occupancyStatus !in STALE_OR_OFFLINE_STATUSES && it.currentCount != null
        }
        if (sensorStatus !in STALE_OR_OFFLINE_STATUSES && nonStaleCounted.isNotEmpty()) {
            val totalCapacity = nonStaleCounted.sumOf { it.capacity }
            val totalPresent = nonStaleCounted.sumOf { it.currentCount ?: 0 }
            val totalAvailable = if (nonStaleCounted.all { it.availableSeats != null }) {
                nonStaleCounted.sumOf { it.availableSeats ?: 0 }
            } else {
                (totalCapacity - totalPresent).coerceAtLeast(0)
            }
            val overCapacity = nonStaleCounted.any { it.overCapacity == true } ||
                (totalCapacity > 0 && totalPresent > totalCapacity)
            return CampusCameraSummary(
                totalCapacity = totalCapacity,
                totalPresent = totalPresent,
                totalAvailable = totalAvailable,
                sensorStatus = sensorStatus,
                overCapacity = overCapacity,
                latestUpdatedAt = latestUpdatedAt,
                totalMonitoredAreas = monitored.size,
                freshMonitoredAreas = freshCameras.size,
                lastRecordedPresent = totalPresent,
            )
        }

        val fallbackCapacity = confirmedRooms.ifEmpty { monitored }.sumOf { it.capacity }
        val lastRecordedPresent = monitored
            .mapNotNull { it.currentCount }
            .takeIf { it.isNotEmpty() && sensorStatus in STALE_OR_OFFLINE_STATUSES }
            ?.sum()

        return CampusCameraSummary(
            totalCapacity = fallbackCapacity,
            totalPresent = null,
            totalAvailable = null,
            sensorStatus = sensorStatus,
            overCapacity = false,
            latestUpdatedAt = latestUpdatedAt,
            totalMonitoredAreas = monitored.size,
            freshMonitoredAreas = freshCameras.size,
            lastRecordedPresent = lastRecordedPresent,
        )
    }
}

@Composable
internal fun HomeTopBar(
    hasUnreadNotice: Boolean,
    onOpenMap: () -> Unit,
    onOpenNotices: () -> Unit,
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
                .padding(horizontal = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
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
                        contentDescription = "UTH-SeatSense",
                        tint = SeatSenseColors.BrandTeal,
                        modifier = Modifier.size(width = 16.dp, height = 19.dp),
                    )
                }
                Text(
                    text = "UTH-SeatSense",
                    color = SeatSenseColors.BrandTeal,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-0.4).sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    color = SeatSenseColors.BrandMint,
                    shape = RoundedCornerShape(999.dp),
                    shadowElevation = 1.dp,
                    modifier = Modifier
                        .height(32.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { onOpenMap() },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 9.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_map,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandMintText,
                            modifier = Modifier.size(13.dp),
                        )
                        Text(
                            text = "Sơ đồ",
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
                        .clip(CircleShape)
                        .clickable { onOpenNotices() },
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_notifications,
                        contentDescription = "Thông báo thư viện",
                        tint = SeatSenseColors.TextSecondary,
                        modifier = Modifier.size(width = 13.5.dp, height = 17.dp),
                    )
                    if (hasUnreadNotice) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .offset(x = (-5).dp, y = 5.dp)
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(SeatSenseColors.ErrorRed)
                                .border(1.5.dp, SeatSenseColors.BgMint, CircleShape),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun HomeScreen(
    api: ApiClient,
    isStaff: Boolean = false,
    selectedCampus: String,
    rooms: List<Room>,
    bookings: List<Booking>,
    campusSummary: CampusOccupancySummary?,
    campusStatusOverview: RoomOccupancyStatusOverview?,
    busy: Boolean,
    error: String?,
    notice: String?,
    onClearFeedback: () -> Unit,
    onSelectCampus: (String) -> Unit,
    onRefreshCampus: () -> Unit,
    onBookRoom: (Room) -> Unit,
    onOpenMapDialog: Boolean,
    onDismissMapDialog: () -> Unit,
    onSessionExpired: (String?) -> Unit = {},
) {
    val uriHandler = LocalUriHandler.current
    var inspectingRoom by remember { mutableStateOf<HomeRoomUiItem?>(null) }

    val statusById = remember(campusStatusOverview) {
        campusStatusOverview?.rooms?.associateBy(RoomOccupancyStatusItem::roomId).orEmpty()
    }
    val roomsForCampus = remember(rooms, selectedCampus, campusStatusOverview) {
        HomeOccupancyHelper.buildRoomsForCampus(
            rooms = rooms,
            selectedCampus = selectedCampus,
            campusStatusOverview = campusStatusOverview,
        )
    }
    val cs3FreeAreas = remember(roomsForCampus) {
        roomsForCampus.filter { it.roomType == "free_area" }
    }
    val primaryCs3Room = remember(cs3FreeAreas, roomsForCampus) {
        cs3FreeAreas.firstOrNull() ?: roomsForCampus.firstOrNull()
    }
    val cameraSummary = remember(roomsForCampus, campusSummary, campusStatusOverview) {
        HomeOccupancyHelper.summarizeCampus(
            roomsForCampus = roomsForCampus,
            campusSummary = campusSummary,
            campusStatusOverview = campusStatusOverview,
        )
    }
    val totalCapacity = cameraSummary.totalCapacity
    val sensorStatus = cameraSummary.sensorStatus
    val totalPresent = cameraSummary.totalPresent
    val totalAvailable = cameraSummary.totalAvailable
    val campusOverCapacity = cameraSummary.overCapacity
    val latestUpdatedAt = cameraSummary.latestUpdatedAt

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(SeatSenseColors.BgMint),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 88.dp),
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

        item {
            PortalBanner(
                isCs3 = selectedCampus == "CS3",
                onOpenPortal = {
                    runCatching { uriHandler.openUri("https://portal.ut.edu.vn") }
                },
            )
        }

        item {
            CampusSwitcher(
                selectedCampus = selectedCampus,
                onSelectCampus = onSelectCampus,
            )
        }

        item {
            RealtimeSensorBar(
                dataStatus = sensorStatus,
                updatedAt = latestUpdatedAt,
                freshMonitoredAreas = cameraSummary.freshMonitoredAreas,
                totalMonitoredAreas = cameraSummary.totalMonitoredAreas,
                busy = busy,
                onRefresh = onRefreshCampus,
            )
        }

        item {
            CampusOverviewBentoCard(
                selectedCampus = selectedCampus,
                primaryCs3Room = if (selectedCampus == "CS3") primaryCs3Room else null,
                totalCapacity = totalCapacity,
                totalPresent = totalPresent,
                totalAvailable = totalAvailable,
                sensorStatus = sensorStatus,
                overCapacity = campusOverCapacity,
                freshMonitoredAreas = cameraSummary.freshMonitoredAreas,
                totalMonitoredAreas = cameraSummary.totalMonitoredAreas,
                lastRecordedPresent = cameraSummary.lastRecordedPresent,
            )
        }

        if (selectedCampus == "CS1") {
            item {
                SectionRoomsHeader(
                    campusLabel = "Cơ sở 1",
                    count = roomsForCampus.size,
                )
            }
            if (roomsForCampus.isEmpty() && !busy) {
                item { EmptyRoomsCard() }
            } else {
                items(roomsForCampus, key = HomeRoomUiItem::id) { item ->
                    val matchingRoom = rooms.firstOrNull { it.id == item.id }
                    RoomOccupancyCard(
                        item = item,
                        onOpenDetail = { inspectingRoom = item },
                        onBookNow = {
                            if (matchingRoom != null) {
                                onBookRoom(matchingRoom)
                            }
                        },
                    )
                }
            }
        } else {
            if (cs3FreeAreas.size > 1) {
                item {
                    SectionRoomsHeader(
                        campusLabel = "Cơ sở 3",
                        count = cs3FreeAreas.size,
                    )
                }
                items(cs3FreeAreas, key = HomeRoomUiItem::id) { item ->
                    val matchingRoom = rooms.firstOrNull { it.id == item.id }
                    RoomOccupancyCard(
                        item = item,
                        onOpenDetail = { inspectingRoom = item },
                        onBookNow = {
                            if (matchingRoom != null) {
                                onBookRoom(matchingRoom)
                            }
                        },
                    )
                }
            } else if (primaryCs3Room != null) {
                item {
                    val onlyRoom = primaryCs3Room
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                    ) {
                        Surface(
                            color = SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(8.dp),
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { inspectingRoom = onlyRoom },
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "Xem chi tiết cảm biến Tòa K",
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                DrawableIcon(
                                    resId = R.drawable.ic_chevron_right,
                                    contentDescription = null,
                                    tint = SeatSenseColors.BrandTeal,
                                    modifier = Modifier.size(width = 5.dp, height = 8.dp),
                                )
                            }
                        }
                    }
                }
            }

            item { Cs3FreeRulesCard() }
            item { LibraryServiceHoursCard() }
        }
    }

    inspectingRoom?.let { target ->
        val liveTarget = roomsForCampus.firstOrNull { it.id == target.id } ?: target
        RoomDetailPollingDialog(
            room = liveTarget,
            api = api,
            isStaff = isStaff,
            onSessionExpired = onSessionExpired,
            onDismiss = { inspectingRoom = null },
        )
    }

    if (onOpenMapDialog) {
        CampusMapDialog(
            rooms = rooms,
            statusById = statusById,
            onSelectCampus = onSelectCampus,
            onDismiss = onDismissMapDialog,
        )
    }
}

@Composable
private fun PortalBanner(
    isCs3: Boolean,
    onOpenPortal: () -> Unit,
) {
    if (!isCs3) {
        Surface(
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f)),
            shadowElevation = 1.dp,
            color = Color.Transparent,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        Brush.horizontalGradient(
                            colors = listOf(Color.White, SeatSenseColors.BgSoft),
                        ),
                    )
                    .padding(14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f),
                ) {
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(SeatSenseColors.BgMint)
                            .border(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.25f), RoundedCornerShape(8.dp)),
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_school,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandTeal,
                            modifier = Modifier.size(width = 21.dp, height = 17.dp),
                        )
                    }
                    Column {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "Cổng TT Sinh Viên",
                                color = SeatSenseColors.TextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Surface(
                                color = SeatSenseColors.BrandAquaGlow,
                                shape = RoundedCornerShape(999.dp),
                            ) {
                                Text(
                                    text = "UTH",
                                    color = Color(0xFF005045),
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.5.dp),
                                )
                            }
                        }
                        Text(
                            text = "portal.uth.edu.vn",
                            color = SeatSenseColors.TextMuted,
                            fontSize = 11.sp,
                        )
                    }
                }
                Surface(
                    color = SeatSenseColors.BrandTeal,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { onOpenPortal() },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Truy cập",
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        DrawableIcon(
                            resId = R.drawable.ic_open_in_new,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(10.5.dp),
                        )
                    }
                }
            }
        }
    } else {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(
                    Brush.horizontalGradient(
                        colors = listOf(SeatSenseColors.BrandTeal, SeatSenseColors.BrandSlateTeal),
                    ),
                )
                .padding(14.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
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
                            .size(36.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White.copy(alpha = 0.2f))
                            .border(1.dp, Color.White.copy(alpha = 0.3f), RoundedCornerShape(8.dp)),
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_school,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(width = 18.dp, height = 15.dp),
                        )
                    }
                    Column {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "Cổng TT Sinh viên",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(4.dp),
                            ) {
                                Text(
                                    text = "UTH",
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 9.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                                )
                            }
                        }
                        Text(
                            text = "portal.uth.edu.vn",
                            color = SeatSenseColors.BorderCard,
                            fontSize = 11.sp,
                        )
                    }
                }
                Surface(
                    color = SeatSenseColors.BgMint,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { onOpenPortal() },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Truy cập",
                            color = SeatSenseColors.BrandTeal,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        DrawableIcon(
                            resId = R.drawable.ic_open_in_new,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandTeal,
                            modifier = Modifier.size(11.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CampusSwitcher(
    selectedCampus: String,
    onSelectCampus: (String) -> Unit,
) {
    Surface(
        color = SeatSenseColors.BgTrack,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            CampusTabButton(
                label = "Cơ sở 1 (Võ Oanh)",
                iconRes = R.drawable.ic_campus_cs1,
                selected = selectedCampus == "CS1",
                onClick = { onSelectCampus("CS1") },
                modifier = Modifier.weight(1f),
            )
            CampusTabButton(
                label = "Cơ sở 3 (Tòa K)",
                iconRes = R.drawable.ic_campus_cs3,
                selected = selectedCampus == "CS3",
                onClick = { onSelectCampus("CS3") },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun CampusTabButton(
    label: String,
    iconRes: Int,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = if (selected) Color.White else Color.Transparent,
        shape = RoundedCornerShape(8.dp),
        shadowElevation = if (selected) 1.dp else 0.dp,
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .clickable { onClick() },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 9.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DrawableIcon(
                resId = iconRes,
                contentDescription = null,
                tint = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.TextMuted,
                modifier = Modifier.size(12.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = label,
                color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.TextMuted,
                fontSize = 12.sp,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun RealtimeSensorBar(
    dataStatus: String,
    updatedAt: String?,
    freshMonitoredAreas: Int = 0,
    totalMonitoredAreas: Int = 0,
    busy: Boolean,
    onRefresh: () -> Unit,
) {
    val dotColor = when (dataStatus) {
        "fresh" -> SeatSenseColors.BrandTeal
        "stale" -> SeatSenseColors.WarnAmber
        "disconnected", "offline" -> SeatSenseColors.ErrorRed
        else -> SeatSenseColors.TextMuted
    }
    val label = when (dataStatus) {
        "fresh" -> if (totalMonitoredAreas > 1 && freshMonitoredAreas in 1 until totalMonitoredAreas) {
            "AI YOLOV8 • $freshMonitoredAreas/$totalMonitoredAreas CAMERA"
        } else {
            "AI YOLOV8 REALTIME SENSOR"
        }
        "stale" -> "DỮ LIỆU CẢM BIẾN ĐÃ CŨ"
        "disconnected", "offline" -> "CAMERA MẤT KẾT NỐI"
        else -> "CHỜ TÍN HIỆU CẢM BIẾN"
    }
    val now by rememberLibraryTime()
    val timeText = SeatSenseFormatters.formatLocalTimeWithSeconds(now.toString(), libraryZoneId)
    val lastReading = SeatSenseFormatters.formatLocalTimeWithSeconds(updatedAt, libraryZoneId)

    Surface(
        color = SeatSenseColors.BgSoft,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.25f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f),
            ) {
                Box(contentAlignment = Alignment.Center, modifier = Modifier.size(12.dp)) {
                    Box(
                        modifier = Modifier
                            .size(12.dp)
                            .clip(CircleShape)
                            .background(dotColor.copy(alpha = 0.35f)),
                    )
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(dotColor),
                    )
                }
                Text(
                    text = label,
                    color = dotColor,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(horizontalAlignment = Alignment.End) {
                    Text("Giờ VN $timeText", color = SeatSenseColors.TextNavy, fontSize = 12.sp)
                    Text(
                        text = if (updatedAt == null) lastReading else "Dữ liệu $lastReading",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 10.sp,
                    )
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(22.dp)
                        .clip(CircleShape)
                        .clickable(enabled = !busy) { onRefresh() },
                ) {
                    if (busy) {
                        CircularProgressIndicator(
                            strokeWidth = 1.8.dp,
                            color = SeatSenseColors.BrandTeal,
                            modifier = Modifier.size(12.dp),
                        )
                    } else {
                        DrawableIcon(
                            resId = R.drawable.ic_refresh,
                            contentDescription = "Làm mới",
                            tint = SeatSenseColors.TextSecondary,
                            modifier = Modifier.size(12.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CampusOverviewBentoCard(
    selectedCampus: String,
    primaryCs3Room: HomeRoomUiItem?,
    totalCapacity: Int,
    totalPresent: Int?,
    totalAvailable: Int?,
    sensorStatus: String,
    overCapacity: Boolean = false,
    freshMonitoredAreas: Int = 0,
    totalMonitoredAreas: Int = 0,
    lastRecordedPresent: Int? = null,
) {
    val appearance = SeatSenseFormatters.densityAppearance(
        currentCount = totalPresent,
        capacity = totalCapacity,
        occupancyStatus = sensorStatus,
        overCapacity = overCapacity,
        serverAvailableSeats = totalAvailable,
    )
    val hasConfirmedCounts = sensorStatus !in setOf("stale", "offline", "disconnected") && appearance.percent != null
    val pillLabel = if (sensorStatus == "insufficient" && hasConfirmedCounts) {
        "Chờ camera • ${appearance.percent}%"
    } else {
        appearance.pillLabel
    }
    val pillBg = pillBackgroundColor(appearance.tone)
    val pillText = pillTextColor(appearance.tone)
    val progressColor = progressBarColor(appearance.tone)
    val fillFraction = ((appearance.percent ?: 0) / 100f).coerceIn(0f, 1f)

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.3f)),
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (selectedCampus == "CS3") {
                            primaryCs3Room?.name ?: "Khu tự học Cơ sở 3 (Tòa K)"
                        } else {
                            "Thống kê khu tự học CS1"
                        },
                        color = SeatSenseColors.TextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    if (selectedCampus == "CS3") {
                        Text(
                            text = primaryCs3Room?.location ?: "Không gian mở tự do • Tòa K",
                            color = SeatSenseColors.TextSecondary,
                            fontSize = 11.sp,
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Surface(
                    color = pillBg,
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(1.dp, pillText.copy(alpha = 0.2f)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(pillText),
                        )
                        Text(
                            text = pillLabel,
                            color = pillText,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = "Tỷ lệ lấp đầy tổng thể",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    val presentStr = if (hasConfirmedCounts) totalPresent?.toString() ?: "—" else "—"
                    val capStr = if (totalCapacity > 0) totalCapacity.toString() else "—"
                    Text(
                        text = "$presentStr / $capStr Chỗ",
                        color = if (overCapacity) SeatSenseColors.ErrorRed else SeatSenseColors.BrandTeal,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(10.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(SeatSenseColors.BgTrack)
                        .padding(2.dp),
                ) {
                    if (fillFraction > 0f) {
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(fillFraction)
                                .clip(RoundedCornerShape(999.dp))
                                .background(progressColor),
                        )
                    }
                }
                if (selectedCampus == "CS3") {
                    Text(
                        text = "Không chia phòng nhỏ • Tự do lựa chọn chỗ ngồi",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 10.sp,
                        modifier = Modifier.fillMaxWidth(),
                        textAlign = TextAlign.End,
                    )
                }
            }

            HorizontalDivider(color = SeatSenseColors.BgTrack)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                MetricTile(
                    label = "Tổng chỗ",
                    value = if (totalCapacity > 0) totalCapacity.toString() else "—",
                    subLabel = if (totalMonitoredAreas > 1 && freshMonitoredAreas in 1 until totalMonitoredAreas) {
                        "$freshMonitoredAreas/$totalMonitoredAreas camera"
                    } else {
                        "Thiết kế $selectedCampus"
                    },
                    valueColor = SeatSenseColors.TextPrimary,
                    highlighted = false,
                    modifier = Modifier.weight(1f),
                )
                MetricTile(
                    label = "Đang sử dụng",
                    value = if (hasConfirmedCounts) totalPresent?.toString() ?: "—" else "—",
                    subLabel = when {
                        sensorStatus == "fresh" && hasConfirmedCounts -> "${appearance.percent}% sinh viên"
                        hasConfirmedCounts -> "Mức nền chờ cam"
                        sensorStatus == "stale" -> lastRecordedPresent?.let { "Ghi nhận cuối: $it" } ?: "Số liệu đã cũ"
                        sensorStatus == "offline" || sensorStatus == "disconnected" ->
                            lastRecordedPresent?.let { "Ngắt • cuối: $it" } ?: "Mất kết nối"
                        else -> "Chờ dữ liệu"
                    },
                    valueColor = when {
                        overCapacity -> SeatSenseColors.ErrorRed
                        hasConfirmedCounts -> SeatSenseColors.BrandTeal
                        else -> SeatSenseColors.TextMuted
                    },
                    highlighted = false,
                    modifier = Modifier.weight(1f),
                )
                MetricTile(
                    label = "Chỗ trống",
                    value = appearance.availableSeats?.toString() ?: "—",
                    subLabel = when {
                        !hasConfirmedCounts -> if (sensorStatus == "stale") "Tạm ẩn số cũ" else "Chưa xác định"
                        overCapacity -> "Quá tải"
                        appearance.availableSeats == 0 -> "Tạm hết chỗ"
                        else -> "Khả dụng"
                    },
                    valueColor = when {
                        !hasConfirmedCounts -> SeatSenseColors.TextMuted
                        overCapacity || appearance.availableSeats == 0 -> SeatSenseColors.ErrorRed
                        else -> SeatSenseColors.BrandTeal
                    },
                    highlighted = hasConfirmedCounts,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun MetricTile(
    label: String,
    value: String,
    subLabel: String,
    valueColor: Color,
    highlighted: Boolean,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = SeatSenseColors.BgSoft.copy(alpha = 0.85f),
        shape = RoundedCornerShape(12.dp),
        border = if (highlighted) {
            BorderStroke(1.dp, SeatSenseColors.BrandAqua.copy(alpha = 0.55f))
        } else {
            null
        },
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = label,
                color = if (highlighted) SeatSenseColors.BrandTeal else SeatSenseColors.TextMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
            )
            Text(
                text = value,
                color = valueColor,
                fontSize = 17.sp,
                fontWeight = FontWeight.ExtraBold,
            )
            Text(
                text = subLabel,
                color = if (highlighted) SeatSenseColors.BrandTeal else SeatSenseColors.TextMuted,
                fontSize = 9.5.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun SectionRoomsHeader(
    campusLabel: String,
    count: Int,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 2.dp, vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DrawableIcon(
                resId = R.drawable.ic_meeting_room,
                contentDescription = null,
                tint = SeatSenseColors.BrandTeal,
                modifier = Modifier.size(14.dp),
            )
            Text(
                text = "Khu vực phòng ($campusLabel)",
                color = SeatSenseColors.TextPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Text(
            text = "$count Không gian",
            color = SeatSenseColors.TextMuted,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

@Composable
private fun RoomOccupancyCard(
    item: HomeRoomUiItem,
    onOpenDetail: () -> Unit,
    onBookNow: () -> Unit,
) {
    val isTopic = item.roomType == "topic_room"
    val isLiveOrConfirmed = item.capacityConfirmed &&
        item.occupancyStatus !in setOf("stale", "offline", "disconnected") &&
        item.currentCount != null
    val isOverCapacity = isLiveOrConfirmed && (
        item.overCapacity == true || (item.currentCount ?: 0) > item.capacity
        )
    val appearance = SeatSenseFormatters.densityAppearance(
        currentCount = item.currentCount,
        capacity = item.capacity,
        occupancyStatus = item.occupancyStatus,
        crowdLevel = item.crowdLevel,
        overCapacity = item.overCapacity,
        serverAvailableSeats = item.availableSeats,
        bookingStatus = item.bookingStatus,
        capacityConfirmed = item.capacityConfirmed,
    )
    val hasConfirmedCount = isLiveOrConfirmed && appearance.percent != null
    val pillBg = pillBackgroundColor(appearance.tone)
    val pillText = pillTextColor(appearance.tone)
    val barColor = progressBarColor(appearance.tone)
    val fraction = ((appearance.percent ?: 0) / 100f).coerceIn(0f, 1f)
    val borderStroke = if (isTopic && appearance.tone != DensityTone.Full) {
        BorderStroke(1.5.dp, SeatSenseColors.BrandAqua)
    } else {
        BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f))
    }

    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = borderStroke,
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onOpenDetail() },
    ) {
        Column(
            modifier = Modifier.padding(15.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = item.name,
                            color = SeatSenseColors.TextPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        Surface(
                            color = pillBg,
                            shape = RoundedCornerShape(999.dp),
                        ) {
                            Text(
                                text = appearance.pillLabel,
                                color = pillText,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                            )
                        }
                    }
                    val subtitle = buildString {
                        if (!item.location.isNullOrBlank()) {
                            append(item.location)
                        } else if (!item.building.isNullOrBlank()) {
                            append(item.building)
                        } else {
                            append(item.campusCode)
                        }
                        append(" • Sức chứa: ${item.capacity} người")
                    }
                    Text(
                        text = subtitle,
                        color = SeatSenseColors.TextMuted,
                        fontSize = 11.sp,
                    )
                }

                Spacer(Modifier.width(8.dp))

                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    val rightLabel = appearance.summaryLabel
                    val rightColor = when {
                        appearance.tone == DensityTone.Full || isOverCapacity -> SeatSenseColors.ErrorRed
                        item.occupancyStatus == "stale" -> SeatSenseColors.WarnAmber
                        appearance.tone == DensityTone.Unavailable -> SeatSenseColors.TextMuted
                        else -> SeatSenseColors.BrandTeal
                    }
                    Text(
                        text = rightLabel,
                        color = rightColor,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.End,
                    )
                    val officialCountText = if (hasConfirmedCount) {
                        "${item.currentCount} / ${item.capacity} chỗ"
                    } else {
                        "— / ${item.capacity} chỗ"
                    }
                    Text(
                        text = officialCountText,
                        color = if (isOverCapacity) SeatSenseColors.ErrorRed else SeatSenseColors.TextMuted,
                        fontSize = 10.sp,
                    )
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(SeatSenseColors.BgTrack),
            ) {
                if (fraction > 0f) {
                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .fillMaxWidth(fraction)
                            .clip(RoundedCornerShape(999.dp))
                            .background(barColor),
                    )
                }
            }

            val mockAmenities = remember(item.code, item.roomType) {
                MobileMockData.amenitiesForRoom(item.code, item.roomType)
            }
            val checkoutHint = remember(item.roomType, item.currentCount, item.capacity) {
                MobileMockData.expectedCheckoutMockHint(item.roomType, item.currentCount, item.capacity)
            }
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                items(mockAmenities) { amenity ->
                    val iconRes = when (amenity.icon) {
                        MobileMockData.AmenityIconType.WIFI -> R.drawable.ic_wifi
                        MobileMockData.AmenityIconType.POWER -> R.drawable.ic_power
                        MobileMockData.AmenityIconType.QUIET -> R.drawable.ic_volume_off
                        MobileMockData.AmenityIconType.AC -> R.drawable.ic_ac
                    }
                    Surface(
                        color = SeatSenseColors.BgSoft,
                        shape = RoundedCornerShape(6.dp),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = iconRes,
                                contentDescription = null,
                                tint = SeatSenseColors.BrandSlateTeal,
                                modifier = Modifier.size(10.dp),
                            )
                            Text(
                                text = amenity.label,
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
            }

            if (checkoutHint != null) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_alarm,
                        contentDescription = null,
                        tint = SeatSenseColors.WarnAmber,
                        modifier = Modifier.size(11.dp),
                    )
                    Text(
                        text = checkoutHint,
                        color = SeatSenseColors.WarnText,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            HorizontalDivider(color = SeatSenseColors.BgSoft)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (isTopic) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f),
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_event_available,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandTeal,
                            modifier = Modifier.size(12.dp),
                        )
                        val topicCaption = if (
                            (item.bookingStatus == "awaiting_checkin" || item.bookingStatus == "in_use") &&
                            !item.activeBookingEndsAt.isNullOrBlank()
                        ) {
                            val endHm = SeatSenseFormatters.formatLocalTimeHm(item.activeBookingEndsAt)
                            if (item.bookingStatus == "in_use") "Đang dùng đến $endHm" else "Đã giữ đến $endHm"
                        } else {
                            "Đặt dùng 30 – 120 phút"
                        }
                        Text(
                            text = topicCaption,
                            color = if (item.bookingStatus == "in_use") SeatSenseColors.ErrorText else SeatSenseColors.BrandTeal,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    Surface(
                        color = SeatSenseColors.BrandTeal,
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onBookNow() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "Đặt phòng ngay",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            DrawableIcon(
                                resId = R.drawable.ic_arrow,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(9.dp),
                            )
                        }
                    }
                } else {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = item.code,
                            color = SeatSenseColors.TextSecondary,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                        )
                        val displayTime = item.recordedAt ?: item.updatedAt
                        when (item.occupancyStatus) {
                            "offline", "disconnected" -> {
                                val lastHint = item.currentCount?.let { " • cuối: $it người" }.orEmpty()
                                Text(
                                    text = "Camera mất kết nối$lastHint",
                                    color = SeatSenseColors.ErrorRed,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            "stale" -> {
                                val lastHint = item.currentCount?.let { " • $it người" }.orEmpty()
                                val staleTime = displayTime?.let {
                                    " • ${SeatSenseFormatters.formatLocalTimeHm(it)}"
                                }.orEmpty()
                                Text(
                                    text = "Dữ liệu cũ$lastHint$staleTime",
                                    color = SeatSenseColors.WarnAmber,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            "insufficient" -> {
                                Text(
                                    text = if (hasConfirmedCount) "Mức nền • Chờ camera" else "Chưa có dữ liệu",
                                    color = SeatSenseColors.TextMuted,
                                    fontSize = 11.sp,
                                )
                            }
                            else -> if (displayTime != null) {
                                Text(
                                    text = "Cập nhật ${SeatSenseFormatters.formatLocalTimeHm(displayTime)}",
                                    color = SeatSenseColors.TextMuted,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                    }
                    Surface(
                        color = SeatSenseColors.BgSoft,
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onOpenDetail() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "Xem chi tiết",
                                color = SeatSenseColors.BrandTeal,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            DrawableIcon(
                                resId = R.drawable.ic_chevron_right,
                                contentDescription = null,
                                tint = SeatSenseColors.BrandTeal,
                                modifier = Modifier.size(width = 5.dp, height = 8.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyRoomsCard() {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderSubtle.copy(alpha = 0.35f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(
            text = "Hiện chưa có không gian tự học nào đang hoạt động tại cơ sở này.",
            color = SeatSenseColors.TextMuted,
            fontSize = 12.5.sp,
            modifier = Modifier.padding(16.dp),
        )
    }
}

@Composable
private fun Cs3FreeRulesCard() {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(15.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_rules,
                    contentDescription = null,
                    tint = SeatSenseColors.WarnAmber,
                    modifier = Modifier.size(width = 15.dp, height = 12.dp),
                )
                Text(
                    text = "Quy chế tự do tại CS3",
                    color = SeatSenseColors.TextPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Top,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_check_circle,
                    contentDescription = null,
                    tint = SeatSenseColors.BrandTeal,
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(13.dp),
                )
                Text(
                    text = buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Tự do vào chỗ: ") }
                        append("Không cần đặt trước trên app, đến sớm chọn chỗ tùy ý tại khu tự học mở.")
                    },
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 11.5.sp,
                )
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Top,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_timer_off,
                    contentDescription = null,
                    tint = SeatSenseColors.ErrorRed,
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(13.dp),
                )
                Text(
                    text = buildAnnotatedString {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Quy định 30 phút: ") }
                        append("Không giữ chỗ hộ quá thời gian quy định để đảm bảo công bằng.")
                    },
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 11.5.sp,
                )
            }
        }
    }
}

@Composable
private fun LibraryServiceHoursCard() {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
        shadowElevation = 1.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(15.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_clock,
                    contentDescription = null,
                    tint = SeatSenseColors.BrandTeal,
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    text = "Khung giờ phục vụ thư viện",
                    color = SeatSenseColors.TextPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            Text(
                text = "• Thứ Hai – Thứ Bảy: 07:30 – 19:30 (6 ca cố định 2 giờ/ca)\n• Phòng chuyên đề CS1 đặt tối thiểu 6 sinh viên qua tab Đặt phòng hoặc nhờ Cú thủ thư.\n• Ca đặt trước: check-in từ 15 phút trước đến đúng giờ ca; ca nhận thêm: 15 phút từ lúc đặt.",
                color = SeatSenseColors.TextSecondary,
                fontSize = 11.5.sp,
                lineHeight = 17.sp,
            )
        }
    }
}

@Composable
private fun RoomDetailPollingDialog(
    room: HomeRoomUiItem,
    api: ApiClient,
    isStaff: Boolean = false,
    onSessionExpired: (String?) -> Unit = {},
    onDismiss: () -> Unit,
) {
    var detail by remember(room.id) { mutableStateOf<RoomOccupancy?>(null) }
    var history by remember(room.id) { mutableStateOf<RoomOccupancyHistory?>(null) }
    val isBookingTrackedTopic = room.roomType == "topic_room" && room.countSource == "booking"
    var loading by remember(room.id) { mutableStateOf(!isBookingTrackedTopic) }
    var pollError by remember(room.id) { mutableStateOf<String?>(null) }

    LaunchedEffect(room.id, isBookingTrackedTopic) {
        if (isBookingTrackedTopic) {
            loading = false
            return@LaunchedEffect
        }
        while (true) {
            try {
                detail = api.occupancy(room.id)
                pollError = null
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                if (failure.requiresRelogin) {
                    onSessionExpired(failure.message)
                    onDismiss()
                    return@LaunchedEffect
                }
                if (failure.code == "occupancy_not_found" || failure.code == "occupancy_unavailable") {
                    detail = RoomOccupancy(
                        estimatedOccupancy = null,
                        isStale = false,
                        occupancyStatus = "insufficient",
                        dataStatus = "insufficient",
                    )
                    pollError = null
                } else {
                    pollError = failure.message
                }
            } catch (_: IOException) {
                pollError = "Không kết nối được máy chủ."
            } finally {
                loading = false
            }
            delay(3_000)
        }
    }

    LaunchedEffect(room.id, isStaff, isBookingTrackedTopic) {
        if (!isStaff || isBookingTrackedTopic) return@LaunchedEffect
        try {
            val end = Instant.now()
            val start = end.minus(24, ChronoUnit.HOURS)
            history = api.roomOccupancyHistory(
                roomId = room.id,
                startTime = start.toString(),
                endTime = end.toString(),
            )
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: Exception) {
            // Keep dialog working cleanly even when history has no records or cannot load.
        }
    }

    val status = detail?.dataStatus ?: detail?.occupancyStatus ?: room.occupancyStatus
    val count = detail?.currentCount ?: detail?.estimatedOccupancy ?: room.currentCount
    val crowd = detail?.crowdLevel ?: room.crowdLevel
    val overCap = detail?.overCapacity ?: room.overCapacity
    val avail = detail?.availableSeats ?: room.availableSeats
    val hasConfirmedCount = room.capacityConfirmed &&
        status !in setOf("stale", "offline", "disconnected") &&
        count != null
    val isOverCapacity = hasConfirmedCount && (overCap == true || count!! > room.capacity)
    val appearance = SeatSenseFormatters.densityAppearance(
        currentCount = count,
        capacity = room.capacity,
        occupancyStatus = status,
        crowdLevel = crowd,
        overCapacity = overCap,
        serverAvailableSeats = avail,
        bookingStatus = room.bookingStatus,
        capacityConfirmed = room.capacityConfirmed,
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text(room.name, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text(
                    text = "${room.code} · ${room.campusCode}",
                    color = SeatSenseColors.TextMuted,
                    fontSize = 12.sp,
                )
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = when {
                        loading -> "Đang tải số liệu cảm biến..."
                        isBookingTrackedTopic -> "Trạng thái cập nhật theo lịch đặt phòng mỗi 3 giây"
                        else -> "Tự động cập nhật mỗi 3 giây"
                    },
                    color = SeatSenseColors.BrandTeal,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                )
                if (pollError != null) {
                    Text(pollError.orEmpty(), color = SeatSenseColors.ErrorRed, fontSize = 12.sp)
                }
                if (!room.capacityConfirmed) {
                    Surface(color = SeatSenseColors.WarnBg, shape = RoundedCornerShape(8.dp)) {
                        Text(
                            text = "Sức chứa phòng này chưa được xác nhận chính thức.",
                            color = SeatSenseColors.WarnText,
                            fontSize = 11.5.sp,
                            modifier = Modifier.padding(10.dp),
                        )
                    }
                } else when {
                    isBookingTrackedTopic && !room.bookingStatus.isNullOrBlank() -> {
                        val endHint = room.activeBookingEndsAt?.let {
                            " · Đến ${SeatSenseFormatters.formatLocalTimeHm(it)}"
                        }.orEmpty()
                        val bookingNote = when (room.bookingStatus) {
                            "in_use" -> "Phòng đang có nhóm check-in sử dụng$endHint."
                            "awaiting_checkin" -> "Phòng đã được đặt trước và đang chờ check-in$endHint."
                            else -> "Phòng hiện trống, có thể đặt theo ca cố định 2 giờ."
                        }
                        Surface(color = SeatSenseColors.BgSoft, shape = RoundedCornerShape(8.dp)) {
                            Text(
                                text = bookingNote,
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(10.dp),
                            )
                        }
                    }
                    status == "offline" || status == "disconnected" -> {
                        Surface(color = SeatSenseColors.ErrorBg, shape = RoundedCornerShape(8.dp)) {
                            val refNote = count?.let { " Ghi nhận cuối: $it người." }.orEmpty()
                            Text(
                                text = "Camera đếm người hiện đang mất kết nối. Số liệu trực tiếp tạm ngưng.$refNote",
                                color = SeatSenseColors.ErrorText,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(10.dp),
                            )
                        }
                    }
                    status == "stale" -> {
                        Surface(color = SeatSenseColors.WarnBg, shape = RoundedCornerShape(8.dp)) {
                            val refNote = count?.let { " (Ghi nhận tham khảo cuối: $it người)" }.orEmpty()
                            Text(
                                text = "Cảnh báo: Dữ liệu mật độ đã cũ hơn ngưỡng làm mới, không tính là số liệu trực tiếp.$refNote",
                                color = SeatSenseColors.WarnText,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(10.dp),
                            )
                        }
                    }
                    status == "insufficient" -> {
                        Surface(color = SeatSenseColors.BgSoft, shape = RoundedCornerShape(8.dp)) {
                            Text(
                                text = if (hasConfirmedCount) {
                                    "Chưa có phiên camera mới; đang hiển thị mức nền đã xác nhận."
                                } else {
                                    "Chưa có đủ dữ liệu cảm biến cho khu vực này."
                                },
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(10.dp),
                            )
                        }
                    }
                }

                if (detail?.cameraId != null || detail?.peopleCount != null || detail?.trackedCount != null) {
                    Surface(
                        color = SeatSenseColors.BgSoft,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            detail?.cameraId?.let { cam ->
                                val sourceSuffix = detail?.sourceType?.let { " ($it)" }.orEmpty()
                                Text(
                                    text = "Nguồn camera: $cam$sourceSuffix",
                                    color = SeatSenseColors.TextPrimary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                            if (detail?.peopleCount != null || detail?.trackedCount != null) {
                                val visibleText = detail?.peopleCount?.let { "Đang thấy trong khung hình: $it người" }
                                val trackedText = detail?.trackedCount?.let { "Tracked: $it" }
                                Text(
                                    text = listOfNotNull(visibleText, trackedText).joinToString(" • "),
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            if (detail?.occupancyUnderflow == true) {
                                Text(
                                    text = "Lưu ý: Số lượt ra đang vượt mốc đếm ban đầu (underflow).",
                                    color = SeatSenseColors.WarnText,
                                    fontSize = 10.5.sp,
                                )
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    MetricTile(
                        label = "Đang có",
                        value = if (hasConfirmedCount) count?.toString() ?: "—" else "—",
                        subLabel = if (hasConfirmedCount) "Người" else appearance.pillLabel,
                        valueColor = if (isOverCapacity) SeatSenseColors.ErrorRed else SeatSenseColors.TextPrimary,
                        highlighted = false,
                        modifier = Modifier.weight(1f),
                    )
                    MetricTile(
                        label = "Sức chứa",
                        value = room.capacity.toString(),
                        subLabel = if (room.capacityConfirmed) "Chỗ" else "Chưa xác nhận",
                        valueColor = SeatSenseColors.BrandSlateTeal,
                        highlighted = false,
                        modifier = Modifier.weight(1f),
                    )
                    MetricTile(
                        label = "Còn trống",
                        value = appearance.availableSeats?.toString() ?: "—",
                        subLabel = if (isOverCapacity) "Quá tải" else appearance.pillLabel,
                        valueColor = when {
                            !hasConfirmedCount -> SeatSenseColors.TextMuted
                            isOverCapacity || appearance.availableSeats == 0 -> SeatSenseColors.ErrorRed
                            else -> SeatSenseColors.BrandTeal
                        },
                        highlighted = hasConfirmedCount,
                        modifier = Modifier.weight(1f),
                    )
                }

                val avgCount = history?.averageCount
                val avgRatio = history?.averageDensityRatio
                if (avgCount != null) {
                    val ratioNote = avgRatio?.let { " (~${Math.round(it * 100)}% sức chứa)" }.orEmpty()
                    Text(
                        text = "Trung bình 24 giờ gần đây: ${"%.1f".format(avgCount)} người$ratioNote",
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }

                if (isOverCapacity) {
                    Text(
                        text = "Cảnh báo quá tải: Đang có $count / ${room.capacity} người. Chỗ trống hiển thị là 0.",
                        color = SeatSenseColors.ErrorRed,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                val timestamp = detail?.recordedAt ?: detail?.receivedAt ?: room.recordedAt ?: room.updatedAt
                Text(
                    text = "Cập nhật gần nhất: ${SeatSenseFormatters.formatLocalDateTime(timestamp)}",
                    color = SeatSenseColors.TextMuted,
                    fontSize = 11.sp,
                )
            }
        },
        confirmButton = {
            Button(
                onClick = onDismiss,
                colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
            ) {
                Text("Đóng")
            }
        },
    )
}

@Composable
private fun CampusMapDialog(
    rooms: List<Room>,
    statusById: Map<Int, RoomOccupancyStatusItem>,
    onSelectCampus: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val grouped = remember(rooms) {
        rooms.groupBy { it.campusCode ?: "Khác" }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Sơ đồ khu vực thư viện", fontWeight = FontWeight.Bold, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (grouped.isEmpty()) {
                    Text("Chưa có dữ liệu phòng từ máy chủ.", fontSize = 12.sp)
                } else {
                    grouped.forEach { (campus, campusRooms) ->
                        Surface(
                            color = SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable {
                                    if (campus == "CS1" || campus == "CS3") {
                                        onSelectCampus(campus)
                                        onDismiss()
                                    }
                                },
                        ) {
                            Column(
                                modifier = Modifier.padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(
                                    text = if (campus == "CS1") "Cơ sở 1 (Võ Oanh)" else "Cơ sở 3 (Tòa K)",
                                    color = SeatSenseColors.BrandTeal,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                campusRooms.forEach { r ->
                                    val st = statusById[r.id]
                                    val stStatus = st?.dataStatus ?: st?.occupancyStatus
                                    val stConfirmed = st?.capacityConfirmed ?: r.capacityConfirmed
                                    val liveCount = st?.currentCount
                                    val bookingLabel = when (st?.bookingStatus) {
                                        "in_use" -> " • Đang sử dụng"
                                        "awaiting_checkin" -> " • Chờ check-in"
                                        "available" -> " • Phòng trống"
                                        else -> ""
                                    }
                                    val statusText = when {
                                        !stConfirmed -> "Chưa xác nhận"
                                        stStatus == "stale" -> "Dữ liệu cũ"
                                        stStatus == "offline" || stStatus == "disconnected" -> "Mất kết nối"
                                        liveCount != null -> "$liveCount/${r.capacity} chỗ$bookingLabel"
                                        else -> "—/${r.capacity} chỗ"
                                    }
                                    Text(
                                        text = "• ${r.name} (${r.location ?: r.code}): $statusText",
                                        color = SeatSenseColors.TextSecondary,
                                        fontSize = 11.5.sp,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onDismiss,
                colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
            ) {
                Text("Đóng")
            }
        },
    )
}

@Composable
internal fun LibraryNoticesDialog(
    bookings: List<Booking>,
    notifications: List<LibraryNotification> = emptyList(),
    dashboardNotices: List<BookingNotice> = emptyList(),
    onMarkNotificationRead: (Int) -> Unit = {},
    onDismiss: () -> Unit,
) {
    val activeBooked = remember(bookings) { bookings.filter { it.status == "booked" } }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Thông báo thư viện", fontWeight = FontWeight.Bold, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (notifications.isNotEmpty()) {
                    notifications.take(5).forEach { item ->
                        val unread = item.readAt == null
                        Surface(
                            color = if (unread) SeatSenseColors.BrandMint.copy(alpha = 0.35f) else SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(10.dp),
                            border = if (unread) BorderStroke(1.dp, SeatSenseColors.BrandTeal.copy(alpha = 0.3f)) else null,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable(enabled = unread) { onMarkNotificationRead(item.id) },
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = item.title,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp,
                                        color = if (unread) SeatSenseColors.BrandTeal else SeatSenseColors.TextPrimary,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (unread) {
                                        Text(
                                            text = "Mới",
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = SeatSenseColors.BrandTeal,
                                        )
                                    }
                                }
                                Text(item.message, fontSize = 11.5.sp, color = SeatSenseColors.TextSecondary)
                            }
                        }
                    }
                } else {
                    dashboardNotices.forEach { noticeItem ->
                        NoticeItem(noticeItem.title, noticeItem.message)
                    }
                }
                if (activeBooked.isNotEmpty()) {
                    Surface(
                        color = SeatSenseColors.BrandMint.copy(alpha = 0.45f),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = "Bạn có ${activeBooked.size} lượt đặt chờ check-in",
                                color = SeatSenseColors.BrandTeal,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            activeBooked.take(2).forEach { b ->
                                Text(
                                    text = "• ${b.roomName}: ${SeatSenseFormatters.formatTimeRange(b.startsAt, b.endsAt)} (${SeatSenseFormatters.formatLocalShortDate(b.startsAt)})",
                                    color = SeatSenseColors.TextPrimary,
                                    fontSize = 11.5.sp,
                                )
                            }
                        }
                    }
                }
                NoticeItem("Khung giờ đặt phòng", "6 ca cố định 2 giờ (07:30 – 19:30), tối thiểu 6 sinh viên/nhóm.")
                NoticeItem("Quy định check-in QR", "Ca đặt trước: mở từ 15 phút trước đến đúng giờ ca; ca nhận thêm: 15 phút từ lúc đặt.")
                NoticeItem("Giữ gìn không gian chung", "Giữ yên tĩnh tại khu tự học và tắt thiết bị điện sau khi trả phòng.")
            }
        },
        confirmButton = {
            OutlinedButton(onClick = onDismiss) {
                Text("Đã hiểu")
            }
        },
    )
}

@Composable
private fun NoticeItem(title: String, body: String) {
    Surface(
        color = SeatSenseColors.BgSoft,
        shape = RoundedCornerShape(10.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(title, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = SeatSenseColors.TextPrimary)
            Text(body, fontSize = 11.5.sp, color = SeatSenseColors.TextSecondary)
        }
    }
}

private fun pillBackgroundColor(tone: DensityTone): Color = when (tone) {
    DensityTone.Low, DensityTone.Medium -> SeatSenseColors.BrandMint
    DensityTone.High -> SeatSenseColors.WarnBg
    DensityTone.Full -> SeatSenseColors.ErrorBg
    DensityTone.Unavailable -> SeatSenseColors.BgTrack
}

private fun pillTextColor(tone: DensityTone): Color = when (tone) {
    DensityTone.Low, DensityTone.Medium -> SeatSenseColors.BrandMintText
    DensityTone.High -> SeatSenseColors.WarnText
    DensityTone.Full -> SeatSenseColors.ErrorText
    DensityTone.Unavailable -> SeatSenseColors.TextMuted
}

private fun progressBarColor(tone: DensityTone): Color = when (tone) {
    DensityTone.Low -> SeatSenseColors.BrandTeal
    DensityTone.Medium -> SeatSenseColors.BrandSlateTeal
    DensityTone.High -> SeatSenseColors.WarnAmber
    DensityTone.Full -> SeatSenseColors.ErrorRed
    DensityTone.Unavailable -> SeatSenseColors.BorderSubtle
}
