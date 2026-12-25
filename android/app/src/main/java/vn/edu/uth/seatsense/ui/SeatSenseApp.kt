package vn.edu.uth.seatsense.ui

import android.app.Activity
import android.content.Context
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.widget.EditText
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
import androidx.compose.foundation.layout.defaultMinSize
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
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
import androidx.compose.ui.graphics.toArgb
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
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
import vn.edu.uth.seatsense.data.LibraryNotification
import vn.edu.uth.seatsense.data.PersonalDashboard
import vn.edu.uth.seatsense.data.Room
import vn.edu.uth.seatsense.data.RoomOccupancyStatusOverview
import vn.edu.uth.seatsense.data.SessionTokenStore
import vn.edu.uth.seatsense.data.UserProfile
import java.io.IOException
import java.net.SocketTimeoutException
import java.security.GeneralSecurityException
import java.text.Normalizer
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.Locale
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

internal data class ChatQuickBookDraft(
    val roomId: Int,
    val roomLabel: String,
    val maxParticipants: Int,
    val date: String,
    val startTime: String,
    val endTime: String,
    val participants: Int,
    val studentCode: String,
    val purpose: String,
    val availableShifts: List<String> = emptyList(),
)

internal object ChatSheetHelper {
    private val whitespaceRegex = Regex("\\s+")
    private val trailingPunctuationRegex = Regex("[.!?？。、]+$")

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
                "Bạn có thể đặt phòng cho tôi ngay bây giờ không?",
                "Xem mật độ phòng CS1",
                "Ngày mai PCD1 trống giờ nào?",
                "Quy định check-in QR",
                "Lịch đặt của tôi",
            )
        }

    /**
     * Normalizes a user prompt to compare suggested questions regardless of casing, whitespace,
     * Unicode normalization, or trailing punctuation.
     */
    fun normalizeSuggestedQuestion(value: String): String =
        Normalizer.normalize(value, Normalizer.Form.NFC)
            .trim()
            .replace(whitespaceRegex, " ")
            .lowercase(Locale.forLanguageTag("vi-VN"))
            .replace(trailingPunctuationRegex, "")

    /** Filters suggested quick prompts to exclude questions the user already asked. */
    fun visibleQuickPrompts(role: String, messages: List<ChatUiMessage>): List<String> {
        val askedPrompts = messages
            .asSequence()
            .filter { it.role.equals("user", ignoreCase = true) }
            .map { normalizeSuggestedQuestion(it.content) }
            .toHashSet()
        return quickPromptsForRole(role).filter { prompt ->
            normalizeSuggestedQuestion(prompt) !in askedPrompts
        }
    }

    /** Formats an action chip label with an explicit room code/name so rooms are distinguishable. */
    fun formatActionLabel(
        action: ChatSuggestedAction,
        roomLinks: List<ChatRoomLink>,
        rooms: List<Room>,
    ): String {
        val roomId = action.roomId ?: return action.label
        val resolvedName = roomLinks.firstOrNull { it.roomId == roomId }?.label
            ?: rooms.firstOrNull { it.id == roomId }?.let { "${it.code} — ${it.name}" }
            ?: return action.label
        return when (action.type) {
            "view_room" -> if (action.label.trim().equals("Xem phòng", ignoreCase = true)) {
                "Xem $resolvedName"
            } else {
                action.label
            }
            "view_availability" -> if (
                action.label.trim().equals("Đặt phòng ngay", ignoreCase = true) ||
                action.label.trim().equals("Xem lịch phòng", ignoreCase = true)
            ) {
                val shortCode = resolvedName.substringBefore(" —").trim()
                if (action.label.contains("lịch", ignoreCase = true)) "Xem lịch $shortCode" else "Đặt phòng $shortCode"
            } else {
                action.label
            }
            else -> action.label
        }
    }

    /** Computes end time string (`HH:mm`) from a shift start (`HH:mm`) and duration in minutes. */
    fun shiftEndTime(startTime: String, durationMinutes: Int = 120): String {
        val parsed = runCatching { LocalTime.parse(startTime) }.getOrNull() ?: return startTime
        val end = parsed.plusMinutes(durationMinutes.toLong())
        return "%02d:%02d".format(end.hour, end.minute)
    }

    /** Returns distinct selectable shift starts for the quick-book card. */
    fun resolveQuickBookShifts(action: ChatSuggestedAction): List<String> {
        val normalized = action.availableShifts
            .asSequence()
            .map { it.trim() }
            .filter { runCatching { LocalTime.parse(it) }.isSuccess }
            .distinct()
            .toList()
        if (normalized.isNotEmpty()) return normalized
        val fallbackStart = action.startTime?.trim()
        return if (!fallbackStart.isNullOrEmpty() && runCatching { LocalTime.parse(fallbackStart) }.isSuccess) {
            listOf(fallbackStart)
        } else {
            emptyList()
        }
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

    fun clampChatInput(value: String): String =
        if (value.length <= CHAT_MAX_MESSAGE_LENGTH) value else value.take(CHAT_MAX_MESSAGE_LENGTH)

    /**
     * Submits on plain hardware Enter when no IME composing span is active, while keeping
     * Shift+Enter available for multi-line line breaks.
     */
    fun shouldSubmitOnEnter(
        keyCode: Int,
        isShiftPressed: Boolean,
        isAltPressed: Boolean,
        isCtrlPressed: Boolean,
        hasComposingSpan: Boolean,
    ): Boolean {
        val isEnterKey = keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER
        return isEnterKey && !isShiftPressed && !isAltPressed && !isCtrlPressed && !hasComposingSpan
    }
}

