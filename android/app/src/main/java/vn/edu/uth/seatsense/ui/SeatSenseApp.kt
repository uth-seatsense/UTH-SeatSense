package vn.edu.uth.seatsense.ui

import android.app.Activity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONException
import org.json.JSONObject
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.ApiClient
import vn.edu.uth.seatsense.data.ApiFailure
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.CampusOccupancySummary
import vn.edu.uth.seatsense.data.ChatHistoryItem
import vn.edu.uth.seatsense.data.ChatRoomLink
import vn.edu.uth.seatsense.data.ChatSuggestedAction
import vn.edu.uth.seatsense.data.CheckInToken
import vn.edu.uth.seatsense.data.PersonalDashboard
import vn.edu.uth.seatsense.data.Room
import vn.edu.uth.seatsense.data.RoomOccupancyStatusOverview
import vn.edu.uth.seatsense.data.SessionTokenStore
import vn.edu.uth.seatsense.data.UserProfile
import java.io.IOException
import java.security.GeneralSecurityException
import java.time.DateTimeException
import kotlin.math.hypot
import kotlin.math.roundToInt

private const val PREF_REMINDER_15M = "pref_reminder_15m"
private const val PREF_LATE_WARNING = "pref_late_warning"
private const val CHAT_MAX_MESSAGE_LENGTH = 500

internal data class ChatUiMessage(
    val role: String,
    val content: String,
    val actions: List<ChatSuggestedAction> = emptyList(),
    val roomLinks: List<ChatRoomLink> = emptyList(),
    val warnings: List<String> = emptyList(),
)

internal object ChatSheetHelper {
    fun quickPromptsForRole(role: String): List<String> =
        if (role.equals("librarian", ignoreCase = true) || role.equals("admin", ignoreCase = true)) {
            listOf(
                "Phòng nào đang mất tín hiệu?",
                "Xem mật độ phòng CS1",
                "Ngày mai PCD1 trống giờ nào?",
                "Quy định check-in QR",
            )
        } else {
            listOf(
                "Xem mật độ phòng CS1",
                "Ngày mai PCD1 trống giờ nào?",
                "Quy định check-in QR",
                "Đặt phòng",
                "Lịch đặt của tôi",
            )
        }

    fun toHistoryItems(messages: List<ChatUiMessage>): List<ChatHistoryItem> =
        messages.mapNotNull { item ->
            val role = item.role.trim().lowercase()
            val content = item.content.trim()
            if ((role == "user" || role == "assistant") && content.isNotEmpty()) {
                ChatHistoryItem(role = role, content = content)
            } else {
                null
            }
        }

    fun resolveCooldownSeconds(failure: ApiFailure): Int =
        if (failure.statusCode == 429) (failure.retryAfterSeconds ?: 60).coerceAtLeast(1) else 0

    /**
     * Clamps drag delta `(deltaX, deltaY)` relative to a bottom-right resting anchor so the
     * floating assistant pill always stays within `marginPx` of the active viewport edges.
     */
    fun clampFloatingDelta(
        deltaX: Float,
        deltaY: Float,
        containerWidth: Int,
        containerHeight: Int,
        buttonWidth: Int,
        buttonHeight: Int,
        marginPx: Float,
    ): Pair<Float, Float> {
        if (containerWidth <= 0 || containerHeight <= 0 || buttonWidth <= 0 || buttonHeight <= 0) {
            return deltaX to deltaY
        }
        val minDeltaX = -((containerWidth - buttonWidth - (marginPx * 2f)).coerceAtLeast(0f))
        val minDeltaY = -((containerHeight - buttonHeight - (marginPx * 2f)).coerceAtLeast(0f))
        return deltaX.coerceIn(minDeltaX, 0f) to deltaY.coerceIn(minDeltaY, 0f)
    }
}

@Composable
fun SeatSenseApp(
    api: ApiClient,
    tokenStore: SessionTokenStore,
    onSaveApiBaseUrl: (String) -> Unit = {},
    onScanQr: ((String) -> Unit) -> Unit,
) {
    MaterialTheme(colorScheme = UthColorScheme) {
        SeatSenseContent(
            api = api,
            tokenStore = tokenStore,
            onSaveApiBaseUrl = onSaveApiBaseUrl,
            onScanQr = onScanQr,
        )
    }
}

