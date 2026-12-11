package vn.edu.uth.seatsense.ui

import android.app.Activity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONException
import org.json.JSONObject
import vn.edu.uth.seatsense.data.ApiClient
import vn.edu.uth.seatsense.data.ApiFailure
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.CampusOccupancySummary
import vn.edu.uth.seatsense.data.CheckInToken
import vn.edu.uth.seatsense.data.PersonalDashboard
import vn.edu.uth.seatsense.data.Room
import vn.edu.uth.seatsense.data.RoomOccupancyStatusOverview
import vn.edu.uth.seatsense.data.SessionTokenStore
import vn.edu.uth.seatsense.data.UserProfile
import java.io.IOException
import java.security.GeneralSecurityException
import java.time.DateTimeException

private const val PREF_REMINDER_15M = "pref_reminder_15m"
private const val PREF_LATE_WARNING = "pref_late_warning"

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

    var rooms by remember { mutableStateOf<List<Room>>(emptyList()) }
    var bookings by remember { mutableStateOf<List<Booking>>(emptyList()) }
    var personalDashboard by remember { mutableStateOf<PersonalDashboard?>(null) }
    val campusSummaries = remember { mutableStateMapOf<String, CampusOccupancySummary>() }
    val campusStatuses = remember { mutableStateMapOf<String, RoomOccupancyStatusOverview>() }
    val checkInTokens = remember { mutableStateMapOf<Int, CheckInToken>() }

    var showMapDialog by remember { mutableStateOf(false) }
    var showNoticesDialog by remember { mutableStateOf(false) }
    var showBookingHelpDialog by remember { mutableStateOf(false) }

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
        error = message ?: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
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
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding),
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
                    onReturnBooking = { bookingId ->
                        execute {
                            api.returnBookingEarly(bookingId)
                            refreshAll(selectedCampus)
                            notice = "Đã xác nhận trả phòng; phòng đã được giải phóng."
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
                                selectedTab = HomeTab.Home
                            }
                        }
                    },
                )
            }
        }
    }

    if (showNoticesDialog) {
        LibraryNoticesDialog(
            bookings = bookings,
            dashboardNotices = personalDashboard?.notifications.orEmpty(),
            onDismiss = { showNoticesDialog = false },
        )
    }
}