/**
 * Coordinates one-way text synchronization between Compose actions (clear/restore) and a native
 * [EditText] so Compose recompositions never interrupt Vietnamese IME composing spans or cursor state.
 */
@Stable
internal class ChatComposerState(initialText: String = "") {
    var text by mutableStateOf(ChatSheetHelper.clampChatInput(initialText))
        private set

    var syncVersion by mutableIntStateOf(0)
        private set

    var programmaticText: String = text
        private set

    fun onViewTextChanged(updated: String) {
        val clamped = ChatSheetHelper.clampChatInput(updated)
        if (text != clamped) {
            text = clamped
        }
    }

    fun replaceText(newValue: String) {
        val clamped = ChatSheetHelper.clampChatInput(newValue)
        programmaticText = clamped
        text = clamped
        syncVersion += 1
    }

    fun clear() {
        replaceText("")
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
        LaunchedEffect(useLightStatusBars) {
            val window = (view.context as? Activity)?.window ?: return@LaunchedEffect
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
    var preselectedBookingStartTime by remember { mutableStateOf<String?>(null) }
    var preselectedBookingDurationMinutes by remember { mutableStateOf<Int?>(null) }

    var rooms by remember { mutableStateOf<List<Room>>(emptyList()) }
    var bookings by remember { mutableStateOf<List<Booking>>(emptyList()) }
    var notifications by remember { mutableStateOf<List<LibraryNotification>>(emptyList()) }
    var personalDashboard by remember { mutableStateOf<PersonalDashboard?>(null) }
    val campusSummaries = remember { mutableStateMapOf<String, CampusOccupancySummary>() }
    val campusStatuses = remember { mutableStateMapOf<String, RoomOccupancyStatusOverview>() }
    val checkInTokens = remember { mutableStateMapOf<Int, CheckInToken>() }
    var fallbackCodeBusyIds by remember { mutableStateOf<Set<Int>>(emptySet()) }
    val fallbackCodeErrors = remember { mutableStateMapOf<Int, String>() }

    var showMapDialog by remember { mutableStateOf(false) }
    var showNoticesDialog by remember { mutableStateOf(false) }
    var showBookingHelpDialog by remember { mutableStateOf(false) }

    var showChatSheet by remember { mutableStateOf(false) }
    val chatComposerState = remember { ChatComposerState() }
    var chatMessages by remember { mutableStateOf<List<ChatUiMessage>>(emptyList()) }
    var chatBusy by remember { mutableStateOf(false) }
    var chatError by remember { mutableStateOf<String?>(null) }
    var chatCooldownSeconds by remember { mutableIntStateOf(0) }
    var chatQuickBookDraft by remember { mutableStateOf<ChatQuickBookDraft?>(null) }
    var chatQuickBookBusy by remember { mutableStateOf(false) }
    var chatQuickBookError by remember { mutableStateOf<String?>(null) }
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
        val noticesDeferred = async {
            try {
                api.notifications().items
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
        noticesDeferred.await()?.let { notifications = it }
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
        bookings = bookingsDeferred.await().nearestFirst(Instant.now())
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
        chatComposerState.clear()
        chatCooldownSeconds = 0
        chatMessages = emptyList()
        chatQuickBookDraft = null
        chatQuickBookBusy = false
        chatQuickBookError = null
        notifications = emptyList()
        fallbackCodeBusyIds = emptySet()
        fallbackCodeErrors.clear()
        preselectedBookingDate = null
        error = message ?: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
    }

    LaunchedEffect(chatCooldownSeconds) {
        if (chatCooldownSeconds > 0) {
            delay(1_000)
            chatCooldownSeconds -= 1
        }
    }

    fun sendChatMessage(rawMessage: String, clearInput: Boolean = false) {
        val question = rawMessage.trim().take(CHAT_MAX_MESSAGE_LENGTH)
        if (question.isEmpty() || chatBusy || chatCooldownSeconds > 0) return
        val previousMessages = chatMessages
        chatBusy = true
        chatError = null
        if (clearInput) {
            chatComposerState.clear()
        }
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
                if (clearInput) {
                    chatComposerState.replaceText(question)
                }
                chatError = failure.message
                val cooldown = ChatSheetHelper.resolveCooldownSeconds(failure)
                if (cooldown > 0) {
                    chatCooldownSeconds = cooldown
                }
            } catch (_: SocketTimeoutException) {
                chatMessages = previousMessages
                if (clearInput) {
                    chatComposerState.replaceText(question)
                }
                val hint = if (api.currentBaseUrl().contains("onrender.com")) {
                    " (Đang dùng Cloud Render; nếu test AI cục bộ hãy chọn Docker máy ảo ở Hồ sơ/Đăng nhập)."
                } else {
                    ""
                }
                chatError = "Trợ lý AI phản hồi quá thời gian (${api.currentBaseUrl()}). Hãy thử lại sau vài giây.$hint"
            } catch (_: IOException) {
                chatMessages = previousMessages
                if (clearInput) {
                    chatComposerState.replaceText(question)
                }
                val hint = if (api.currentBaseUrl().contains("onrender.com")) {
                    " Nếu đang chạy Docker cục bộ, hãy đổi máy chủ sang Docker máy ảo."
                } else {
                    ""
                }
                chatError = "Không kết nối được trợ lý AI (${api.currentBaseUrl()}). Hãy kiểm tra mạng và thử lại.$hint"
            } catch (_: JSONException) {
                chatMessages = previousMessages
                if (clearInput) {
                    chatComposerState.replaceText(question)
                }
                chatError = "Máy chủ trả về dữ liệu trò chuyện không hợp lệ."
            } finally {
                chatBusy = false
            }
        }
    }

    fun openChatQuickBook(action: ChatSuggestedAction) {
        val roomId = action.roomId ?: return
        val date = action.date ?: return
        val shifts = ChatSheetHelper.resolveQuickBookShifts(action)
        val selectedStart = action.startTime?.takeIf { it in shifts } ?: shifts.firstOrNull() ?: return
        val matchedRoom = rooms.firstOrNull { it.id == roomId }
        val roomLinkLabel = chatMessages.asReversed()
            .asSequence()
            .flatMap { it.roomLinks.asSequence() }
            .firstOrNull { it.roomId == roomId }
            ?.label
        val maxCap = (matchedRoom?.capacity ?: 12).coerceAtLeast(6)
        val duration = (action.durationMinutes ?: 120).coerceIn(30, 120)
        val endLabel = ChatSheetHelper.shiftEndTime(selectedStart, duration)
        val currentAccount = user
        val defaultCode = StudentId.prefill(currentAccount?.studentCode, currentAccount?.email)
        chatQuickBookError = null
        chatQuickBookDraft = ChatQuickBookDraft(
            roomId = roomId,
            roomLabel = matchedRoom?.let { "${it.code} — ${it.name}" } ?: roomLinkLabel ?: action.label,
            maxParticipants = maxCap,
            date = date,
            startTime = selectedStart,
            endTime = endLabel,
            participants = (action.participantCount ?: 6).coerceIn(6, maxCap),
            studentCode = defaultCode,
            purpose = action.purpose ?: "group",
            availableShifts = shifts,
        )
    }

    fun submitChatQuickBook() {
        val draft = chatQuickBookDraft ?: return
        if (chatQuickBookBusy) return
        if (!StudentId.valid(draft.studentCode)) {
            chatQuickBookError = StudentId.error
            return
        }
        val parsedDate = runCatching { LocalDate.parse(draft.date) }.getOrNull()
        val parsedStart = runCatching { LocalTime.parse(draft.startTime) }.getOrNull()
        if (parsedDate == null || parsedStart == null) {
            chatQuickBookError = "Ngày hoặc ca đặt phòng không hợp lệ."
            return
        }
        if (draft.participants < 6 || draft.participants > draft.maxParticipants) {
            chatQuickBookError = "Số thành viên phải từ 6 đến ${draft.maxParticipants} người."
            return
        }
        val libraryZone = ZoneOffset.ofHours(7)
        val startsAt = parsedDate.atTime(parsedStart).atZone(libraryZone).toOffsetDateTime()
        val endsAt = startsAt.plusHours(2)
        chatQuickBookBusy = true
        chatQuickBookError = null
        scope.launch {
            try {
                val created = api.createBooking(
                    roomId = draft.roomId,
                    startsAt = startsAt,
                    endsAt = endsAt,
                    participantCount = draft.participants,
                    studentCode = draft.studentCode.trim().takeIf { it.isNotEmpty() },
                    purpose = draft.purpose,
                )
                chatQuickBookDraft = null
                refreshAll(selectedCampus)
                chatMessages = chatMessages + ChatUiMessage(
                    role = "assistant",
                    content = "Đã đặt phòng thành công! ${created.roomName} · ${SeatSenseFormatters.formatTimeRange(created.startsAt, created.endsAt)} (${SeatSenseFormatters.formatLocalShortDate(created.startsAt)}) · Mã lượt đặt #${created.id}. Bạn có thể mở Lịch đặt để lấy mã QR check-in nhé!",
                    actions = listOf(
                        ChatSuggestedAction(
                            type = "view_my_bookings",
                            label = "Xem Vé QR & Lịch đặt",
                            url = "/my-bookings",
                        ),
                    ),
                )
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: ApiFailure) {
                if (failure.requiresRelogin) {
                    chatQuickBookBusy = false
                    handleSessionExpired(failure.message)
                    return@launch
                }
                chatQuickBookError = failure.message
            } catch (_: IOException) {
                chatQuickBookError = "Không kết nối được máy chủ để tạo đặt phòng. Hãy thử lại."
            } catch (_: JSONException) {
                chatQuickBookError = "Máy chủ trả về phản hồi đặt phòng không hợp lệ."
            } finally {
                chatQuickBookBusy = false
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

    // Auto-refresh occupancy every 3s while on Home tab; pause during chat sheet to avoid IME/cursor interruption
    LaunchedEffect(user?.id, selectedTab, selectedCampus, showChatSheet) {
        if (user == null) return@LaunchedEffect
        when (selectedTab) {
            HomeTab.Home -> {
                if (showChatSheet) return@LaunchedEffect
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
                        bookings = bookingsDeferred.await().nearestFirst(Instant.now())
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
                        bookings = bookingsDeferred.await().nearestFirst(Instant.now())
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
    val hasUnreadNotice = notifications.any { it.readAt == null } ||
        (notifications.isEmpty() && personalDashboard?.notifications?.isNotEmpty() == true) ||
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
                    isStaff = currentUser.role.equals("librarian", ignoreCase = true) ||
                        currentUser.role.equals("admin", ignoreCase = true),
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
                        preselectedBookingStartTime = null
                        preselectedBookingDurationMinutes = null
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
                    initialStartTime = preselectedBookingStartTime,
                    initialDurationMinutes = preselectedBookingDurationMinutes,
                    defaultStudentCode = StudentId.prefill(currentUser.studentCode, currentUser.email),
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
                        api.bookingAvailability(roomId, date)
                    },
                    onSessionExpired = { msg -> handleSessionExpired(msg) },
                    showHelpDialog = showBookingHelpDialog,
                    onDismissHelpDialog = { showBookingHelpDialog = false },
                )

                HomeTab.MyBookings -> MyBookingsScreen(
                    user = currentUser,
                    bookings = bookings,
                    checkInTokens = checkInTokens,
                    fallbackCodeBusyIds = fallbackCodeBusyIds,
                    fallbackCodeErrors = fallbackCodeErrors,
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
                        fallbackCodeErrors.remove(bookingId)
                        execute {
                            val token = api.createCheckInToken(bookingId)
                            checkInTokens[bookingId] = token
                            notice = "Đã cấp mã QR check-in cho lượt đặt #$bookingId."
                        }
                    },
                    onCreateFallbackCode = { bookingId ->
                        if (bookingId !in fallbackCodeBusyIds) {
                            scope.launch {
                                fallbackCodeBusyIds = fallbackCodeBusyIds + bookingId
                                fallbackCodeErrors.remove(bookingId)
                                error = null
                                notice = null
                                try {
                                    val generated = api.createCheckInFallbackCode(bookingId)
                                    val currentToken = checkInTokens[bookingId]
                                    if (currentToken != null) {
                                        checkInTokens[bookingId] = currentToken.copy(
                                            fallbackCode = generated.fallbackCode,
                                            fallbackCodeExpiresAt = generated.expiresAt,
                                        )
                                    }
                                    notice = "Đã tạo mã dự phòng ${generated.fallbackCode} cho lượt đặt #$bookingId."
                                } catch (cancel: CancellationException) {
                                    throw cancel
                                } catch (failure: ApiFailure) {
                                    if (failure.requiresRelogin) {
                                        handleSessionExpired(failure.message)
                                    } else {
                                        fallbackCodeErrors[bookingId] = failure.message
                                    }
                                } catch (_: IOException) {
                                    fallbackCodeErrors[bookingId] =
                                        "Không thể tạo mã dự phòng do lỗi kết nối máy chủ."
                                } catch (_: JSONException) {
                                    fallbackCodeErrors[bookingId] =
                                        "Máy chủ trả về mã dự phòng không hợp lệ."
                                } finally {
                                    fallbackCodeBusyIds = fallbackCodeBusyIds - bookingId
                                }
                            }
                        }
                    },
                    onCancelBooking = { bookingId ->
                        execute {
                            api.cancelBooking(bookingId)
                            checkInTokens.remove(bookingId)
                            fallbackCodeErrors.remove(bookingId)
                            refreshAll(selectedCampus)
                            notice = "Đã hủy lượt đặt #$bookingId."
                        }
                    },
                    onReturnBookingEarly = { bookingId ->
                        execute {
                            api.returnBookingEarly(bookingId)
                            checkInTokens.remove(bookingId)
                            fallbackCodeErrors.remove(bookingId)
                            refreshAll(selectedCampus)
                            notice = "Đã xác nhận trả phòng sớm cho lượt đặt #$bookingId."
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
                                notifications = emptyList()
                                personalDashboard = null
                                campusSummaries.clear()
                                campusStatuses.clear()
                                checkInTokens.clear()
                                fallbackCodeBusyIds = emptySet()
                                fallbackCodeErrors.clear()
                                showChatSheet = false
                                chatBusy = false
                                chatError = null
                                chatComposerState.clear()
                                chatCooldownSeconds = 0
                                chatMessages = emptyList()
                                chatQuickBookDraft = null
                                chatQuickBookBusy = false
                                chatQuickBookError = null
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
            notifications = notifications,
            dashboardNotices = personalDashboard?.notifications.orEmpty(),
            onMarkNotificationRead = { notificationId ->
                scope.launch {
                    runCatching { api.markNotificationRead(notificationId) }
                        .onSuccess { updated ->
                            notifications = notifications.map { item ->
                                if (item.id == updated.id) updated else item
                            }
                        }
                }
            },
            onDismiss = { showNoticesDialog = false },
        )
    }

    if (showChatSheet) {
        ChatAssistantBottomSheet(
            userRole = currentUser.role,
            rooms = rooms,
            messages = chatMessages,
            composerState = chatComposerState,
            busy = chatBusy,
            error = chatError,
            cooldownSeconds = chatCooldownSeconds,
            quickBookDraft = chatQuickBookDraft,
            quickBookBusy = chatQuickBookBusy,
            quickBookError = chatQuickBookError,
            onSendMessage = { prompt -> sendChatMessage(prompt, clearInput = false) },
            onSendInput = { sendChatMessage(chatComposerState.text, clearInput = true) },
            onActionClick = { action ->
                when (action.type) {
                    "book_room" -> {
                        if (!currentUser.role.equals("librarian", ignoreCase = true) &&
                            !currentUser.role.equals("admin", ignoreCase = true)
                        ) {
                            openChatQuickBook(action)
                        }
                    }
                    "view_room", "view_availability" -> {
                        val matchedRoom = action.roomId?.let { id -> rooms.firstOrNull { it.id == id } }
                        if (action.type == "view_room" &&
                            matchedRoom != null &&
                            matchedRoom.roomType !in setOf("topic_room", "group_study_room")
                        ) {
                            matchedRoom.campusCode?.takeIf { it.isNotBlank() }?.let {
                                selectedCampus = it
                            }
                            showChatSheet = false
                            error = null
                            notice = null
                            selectedTab = HomeTab.Home
                        } else {
                            if (action.roomId != null) {
                                preselectedBookingRoomId = action.roomId
                                preselectedBookingDate = action.date
                                preselectedBookingStartTime = action.startTime
                                preselectedBookingDurationMinutes = action.durationMinutes
                            }
                            showChatSheet = false
                            error = null
                            notice = null
                            selectedTab = HomeTab.Booking
                        }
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
            onUpdateQuickBook = { chatQuickBookDraft = it },
            onConfirmQuickBook = ::submitChatQuickBook,
            onDismissQuickBook = {
                if (!chatQuickBookBusy) {
                    chatQuickBookDraft = null
                    chatQuickBookError = null
                }
            },
            onClearHistory = {
                if (!chatBusy && !chatQuickBookBusy) {
                    chatMessages = emptyList()
                    chatError = null
                    chatQuickBookDraft = null
                    chatQuickBookError = null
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
    rooms: List<Room>,
    messages: List<ChatUiMessage>,
    composerState: ChatComposerState,
    busy: Boolean,
    error: String?,
    cooldownSeconds: Int,
    quickBookDraft: ChatQuickBookDraft?,
    quickBookBusy: Boolean,
    quickBookError: String?,
    onSendMessage: (String) -> Unit,
    onSendInput: () -> Unit,
    onActionClick: (ChatSuggestedAction) -> Unit,
    onUpdateQuickBook: (ChatQuickBookDraft) -> Unit,
    onConfirmQuickBook: () -> Unit,
    onDismissQuickBook: () -> Unit,
    onClearHistory: () -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val listState = rememberLazyListState()
    val visiblePrompts = remember(userRole, messages) {
        ChatSheetHelper.visibleQuickPrompts(userRole, messages)
    }

    LaunchedEffect(messages.size, busy, quickBookDraft != null) {
        val lastIndex = messages.size + (if (busy) 1 else 0) + (if (quickBookDraft != null) 1 else 0)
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
                                                val isPrimary = action.type == "book_room"
                                                Surface(
                                                    onClick = { onActionClick(action) },
                                                    color = if (isPrimary) SeatSenseColors.BrandTeal else SeatSenseColors.BrandMint,
                                                    shape = RoundedCornerShape(999.dp),
                                                ) {
                                                    Text(
                                                        text = ChatSheetHelper.formatActionLabel(action, item.roomLinks, rooms),
                                                        color = if (isPrimary) Color.White else SeatSenseColors.BrandTealDark,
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

                if (quickBookDraft != null) {
                    item(key = "quick_book") {
                        ChatQuickBookCard(
                            draft = quickBookDraft,
                            busy = quickBookBusy,
                            error = quickBookError,
                            onUpdate = onUpdateQuickBook,
                            onConfirm = onConfirmQuickBook,
                            onDismiss = onDismissQuickBook,
                        )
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
                if (visiblePrompts.isNotEmpty()) {
                    Text(
                        text = "Gợi ý nhanh",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(visiblePrompts) { prompt ->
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

                ChatMessageComposer(
                    composerState = composerState,
                    busy = busy,
                    cooldownSeconds = cooldownSeconds,
                    onSendInput = onSendInput,
                )
            }
        }
    }
}

private class ChatInputEditText(context: Context) : EditText(context) {
    var isApplyingProgrammaticUpdate: Boolean = false
    var appliedSyncVersion: Int = -1
    var onHardwareEnterSubmit: (() -> Boolean)? = null

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        val connection = super.onCreateInputConnection(outAttrs)
        outAttrs.imeOptions =
            (outAttrs.imeOptions and EditorInfo.IME_FLAG_NO_ENTER_ACTION.inv()) or
                EditorInfo.IME_ACTION_SEND or
                EditorInfo.IME_FLAG_NO_EXTRACT_UI
        return connection
    }

    fun applyProgrammaticText(target: String, targetVersion: Int) {
        if (appliedSyncVersion == targetVersion) return
        appliedSyncVersion = targetVersion
        if (text?.toString() == target) return
        isApplyingProgrammaticUpdate = true
        try {
            setText(target)
            setSelection(target.length.coerceAtMost(text?.length ?: 0))
        } finally {
            isApplyingProgrammaticUpdate = false
        }
    }

    private fun hasActiveComposingSpan(): Boolean {
        val currentText = text ?: return false
        return BaseInputConnection.getComposingSpanStart(currentText) >= 0
    }

    private fun commitCharactersAtSelection(chars: String?) {
        val textValue = chars ?: return
        val editableText = text ?: return
        val start = selectionStart.coerceIn(0, editableText.length)
        val end = selectionEnd.coerceIn(0, editableText.length)
        editableText.replace(minOf(start, end), maxOf(start, end), textValue)
    }

    @Suppress("DEPRECATION")
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (event != null &&
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = keyCode,
                isShiftPressed = event.isShiftPressed,
                isAltPressed = event.isAltPressed,
                isCtrlPressed = event.isCtrlPressed,
                hasComposingSpan = hasActiveComposingSpan(),
            )
        ) {
            if (event.repeatCount == 0) {
                onHardwareEnterSubmit?.invoke()
            }
            return true
        }
        if (event != null &&
            keyCode == KeyEvent.KEYCODE_UNKNOWN &&
            event.unicodeChar == 0 &&
            !event.characters.isNullOrEmpty()
        ) {
            commitCharactersAtSelection(event.characters)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean {
        if (event != null &&
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = keyCode,
                isShiftPressed = event.isShiftPressed,
                isAltPressed = event.isAltPressed,
                isCtrlPressed = event.isCtrlPressed,
                hasComposingSpan = hasActiveComposingSpan(),
            )
        ) {
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    @Suppress("DEPRECATION")
    override fun onKeyMultiple(keyCode: Int, repeatCount: Int, event: KeyEvent?): Boolean {
        if (event != null && !event.characters.isNullOrEmpty()) {
            if (super.onKeyMultiple(keyCode, repeatCount, event)) {
                return true
            }
            commitCharactersAtSelection(event.characters)
            return true
        }
        return super.onKeyMultiple(keyCode, repeatCount, event)
    }
}

@Composable
private fun ChatMessageComposer(
    composerState: ChatComposerState,
    busy: Boolean,
    cooldownSeconds: Int,
    onSendInput: () -> Unit,
) {
    val density = LocalDensity.current
    var focused by remember { mutableStateOf(false) }
    val currentText = composerState.text
    val canSubmit = !busy && cooldownSeconds == 0 && currentText.trim().isNotEmpty()
    val latestCanSubmit by rememberUpdatedState(canSubmit)
    val latestOnSendInput by rememberUpdatedState(onSendInput)

    val textColorArgb = SeatSenseColors.TextPrimary.toArgb()
    val hintColorArgb = SeatSenseColors.TextMuted.toArgb()
    val padHorizontalPx = remember(density) { with(density) { 14.dp.roundToPx() } }
    val padVerticalPx = remember(density) { with(density) { 11.dp.roundToPx() } }
    val minHeightPx = remember(density) { with(density) { 48.dp.roundToPx() } }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            Surface(
                color = SeatSenseColors.BgMint,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(
                    width = if (focused) 1.5.dp else 1.dp,
                    color = if (focused) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle,
                ),
                modifier = Modifier
                    .weight(1f)
                    .defaultMinSize(minHeight = 48.dp),
            ) {
                AndroidView(
                    factory = { ctx ->
                        ChatInputEditText(ctx).apply {
                            background = null
                            hint = "Hỏi Cú về phòng trống, quy định..."
                            setHintTextColor(hintColorArgb)
                            setTextColor(textColorArgb)
                            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                            gravity = Gravity.CENTER_VERTICAL or Gravity.START
                            maxLines = 3
                            isVerticalScrollBarEnabled = true
                            setHorizontallyScrolling(false)
                            isFocusable = true
                            isFocusableInTouchMode = true
                            inputType = InputType.TYPE_CLASS_TEXT or
                                InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or
                                InputType.TYPE_TEXT_FLAG_AUTO_CORRECT or
                                InputType.TYPE_TEXT_FLAG_MULTI_LINE
                            imeOptions = EditorInfo.IME_ACTION_SEND or EditorInfo.IME_FLAG_NO_EXTRACT_UI
                            filters = arrayOf(InputFilter.LengthFilter(CHAT_MAX_MESSAGE_LENGTH))
                            minimumHeight = minHeightPx
                            setPadding(padHorizontalPx, padVerticalPx, padHorizontalPx, padVerticalPx)

                            applyProgrammaticText(composerState.text, composerState.syncVersion)

                            setOnFocusChangeListener { _, hasFocus ->
                                focused = hasFocus
                            }
                            setOnEditorActionListener { _, actionId, _ ->
                                if (actionId == EditorInfo.IME_ACTION_SEND || actionId == EditorInfo.IME_ACTION_DONE) {
                                    if (latestCanSubmit) {
                                        latestOnSendInput()
                                    }
                                    true
                                } else {
                                    false
                                }
                            }
                            onHardwareEnterSubmit = {
                                if (latestCanSubmit) {
                                    latestOnSendInput()
                                    true
                                } else {
                                    false
                                }
                            }
                            addTextChangedListener(object : TextWatcher {
                                override fun beforeTextChanged(
                                    s: CharSequence?,
                                    start: Int,
                                    count: Int,
                                    after: Int,
                                ) = Unit

                                override fun onTextChanged(
                                    s: CharSequence?,
                                    start: Int,
                                    before: Int,
                                    count: Int,
                                ) = Unit

                                override fun afterTextChanged(s: Editable?) {
                                    if (!isApplyingProgrammaticUpdate) {
                                        composerState.onViewTextChanged(s?.toString().orEmpty())
                                    }
                                }
                            })
                        }
                    },
                    update = { editText ->
                        editText.applyProgrammaticText(
                            target = composerState.programmaticText,
                            targetVersion = composerState.syncVersion,
                        )
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Button(
                onClick = onSendInput,
                enabled = canSubmit,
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
                text = "Hỗ trợ tra cứu & đặt nhanh trong chat",
                color = SeatSenseColors.TextMuted,
                fontSize = 10.5.sp,
            )
            Text(
                text = "${currentText.length}/$CHAT_MAX_MESSAGE_LENGTH",
                color = SeatSenseColors.TextMuted,
                fontSize = 10.5.sp,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatQuickBookCard(
    draft: ChatQuickBookDraft,
    busy: Boolean,
    error: String?,
    onUpdate: (ChatQuickBookDraft) -> Unit,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.5.dp, SeatSenseColors.BrandTeal),
        shadowElevation = 2.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = "Phiếu đặt nhanh trong chat",
                color = SeatSenseColors.BrandTeal,
                fontSize = 13.5.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(
                text = "${draft.roomLabel} · Ngày ${draft.date} · Ca ${draft.startTime} – ${draft.endTime}",
                color = SeatSenseColors.TextPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold,
            )
            if (draft.availableShifts.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = if (draft.availableShifts.size > 1) {
                            "Chọn ca 2 giờ (${draft.availableShifts.size} ca trống):"
                        } else {
                            "Ca đặt phòng:"
                        },
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        draft.availableShifts.forEach { shiftStart ->
                            val shiftEnd = ChatSheetHelper.shiftEndTime(shiftStart)
                            val selected = draft.startTime == shiftStart
                            Surface(
                                onClick = {
                                    if (!busy) {
                                        onUpdate(draft.copy(startTime = shiftStart, endTime = shiftEnd))
                                    }
                                },
                                color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(
                                    1.dp,
                                    if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle,
                                ),
                            ) {
                                Text(
                                    text = "$shiftStart–$shiftEnd",
                                    color = if (selected) Color.White else SeatSenseColors.BrandTealDark,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                )
                            }
                        }
                    }
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Mục đích sử dụng:",
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Medium,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf(
                        "group" to "Học nhóm",
                        "research" to "Nghiên cứu",
                        "discussion" to "Thảo luận",
                    ).forEach { (code, title) ->
                        val selected = draft.purpose == code
                        Surface(
                            onClick = { if (!busy) onUpdate(draft.copy(purpose = code)) },
                            color = if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BgSoft,
                            shape = RoundedCornerShape(999.dp),
                            border = BorderStroke(
                                1.dp,
                                if (selected) SeatSenseColors.BrandTeal else SeatSenseColors.BorderSubtle,
                            ),
                        ) {
                            Text(
                                text = title,
                                color = if (selected) Color.White else SeatSenseColors.TextSecondary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            )
                        }
                    }
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Số sinh viên (6 – ${draft.maxParticipants}):",
                    color = SeatSenseColors.TextSecondary,
                    fontSize = 12.sp,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedButton(
                        onClick = {
                            if (draft.participants > 6) {
                                onUpdate(draft.copy(participants = draft.participants - 1))
                            }
                        },
                        enabled = !busy && draft.participants > 6,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Text("-", fontWeight = FontWeight.Bold)
                    }
                    Text(
                        text = draft.participants.toString(),
                        color = SeatSenseColors.BrandTeal,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    OutlinedButton(
                        onClick = {
                            if (draft.participants < draft.maxParticipants) {
                                onUpdate(draft.copy(participants = draft.participants + 1))
                            }
                        },
                        enabled = !busy && draft.participants < draft.maxParticipants,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Text("+", fontWeight = FontWeight.Bold)
                    }
                }
            }
            OutlinedTextField(
                value = draft.studentCode,
                onValueChange = { next ->
                    onUpdate(draft.copy(studentCode = StudentId.input(next)))
                },
                label = { Text("MSSV đại diện (12 chữ số)", fontSize = 11.5.sp) },
                singleLine = true,
                enabled = !busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.fillMaxWidth(),
            )
            if (!error.isNullOrBlank()) {
                Text(
                    text = error,
                    color = SeatSenseColors.ErrorRed,
                    fontSize = 11.5.sp,
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = onDismiss,
                    enabled = !busy,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Text("Đóng")
                }
                Button(
                    onClick = onConfirm,
                    enabled = !busy && StudentId.valid(draft.studentCode),
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.weight(1.4f),
                ) {
                    Text(
                        text = if (busy) "Đang đặt..." else "Xác nhận đặt phòng",
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.5.sp,
                    )
                }
            }
        }
    }
}