@Composable
private fun SeatSenseContent(
    api: ApiClient,
    tokenStore: SessionTokenStore,
    onSaveApiBaseUrl: (String) -> Unit,
    onScanQr: ((String) -> Unit) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var user by remember { mutableStateOf<UserProfile?>(null) }
    val view = LocalView.current
    if (!view.isInEditMode) {
        val useLightStatusBars = user != null
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = useLightStatusBars
                isAppearanceLightNavigationBars = true
            }
        }
    }
    var email by remember { mutableStateOf("") }
    var otp by remember { mutableStateOf("") }
    var otpRequested by remember { mutableStateOf(false) }
    var resendNonce by remember { mutableIntStateOf(0) }
    var rememberDevice by remember { mutableStateOf(true) }
    var apiBaseUrl by remember { mutableStateOf(api.currentBaseUrl()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    var selectedTab by remember { mutableStateOf(HomeTab.Home) }
    var selectedCampus by remember { mutableStateOf("CS1") }
    var preselectedBookingRoomId by remember { mutableStateOf<Int?>(null) }
    var preselectedBookingDate by remember { mutableStateOf<String?>(null) }

    var rooms by remember { mutableStateOf<List<Room>>(emptyList()) }
    var bookings by remember { mutableStateOf<List<Booking>>(emptyList()) }
    var personalDashboard by remember { mutableStateOf<PersonalDashboard?>(null) }
    val campusSummaries = remember { mutableStateMapOf<String, CampusOccupancySummary>() }
    val campusStatuses = remember { mutableStateMapOf<String, RoomOccupancyStatusOverview>() }
    val checkInTokens = remember { mutableStateMapOf<Int, CheckInToken>() }

    var showMapDialog by remember { mutableStateOf(false) }
    var showNoticesDialog by remember { mutableStateOf(false) }
    var showBookingHelpDialog by remember { mutableStateOf(false) }

    var showChatSheet by remember { mutableStateOf(false) }
    var chatDraft by remember { mutableStateOf("") }
    var chatMessages by remember { mutableStateOf<List<ChatUiMessage>>(emptyList()) }
    var chatBusy by remember { mutableStateOf(false) }
    var chatError by remember { mutableStateOf<String?>(null) }
    var chatCooldownSeconds by remember { mutableIntStateOf(0) }
    var aiContainerSize by remember { mutableStateOf(IntSize.Zero) }
    var aiButtonSize by remember { mutableStateOf(IntSize.Zero) }
    var aiDragDelta by remember { mutableStateOf(Offset.Zero) }

    var reminder15m by remember { mutableStateOf(tokenStore.readBooleanPref(PREF_REMINDER_15M, true)) }
    var lateWarning by remember { mutableStateOf(tokenStore.readBooleanPref(PREF_LATE_WARNING, true)) }

    suspend fun refreshCampus(campus: String) = coroutineScope {
        val summaryDeferred = async { api.currentOccupancy(campus) }
        val statusDeferred = async { api.roomOccupancyStatuses(campus) }
        campusSummaries[campus] = summaryDeferred.await()
        campusStatuses[campus] = statusDeferred.await()
    }

    suspend fun refreshPersonalExtras() = coroutineScope {
        val dashboardDeferred = async {
            try {
                api.personalDashboard()
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                if (failure.statusCode == 401) throw failure
                null
            } catch (_: Exception) {
                null
            }
        }
        val prefsDeferred = async {
            try {
                api.preferences()
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                if (failure.statusCode == 401) throw failure
                null
            } catch (_: Exception) {
                null
            }
        }
        dashboardDeferred.await()?.let { personalDashboard = it }
        prefsDeferred.await()?.let { prefs ->
            reminder15m = prefs.reminder
            lateWarning = prefs.release
            tokenStore.writeBooleanPref(PREF_REMINDER_15M, prefs.reminder)
            tokenStore.writeBooleanPref(PREF_LATE_WARNING, prefs.release)
        }
    }

    suspend fun refreshAll(campus: String = selectedCampus) = coroutineScope {
        val roomsDeferred = async { api.rooms() }
        val bookingsDeferred = async { api.bookings() }
        val summaryDeferred = async { api.currentOccupancy(campus) }
        val statusDeferred = async { api.roomOccupancyStatuses(campus) }
        val extrasDeferred = async { refreshPersonalExtras() }
        rooms = roomsDeferred.await()
        bookings = bookingsDeferred.await()
        campusSummaries[campus] = summaryDeferred.await()
        campusStatuses[campus] = statusDeferred.await()
        extrasDeferred.await()
    }

    fun handleSessionExpired(message: String? = null) {
        tokenStore.clear()
        user = null
        notice = null
        showChatSheet = false
        chatBusy = false
        chatError = null
        chatDraft = ""
        chatCooldownSeconds = 0
        chatMessages = emptyList()
        preselectedBookingDate = null
        error = message ?: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
    }

    LaunchedEffect(chatCooldownSeconds) {
        if (chatCooldownSeconds > 0) {
            delay(1_000)
            chatCooldownSeconds -= 1
        }
    }

    fun sendChatMessage(rawMessage: String) {
        val question = rawMessage.trim().take(CHAT_MAX_MESSAGE_LENGTH)
        if (question.isEmpty() || chatBusy || chatCooldownSeconds > 0) return
        val previousMessages = chatMessages
        chatBusy = true
        chatError = null
        chatDraft = ""
        chatMessages = previousMessages + ChatUiMessage(role = "user", content = question)
        scope.launch {
            try {
                val reply = api.sendChat(
                    message = question,
                    history = ChatSheetHelper.toHistoryItems(previousMessages),
                )
                chatMessages = previousMessages + listOf(
                    ChatUiMessage(role = "user", content = question),
                    ChatUiMessage(
                        role = "assistant",
                        content = reply.answer,
                        actions = reply.suggestedActions,
                        roomLinks = reply.roomLinks,
                        warnings = reply.warnings,
                    ),
                )
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                if (failure.requiresRelogin) {
                    chatBusy = false
                    handleSessionExpired(failure.message)
                    return@launch
                }
                chatMessages = previousMessages
                chatDraft = question
                chatError = failure.message
                val cooldown = ChatSheetHelper.resolveCooldownSeconds(failure)
                if (cooldown > 0) {
                    chatCooldownSeconds = cooldown
                }
            } catch (_: IOException) {
                chatMessages = previousMessages
                chatDraft = question
                chatError = "Không kết nối được trợ lý AI (${api.currentBaseUrl()}). Hãy kiểm tra mạng và thử lại."
            } catch (_: JSONException) {
                chatMessages = previousMessages
                chatDraft = question
                chatError = "Máy chủ trả về dữ liệu trò chuyện không hợp lệ."
            } finally {
                chatBusy = false
            }
        }
    }

    fun execute(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        notice = null
        scope.launch {
            try {
                action()
            } catch (failure: ApiFailure) {
                if (failure.requiresRelogin && user != null) {
                    handleSessionExpired(failure.message)
                } else {
                    error = failure.message
                }
            } catch (_: IOException) {
                error = "Không kết nối được máy chủ (${api.currentBaseUrl()}). Hãy kiểm tra địa chỉ API và mạng."
            } catch (_: GeneralSecurityException) {
                error = "Không thể đọc hoặc lưu phiên đăng nhập an toàn trên thiết bị."
            } catch (_: JSONException) {
                error = "Dữ liệu QR hoặc phản hồi API không hợp lệ."
            } catch (_: DateTimeException) {
                error = "Ngày giờ không hợp lệ."
            } finally {
                busy = false
            }
        }
    }

    // Restore saved session on launch
    LaunchedEffect(Unit) {
        try {
            if (tokenStore.read() != null) {
                user = api.me()
                refreshAll(selectedCampus)
            }
        } catch (failure: ApiFailure) {
            if (failure.requiresRelogin) {
                tokenStore.clear()
            }
            error = failure.message
        } catch (_: IOException) {
            error = "Không kết nối được máy chủ (${api.currentBaseUrl()}). Hãy kiểm tra địa chỉ API và mạng."
        } catch (_: GeneralSecurityException) {
            error = "Không thể đọc phiên đăng nhập an toàn trên thiết bị."
        } catch (_: JSONException) {
            error = "Máy chủ trả về dữ liệu không hợp lệ."
        }
    }

    // Auto-refresh occupancy every 3s while on Home tab; sync latest rooms/bookings when switching tabs
    LaunchedEffect(user?.id, selectedTab, selectedCampus) {
        if (user == null) return@LaunchedEffect
        when (selectedTab) {
            HomeTab.Home -> {
                while (true) {
                    delay(3_000)
                    try {
                        refreshCampus(selectedCampus)
                    } catch (cancel: CancellationException) {
                        throw cancel
                    } catch (failure: ApiFailure) {
                        if (failure.requiresRelogin) {
                            handleSessionExpired(failure.message)
                            break
                        }
                    } catch (_: Exception) {
                        // Keep showing latest snapshot cleanly during background polling.
                    }
                }
            }
            HomeTab.Booking -> {
                try {
                    coroutineScope {
                        val roomsDeferred = async { api.rooms() }
                        val bookingsDeferred = async { api.bookings() }
                        rooms = roomsDeferred.await()
                        bookings = bookingsDeferred.await()
                    }
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (failure: ApiFailure) {
                    if (failure.requiresRelogin) {
                        handleSessionExpired(failure.message)
                    }
                } catch (_: Exception) {
                    // Keep currently cached rooms/bookings if offline.
                }
            }
            HomeTab.MyBookings, HomeTab.Profile -> {
                try {
                    coroutineScope {
                        val bookingsDeferred = async { api.bookings() }
                        val extrasDeferred = async {
                            if (selectedTab == HomeTab.Profile) {
                                refreshPersonalExtras()
                            }
                        }
                        bookings = bookingsDeferred.await()
                        extrasDeferred.await()
                    }
                } catch (cancel: CancellationException) {
                    throw cancel
                } catch (failure: ApiFailure) {
                    if (failure.requiresRelogin) {
                        handleSessionExpired(failure.message)
                    }
                } catch (_: Exception) {
                    // Keep cached bookings if offline.
                }
            }
        }
    }

    if (user == null) {
        LoginScreen(
            email = email,
            otp = otp,
            otpRequested = otpRequested,
            resendNonce = resendNonce,
            rememberDevice = rememberDevice,
            busy = busy,
            error = error,
            notice = notice,
            apiBaseUrl = apiBaseUrl,
            onEmailChange = { email = it },
            onOtpChange = { otp = it },
            onRememberDeviceChange = { rememberDevice = it },
            onRequestOtp = {
                val normalized = email.trim().lowercase()
                if (!OtpLoginHelper.isValidEmail(normalized)) {
                    notice = null
                    error = "Vui lòng nhập địa chỉ email hợp lệ (VD: 2151050123@ut.edu.vn)."
                } else {
                    email = normalized
                    execute {
                        api.requestOtp(normalized)
                        otpRequested = true
                        otp = ""
                        resendNonce += 1
                        notice = "Đã gửi yêu cầu OTP tới $normalized. Vui lòng kiểm tra hộp thư (kể cả Spam)."
                    }
                }
            },
            onResendOtp = {
                val normalized = email.trim().lowercase()
                execute {
                    api.requestOtp(normalized)
                    resendNonce += 1
                    notice = "Đã gửi lại mã OTP mới tới $normalized."
                }
            },
            onChangeEmail = {
                otpRequested = false
                otp = ""
                error = null
                notice = null
            },
            onLogin = { otpExpired ->
                if (otpExpired) {
                    notice = null
                    error = "Mã OTP đã hết hạn. Vui lòng bấm \"Gửi lại mã\" để nhận mã mới."
                } else {
                    execute {
                        val result = api.login(email.trim(), otp.trim())
                        tokenStore.write(result.accessToken, persist = rememberDevice)
                        user = result.user
                        otpRequested = false
                        otp = ""
                        refreshAll(selectedCampus)
                    }
                }
            },
            onSsoClick = {
                error = null
                notice = "Đăng nhập qua UTH Single Sign-On sẽ được kích hoạt khi có kết nối chính thức từ nhà trường. Hiện vui lòng dùng OTP email."
            },
            onUpdateApiBaseUrl = { updated ->
                try {
                    api.updateBaseUrl(updated)
                    val normalized = api.currentBaseUrl()
                    apiBaseUrl = normalized
                    onSaveApiBaseUrl(normalized)
                    error = null
                    notice = "Đã cập nhật địa chỉ máy chủ API: $normalized"
                } catch (invalid: IllegalArgumentException) {
                    notice = null
                    error = invalid.message ?: "Địa chỉ API không hợp lệ."
                }
            },
        )
        return
    }

    val currentUser = user ?: return
    val hasUnreadNotice = (personalDashboard?.notifications?.isNotEmpty() == true) ||
        bookings.any { it.status == "booked" } ||
        reminder15m

    val triggerScanQr = {
        onScanQr { raw ->
            execute {
                val code = JSONObject(raw)
                val bookingId = code.optInt("booking_id", 0)
                val qrToken = code.optString("qr_token", "").trim()
                if (bookingId <= 0 || qrToken.isEmpty()) {
                    throw ApiFailure(
                        statusCode = 400,
                        code = "invalid_qr_payload",
                        message = "Mã QR thiếu mã lượt đặt hoặc token check-in.",
                    )
                }
                api.checkIn(bookingId = bookingId, qrToken = qrToken)
                refreshAll(selectedCampus)
                notice = "Check-in thành công."
            }
        }
    }

    Scaffold(
        containerColor = if (selectedTab == HomeTab.Profile) {
            SeatSenseColors.BgProfile
        } else {
            SeatSenseColors.BgMint
        },
        topBar = {
            when (selectedTab) {
                HomeTab.Home -> HomeTopBar(
                    hasUnreadNotice = hasUnreadNotice,
                    onOpenMap = { showMapDialog = true },
                    onOpenNotices = { showNoticesDialog = true },
                )
                HomeTab.Booking -> BookingTopBar(
                    onBack = { selectedTab = HomeTab.Home },
                    onOpenHelp = { showBookingHelpDialog = true },
                )
                HomeTab.MyBookings -> MyBookingsTopBar(
                    busy = busy,
                    onScanQr = triggerScanQr,
                    onRefresh = { execute { refreshAll(selectedCampus) } },
                )
                HomeTab.Profile -> ProfileTopBar(
                    hasUnreadNotice = hasUnreadNotice,
                    onOpenNotices = { showNoticesDialog = true },
                )
            }
        },
        bottomBar = {
            SeatSenseBottomNavBar(
                selectedTab = selectedTab,
                activeCampusCode = selectedCampus,
                onSelectTab = { tab ->
                    error = null
                    notice = null
                    selectedTab = tab
                },
            )
        },
    ) { innerPadding ->
        val density = LocalDensity.current
        val aiMarginPx = with(density) { 16.dp.toPx() }
        LaunchedEffect(aiContainerSize, aiButtonSize, aiMarginPx) {
            val (clampedX, clampedY) = ChatSheetHelper.clampFloatingDelta(
                deltaX = aiDragDelta.x,
                deltaY = aiDragDelta.y,
                containerWidth = aiContainerSize.width,
                containerHeight = aiContainerSize.height,
                buttonWidth = aiButtonSize.width,
                buttonHeight = aiButtonSize.height,
                marginPx = aiMarginPx,
            )
            if (clampedX != aiDragDelta.x || clampedY != aiDragDelta.y) {
                aiDragDelta = Offset(clampedX, clampedY)
            }
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .onSizeChanged { aiContainerSize = it },
        ) {
            when (selectedTab) {
                HomeTab.Home -> HomeScreen(
                    api = api,
                    selectedCampus = selectedCampus,
                    rooms = rooms,
                    bookings = bookings,
                    campusSummary = campusSummaries[selectedCampus],
                    campusStatusOverview = campusStatuses[selectedCampus],
                    busy = busy,
                    error = error,
                    notice = notice,
                    onClearFeedback = {
                        error = null
                        notice = null
                    },
                    onSelectCampus = { nextCampus ->
                        if (nextCampus != selectedCampus) {
                            selectedCampus = nextCampus
                            execute { refreshCampus(nextCampus) }
                        }
                    },
                    onRefreshCampus = { execute { refreshAll(selectedCampus) } },
                    onBookRoom = { room ->
                        preselectedBookingRoomId = room.id
                        preselectedBookingDate = null
                        error = null
                        notice = null
                        selectedTab = HomeTab.Booking
                    },
                    onOpenMapDialog = showMapDialog,
                    onDismissMapDialog = { showMapDialog = false },
                    onSessionExpired = { msg -> handleSessionExpired(msg) },
                )

                HomeTab.Booking -> BookingScreen(
                    topicRooms = rooms.filter { it.roomType == "topic_room" },
                    existingBookings = bookings,
                    initialSelectedRoomId = preselectedBookingRoomId,
                    initialSelectedDate = preselectedBookingDate,
                    defaultStudentCode = currentUser.studentCode?.takeIf { it.isNotBlank() }
                        ?: currentUser.email.substringBefore("@").filter(Char::isDigit),
                    busy = busy,
                    error = error,
                    notice = notice,
                    onClearFeedback = {
                        error = null
                        notice = null
                    },
                    onError = { msg ->
                        notice = null
                        error = msg
                    },
                    onCreateBooking = { roomId, startsAt, endsAt, participants, studentCode, purpose ->
                        execute {
                            api.createBooking(
                                roomId = roomId,
                                startsAt = startsAt,
                                endsAt = endsAt,
                                participantCount = participants,
                                studentCode = studentCode,
                                purpose = purpose,
                            )
                            refreshAll(selectedCampus)
                            selectedTab = HomeTab.MyBookings
                            notice = "Đặt phòng đã được xác nhận."
                        }
                    },
                    onLoadAvailability = { roomId, date ->
                        api.availability(roomId, date)
                    },
                    onSessionExpired = { msg -> handleSessionExpired(msg) },
                    showHelpDialog = showBookingHelpDialog,
                    onDismissHelpDialog = { showBookingHelpDialog = false },
                )

                HomeTab.MyBookings -> MyBookingsScreen(
                    user = currentUser,
                    bookings = bookings,
                    checkInTokens = checkInTokens,
                    busy = busy,
                    error = error,
                    notice = notice,
                    onClearFeedback = {
                        error = null
                        notice = null
                    },
                    onFeedbackNotice = { msg ->
                        error = null
                        notice = msg
                    },
                    onFeedbackError = { msg ->
                        notice = null
                        error = msg
                    },
                    onGenerateQr = { bookingId ->
                        execute {
                            val token = api.createCheckInToken(bookingId)
                            checkInTokens[bookingId] = token
                            notice = "Đã cấp mã QR check-in cho lượt đặt #$bookingId."
                        }
                    },
                    onCancelBooking = { bookingId ->
                        execute {
                            api.cancelBooking(bookingId)
                            checkInTokens.remove(bookingId)
                            refreshAll(selectedCampus)
                            notice = "Đã hủy lượt đặt #$bookingId."
                        }
                    },
                    onScanQr = triggerScanQr,
                    onGoToBooking = {
                        error = null
                        notice = null
                        selectedTab = HomeTab.Booking
                    },
                )

                HomeTab.Profile -> ProfileScreen(
                    user = currentUser,
                    bookings = bookings,
                    personalDashboard = personalDashboard,
                    apiBaseUrl = apiBaseUrl,
                    reminder15m = reminder15m,
                    lateWarning = lateWarning,
                    busy = busy,
                    error = error,
                    notice = notice,
                    onClearFeedback = {
                        error = null
                        notice = null
                    },
                    onUpdateProfile = { newName, newStudentCode ->
                        execute {
                            val updated = api.updateProfile(
                                displayName = newName,
                                studentCode = newStudentCode,
                            )
                            user = updated
                            notice = "Đã cập nhật hồ sơ cá nhân."
                        }
                    },
                    onToggleReminder15m = { enabled ->
                        val previous = reminder15m
                        reminder15m = enabled
                        tokenStore.writeBooleanPref(PREF_REMINDER_15M, enabled)
                        execute {
                            try {
                                val saved = api.updatePreferences(reminder = enabled, release = lateWarning)
                                reminder15m = saved.reminder
                                lateWarning = saved.release
                                tokenStore.writeBooleanPref(PREF_REMINDER_15M, saved.reminder)
                                tokenStore.writeBooleanPref(PREF_LATE_WARNING, saved.release)
                                refreshPersonalExtras()
                            } catch (failure: Exception) {
                                reminder15m = previous
                                tokenStore.writeBooleanPref(PREF_REMINDER_15M, previous)
                                throw failure
                            }
                        }
                    },
                    onToggleLateWarning = { enabled ->
                        val previous = lateWarning
                        lateWarning = enabled
                        tokenStore.writeBooleanPref(PREF_LATE_WARNING, enabled)
                        execute {
                            try {
                                val saved = api.updatePreferences(reminder = reminder15m, release = enabled)
                                reminder15m = saved.reminder
                                lateWarning = saved.release
                                tokenStore.writeBooleanPref(PREF_REMINDER_15M, saved.reminder)
                                tokenStore.writeBooleanPref(PREF_LATE_WARNING, saved.release)
                                refreshPersonalExtras()
                            } catch (failure: Exception) {
                                lateWarning = previous
                                tokenStore.writeBooleanPref(PREF_LATE_WARNING, previous)
                                throw failure
                            }
                        }
                    },
                    onUpdateApiBaseUrl = { updated ->
                        try {
                            val previousUrl = api.currentBaseUrl()
                            api.updateBaseUrl(updated)
                            val normalized = api.currentBaseUrl()
                            apiBaseUrl = normalized
                            onSaveApiBaseUrl(normalized)
                            error = null
                            if (normalized != previousUrl) {
                                execute {
                                    refreshAll(selectedCampus)
                                    notice = "Đã chuyển máy chủ API: $normalized"
                                }
                            } else {
                                notice = "Đã cập nhật địa chỉ máy chủ API: $normalized"
                            }
                        } catch (invalid: IllegalArgumentException) {
                            notice = null
                            error = invalid.message ?: "Địa chỉ API không hợp lệ."
                        }
                    },
                    onViewAllBookings = {
                        error = null
                        notice = null
                        selectedTab = HomeTab.MyBookings
                    },
                    onLogout = {
                        execute {
                            try {
                                api.logout()
                            } catch (cancel: CancellationException) {
                                throw cancel
                            } catch (_: Exception) {
                                // Always clear local session on logout even if remote revoke fails.
                            } finally {
                                tokenStore.clear()
                                user = null
                                bookings = emptyList()
                                rooms = emptyList()
                                personalDashboard = null
                                campusSummaries.clear()
                                campusStatuses.clear()
                                checkInTokens.clear()
                                showChatSheet = false
                                chatBusy = false
                                chatError = null
                                chatDraft = ""
                                chatCooldownSeconds = 0
                                chatMessages = emptyList()
                                preselectedBookingRoomId = null
                                preselectedBookingDate = null
                                selectedTab = HomeTab.Home
                            }
                        }
                    },
                )
            }

            DraggableOwlAssistantButton(
                offset = aiDragDelta,
                onMeasured = { aiButtonSize = it },
                onDrag = { delta ->
                    val (nextX, nextY) = ChatSheetHelper.clampFloatingDelta(
                        deltaX = aiDragDelta.x + delta.x,
                        deltaY = aiDragDelta.y + delta.y,
                        containerWidth = aiContainerSize.width,
                        containerHeight = aiContainerSize.height,
                        buttonWidth = aiButtonSize.width,
                        buttonHeight = aiButtonSize.height,
                        marginPx = aiMarginPx,
                    )
                    aiDragDelta = Offset(nextX, nextY)
                },
                onClick = {
                    chatError = null
                    showChatSheet = true
                },
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(16.dp),
            )
        }
    }

    if (showNoticesDialog) {
        LibraryNoticesDialog(
            bookings = bookings,
            dashboardNotices = personalDashboard?.notifications.orEmpty(),
            onDismiss = { showNoticesDialog = false },
        )
    }

    if (showChatSheet) {
        ChatAssistantBottomSheet(
            userRole = currentUser.role,
            messages = chatMessages,
            draft = chatDraft,
            busy = chatBusy,
            error = chatError,
            cooldownSeconds = chatCooldownSeconds,
            onDraftChange = { next ->
                if (next.length <= CHAT_MAX_MESSAGE_LENGTH) {
                    chatDraft = next
                }
            },
            onSendMessage = ::sendChatMessage,
            onActionClick = { action ->
                when (action.type) {
                    "view_room", "view_availability" -> {
                        if (action.roomId != null) {
                            preselectedBookingRoomId = action.roomId
                            preselectedBookingDate = action.date
                        }
                        showChatSheet = false
                        error = null
                        notice = null
                        selectedTab = HomeTab.Booking
                    }
                    "view_my_bookings" -> {
                        showChatSheet = false
                        error = null
                        notice = null
                        selectedTab = HomeTab.MyBookings
                    }
                    "view_librarian_bookings" -> {
                        showChatSheet = false
                        error = null
                        notice = "Trang quản lý thủ thư hiện dùng trên giao diện Web."
                    }
                }
            },
            onClearHistory = {
                if (!chatBusy) {
                    chatMessages = emptyList()
                    chatError = null
                }
            },
            onDismiss = { showChatSheet = false },
        )
    }
}

@Composable
private fun DraggableOwlAssistantButton(
    offset: Offset,
    onMeasured: (IntSize) -> Unit,
    onDrag: (Offset) -> Unit,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var coords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val currentOnDrag by rememberUpdatedState(onDrag)
    val currentOnClick by rememberUpdatedState(onClick)
    Surface(
        color = SeatSenseColors.BrandTeal,
        shape = RoundedCornerShape(999.dp),
        shadowElevation = 6.dp,
        border = BorderStroke(1.dp, SeatSenseColors.BrandMintSoft),
        modifier = modifier
            .offset { IntOffset(offset.x.roundToInt(), offset.y.roundToInt()) }
            .onSizeChanged(onMeasured)
            .onGloballyPositioned { coords = it }
            .semantics(mergeDescendants = true) {
                role = Role.Button
                contentDescription = "Hỏi Cú AI"
                onClick(label = "Hỏi Cú AI") {
                    currentOnClick()
                    true
                }
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val slop = viewConfiguration.touchSlop
                    val startRoot = coords?.localToRoot(down.position) ?: down.position
                    var lastRoot = startRoot
                    var dragged = false
                    var tapped = false
                    while (true) {
                        val event = awaitPointerEvent()
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        if (!change.pressed) {
                            if (!dragged) tapped = true
                            change.consume()
                            break
                        }
                        val currentRoot = coords?.localToRoot(change.position) ?: change.position
                        if (!dragged) {
                            val totalDx = currentRoot.x - startRoot.x
                            val totalDy = currentRoot.y - startRoot.y
                            if (hypot(totalDx, totalDy) > slop) {
                                dragged = true
                            }
                        }
                        val delta = currentRoot - lastRoot
                        lastRoot = currentRoot
                        if (dragged && delta != Offset.Zero) {
                            currentOnDrag(delta)
                            change.consume()
                        }
                    }
                    if (tapped) {
                        currentOnClick()
                    }
                }
            },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Image(
                painter = painterResource(R.drawable.ic_owl_assistant),
                contentDescription = null,
                modifier = Modifier
                    .size(26.dp)
                    .clip(CircleShape)
                    .background(Color.White),
            )
            Text(
                text = "Hỏi Cú AI",
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ChatAssistantBottomSheet(
    userRole: String,
    messages: List<ChatUiMessage>,
    draft: String,
    busy: Boolean,
    error: String?,
    cooldownSeconds: Int,
    onDraftChange: (String) -> Unit,
    onSendMessage: (String) -> Unit,
    onActionClick: (ChatSuggestedAction) -> Unit,
    onClearHistory: () -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val listState = rememberLazyListState()
    val prompts = remember(userRole) { ChatSheetHelper.quickPromptsForRole(userRole) }

    LaunchedEffect(messages.size, busy) {
        val lastIndex = messages.size + if (busy) 1 else 0
        if (lastIndex >= 0) {
            listState.animateScrollToItem(lastIndex)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = SeatSenseColors.BgMint,
        dragHandle = null,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.86f)
                .navigationBarsPadding()
                .imePadding(),
        ) {
            Surface(
                color = Color.White,
                shadowElevation = 2.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f),
                    ) {
                        Image(
                            painter = painterResource(R.drawable.ic_owl_assistant),
                            contentDescription = "Cú thủ thư",
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape),
                        )
                        Column {
                            Text(
                                text = "Cú thủ thư",
                                color = SeatSenseColors.BrandTeal,
                                fontSize = 15.5.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = "Trợ lý AI · Tra cứu phòng & quy định",
                                color = SeatSenseColors.TextMuted,
                                fontSize = 11.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (messages.isNotEmpty() && !busy) {
                            Surface(
                                onClick = onClearHistory,
                                color = SeatSenseColors.BgSoft,
                                shape = RoundedCornerShape(999.dp),
                            ) {
                                Text(
                                    text = "Làm mới",
                                    color = SeatSenseColors.TextSecondary,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                )
                            }
                        }
                        Surface(
                            onClick = onDismiss,
                            color = SeatSenseColors.BgSoftStrong,
                            shape = RoundedCornerShape(999.dp),
                        ) {
                            Text(
                                text = "Đóng",
                                color = SeatSenseColors.TextPrimary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            )
                        }
                    }
                }
            }

            LazyColumn(
                state = listState,
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
            ) {
                item(key = "intro") {
                    Surface(
                        color = SeatSenseColors.BgSoft,
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = "Chào bạn! Mình là Cú thủ thư của UTH-SeatSense. Bạn có thể chọn nhanh gợi ý bên dưới hoặc hỏi về chỗ trống, khung giờ đặt phòng và quy định check-in QR.",
                            color = SeatSenseColors.TextSecondary,
                            fontSize = 12.5.sp,
                            lineHeight = 18.sp,
                            modifier = Modifier.padding(12.dp),
                        )
                    }
                }

                items(messages) { item ->
                    val isUser = item.role == "user"
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start,
                    ) {
                        if (isUser) {
                            Surface(
                                color = SeatSenseColors.BrandTeal,
                                shape = RoundedCornerShape(
                                    topStart = 16.dp,
                                    topEnd = 4.dp,
                                    bottomStart = 16.dp,
                                    bottomEnd = 16.dp,
                                ),
                                modifier = Modifier.widthIn(max = 285.dp),
                            ) {
                                Text(
                                    text = item.content,
                                    color = Color.White,
                                    fontSize = 13.sp,
                                    lineHeight = 18.5.sp,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                )
                            }
                        } else {
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(
                                    topStart = 4.dp,
                                    topEnd = 16.dp,
                                    bottomStart = 16.dp,
                                    bottomEnd = 16.dp,
                                ),
                                border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                                modifier = Modifier.widthIn(max = 315.dp),
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Text(
                                        text = "Cú thủ thư · Trợ lý tự động",
                                        color = SeatSenseColors.BrandTeal,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Text(
                                        text = item.content,
                                        color = SeatSenseColors.TextPrimary,
                                        fontSize = 13.sp,
                                        lineHeight = 19.sp,
                                    )
                                    item.warnings.forEach { warning ->
                                        Surface(
                                            color = SeatSenseColors.WarnBg,
                                            shape = RoundedCornerShape(8.dp),
                                        ) {
                                            Text(
                                                text = warning,
                                                color = SeatSenseColors.WarnText,
                                                fontSize = 11.5.sp,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                            )
                                        }
                                    }
                                    if (item.actions.isNotEmpty()) {
                                        FlowRow(
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            item.actions.forEach { action ->
                                                Surface(
                                                    onClick = { onActionClick(action) },
                                                    color = SeatSenseColors.BrandMint,
                                                    shape = RoundedCornerShape(999.dp),
                                                ) {
                                                    Text(
                                                        text = action.label,
                                                        color = SeatSenseColors.BrandTealDark,
                                                        fontSize = 12.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (busy) {
                    item(key = "loading") {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.Start,
                        ) {
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    CircularProgressIndicator(
                                        color = SeatSenseColors.BrandTeal,
                                        strokeWidth = 2.dp,
                                        modifier = Modifier.size(15.dp),
                                    )
                                    Text(
                                        text = "Cú thủ thư đang kiểm tra dữ liệu...",
                                        color = SeatSenseColors.TextSecondary,
                                        fontSize = 12.sp,
                                    )
                                }
                            }
                        }
                    }
                }
            }

            HorizontalDivider(color = SeatSenseColors.BorderCard)

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = "Gợi ý nhanh",
                    color = SeatSenseColors.TextMuted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                )
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(prompts) { prompt ->
                        val chipEnabled = !busy && cooldownSeconds == 0
                        Surface(
                            onClick = { if (chipEnabled) onSendMessage(prompt) },
                            color = if (chipEnabled) SeatSenseColors.BgSoft else SeatSenseColors.BgTrack,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(
                                1.dp,
                                if (chipEnabled) SeatSenseColors.BorderSubtle else SeatSenseColors.BorderCard,
                            ),
                        ) {
                            Text(
                                text = prompt,
                                color = if (chipEnabled) SeatSenseColors.BrandTealDark else SeatSenseColors.TextMuted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }
                }

                if (error != null || cooldownSeconds > 0) {
                    Surface(
                        color = SeatSenseColors.ErrorBg.copy(alpha = 0.75f),
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.25f)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_error,
                                contentDescription = null,
                                tint = SeatSenseColors.ErrorRed,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = if (cooldownSeconds > 0 && error != null) {
                                    "$error (Thử lại sau ${cooldownSeconds}s)"
                                } else if (cooldownSeconds > 0) {
                                    "Bạn vừa gửi quá nhiều câu hỏi. Vui lòng thử lại sau ${cooldownSeconds}s."
                                } else {
                                    error.orEmpty()
                                },
                                color = SeatSenseColors.ErrorText,
                                fontSize = 11.5.sp,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.Bottom,
                ) {
                    OutlinedTextField(
                        value = draft,
                        onValueChange = onDraftChange,
                        placeholder = {
                            Text(
                                text = "Hỏi Cú về phòng trống, quy định...",
                                fontSize = 12.5.sp,
                                color = SeatSenseColors.TextMuted,
                            )
                        },
                        maxLines = 3,
                        enabled = !busy,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                        keyboardActions = KeyboardActions(
                            onSend = {
                                if (!busy && cooldownSeconds == 0 && draft.trim().isNotEmpty()) {
                                    onSendMessage(draft)
                                }
                            },
                        ),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = SeatSenseColors.BrandTeal,
                            unfocusedBorderColor = SeatSenseColors.BorderSubtle,
                            focusedContainerColor = SeatSenseColors.BgMint,
                            unfocusedContainerColor = SeatSenseColors.BgMint,
                        ),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = { onSendMessage(draft) },
                        enabled = !busy && cooldownSeconds == 0 && draft.trim().isNotEmpty(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = SeatSenseColors.BrandTeal,
                            contentColor = Color.White,
                        ),
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
                    ) {
                        Text(
                            text = "Gửi",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = "Chỉ hỗ trợ tra cứu thông tin thư viện",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 10.5.sp,
                    )
                    Text(
                        text = "${draft.length}/$CHAT_MAX_MESSAGE_LENGTH",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 10.5.sp,
                    )
                }
            }
        }
    }
}
