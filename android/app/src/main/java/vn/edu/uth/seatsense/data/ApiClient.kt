package vn.edu.uth.seatsense.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.internal.http.HttpMethod
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import vn.edu.uth.seatsense.BuildConfig
import java.net.URL
import java.net.URLEncoder
import java.time.OffsetDateTime
import java.util.concurrent.TimeUnit

data class UserProfile(
    val id: Int,
    val email: String,
    val displayName: String,
    val role: String,
    val studentCode: String? = null,
)

data class NotificationPreferences(
    val reminder: Boolean,
    val release: Boolean,
)

data class BookingNotice(
    val id: String,
    val bookingId: Int,
    val title: String,
    val message: String,
    val createdAt: String,
)

data class PersonalDashboard(
    val totalBookings: Int,
    val completed: Int,
    val noShows: Int,
    val attendanceRate: Double?,
    val upcoming: List<Booking>,
    val notifications: List<BookingNotice>,
)

data class LoginResult(
    val accessToken: String,
    val expiresAt: String,
    val user: UserProfile,
)

data class Room(
    val id: Int,
    val code: String,
    val name: String,
    val roomType: String,
    val capacity: Int,
    val campusCode: String?,
    val building: String? = null,
    val location: String? = null,
    val isActive: Boolean = true,
    val capacityConfirmed: Boolean = true,
)

data class RoomOccupancy(
    val estimatedOccupancy: Int?,
    val isStale: Boolean,
    val roomCode: String? = null,
    val cameraId: String? = null,
    val peopleCount: Int? = null,
    val trackedCount: Int? = null,
    val availableSeats: Int? = null,
    val overCapacity: Boolean? = null,
    val recordedAt: String? = null,
    val receivedAt: String? = null,
    val occupancyStatus: String? = null,
    val crowdLevel: String? = null,
    val currentCount: Int? = estimatedOccupancy,
    val dataStatus: String? = occupancyStatus,
    val sourceType: String? = null,
    val occupancyUnderflow: Boolean? = null,
)

data class CampusOccupancySummary(
    val currentCount: Int?,
    val updatedAt: String?,
    val location: String,
    val webLoggedInCount: Int,
    val activeRoomCount: Int,
    val dataStatus: String?,
)

data class RoomOccupancyStatusItem(
    val roomId: Int,
    val roomCode: String,
    val roomName: String,
    val campusCode: String?,
    val campusName: String?,
    val capacity: Int,
    val capacityConfirmed: Boolean,
    val currentCount: Int?,
    val availableSeats: Int?,
    val overCapacity: Boolean?,
    val updatedAt: String?,
    val isStale: Boolean,
    val occupancyStatus: String,
    val crowdLevel: String? = null,
    val recordedAt: String? = null,
    val dataStatus: String? = occupancyStatus,
    val roomType: String? = null,
    val countSource: String? = null,
    val bookingStatus: String? = null,
    val activeBookingEndsAt: String? = null,
)

data class RoomOccupancyHistoryPoint(
    val id: Int,
    val currentCount: Int,
    val availableSeats: Int?,
    val recordedAt: String,
    val source: String,
    val deviceStatus: String?,
    val occupancyLevel: String? = null,
    val densityRatio: Double? = null,
)

data class RoomOccupancyHistory(
    val roomId: Int,
    val roomCode: String,
    val startTime: String,
    val endTime: String,
    val records: List<RoomOccupancyHistoryPoint>,
    val limit: Int,
    val offset: Int,
    val total: Int,
    val averageCount: Double? = null,
    val averageDensityRatio: Double? = null,
)

data class RoomOccupancyStatusOverview(
    val rooms: List<RoomOccupancyStatusItem>,
    val totalRooms: Int,
    val webLoggedInCount: Int,
    val totalPeopleInRooms: Int?,
    val updatedAt: String?,
)

data class LibraryNotification(
    val id: Int,
    val bookingId: Int? = null,
    val type: String,
    val title: String,
    val message: String,
    val createdAt: String,
    val readAt: String? = null,
)

data class NotificationListResult(
    val items: List<LibraryNotification>,
    val unreadCount: Int,
)

data class Booking(
    val id: Int,
    val roomId: Int,
    val roomName: String,
    val participantCount: Int,
    val status: String,
    val startsAt: String,
    val endsAt: String,
    val roomCode: String = "",
    val campusCode: String? = null,
    val building: String? = null,
    val location: String? = null,
    val bookingKind: String = "first",
    val checkinOpenAt: String? = null,
    val checkinAt: String? = null,
    val checkinDeadline: String? = null,
    val noShowAt: String? = null,
    val studentCode: String? = null,
    val purpose: String? = null,
    val cancellationReason: String? = null,
)

data class AvailabilitySlot(
    val startsAt: String,
    val endsAt: String,
)

data class CheckInToken(
    val bookingId: Int,
    val token: String,
    val expiresAt: String,
    val validFrom: String = "",
    val fallbackCode: String? = null,
    val fallbackCodeExpiresAt: String? = null,
)

data class CheckInFallbackCode(
    val bookingId: Int,
    val fallbackCode: String,
    val expiresAt: String,
)

data class ChatHistoryItem(
    val role: String,
    val content: String,
)

data class ChatSuggestedAction(
    val type: String,
    val label: String,
    val url: String,
    val roomId: Int? = null,
    val date: String? = null,
    val startTime: String? = null,
    val durationMinutes: Int? = null,
    val participantCount: Int? = null,
    val purpose: String? = null,
    val availableShifts: List<String> = emptyList(),
)

data class ChatRoomLink(
    val roomId: Int,
    val label: String,
    val url: String,
    val dataStatus: String? = null,
    val availableSeats: Int? = null,
    val recordedAt: String? = null,
)

data class ChatResponse(
    val answer: String,
    val suggestedActions: List<ChatSuggestedAction> = emptyList(),
    val roomLinks: List<ChatRoomLink> = emptyList(),
    val warnings: List<String> = emptyList(),
    val toolsUsed: List<String> = emptyList(),
)

class ApiFailure(
    val statusCode: Int,
    val code: String,
    override val message: String,
    val retryAfterSeconds: Int? = null,
) : Exception(message) {
    /** True when the caller should clear local auth state and return to Login. */
    val requiresRelogin: Boolean
        get() = statusCode == 401 && code !in NON_SESSION_401_CODES

    private companion object {
        val NON_SESSION_401_CODES = setOf(
            "invalid_qr_token",
            "checkin_token_expired",
            "invalid_manual_code",
            "manual_code_expired",
            "invalid_otp",
        )
    }
}

data class ApiServerPreset(
    val label: String,
    val url: String,
)

/**
 * Helpers for normalizing and validating the configured API base URL.
 */
object ApiConfig {
    const val CLOUD_BASE_URL = "https://uth-seatsense-api.onrender.com/api/v1/"
    const val EMULATOR_LOCAL_BASE_URL = "http://10.0.2.2:8000/api/v1/"

    val SERVER_PRESETS = listOf(
        ApiServerPreset("Cloud (Render)", CLOUD_BASE_URL),
        ApiServerPreset("Docker máy ảo", EMULATOR_LOCAL_BASE_URL),
    )

    fun defaultBaseUrl(): String = normalizeBaseUrl(BuildConfig.API_BASE_URL)

    fun normalizeBaseUrl(rawUrl: String): String {
        val trimmed = rawUrl.trim()
        require(trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            "Địa chỉ API phải bắt đầu bằng http:// hoặc https://"
        }
        val parsed = URL(trimmed)
        require(!parsed.host.isNullOrBlank()) {
            "Địa chỉ API không hợp lệ."
        }
        return if (trimmed.endsWith("/")) trimmed else "$trimmed/"
    }
}

/**
 * Shared HTTP client communicating with the UTH-SeatSense FastAPI backend.
 * Reads the default server endpoint from [BuildConfig.API_BASE_URL] and maps
 * backend error codes to Vietnamese user-facing messages.
 */
class ApiClient(
    private val tokenStore: SessionTokenStore,
    initialBaseUrl: String = ApiConfig.defaultBaseUrl(),
) {
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var baseUrl: String = ApiConfig.normalizeBaseUrl(initialBaseUrl)

    fun currentBaseUrl(): String = baseUrl

    fun updateBaseUrl(newUrl: String) {
        baseUrl = ApiConfig.normalizeBaseUrl(newUrl)
    }

    suspend fun requestOtp(email: String) {
        request(
            method = "POST",
            path = "auth/register",
            body = JSONObject().put("email", email.trim()),
            authenticated = false,
        )
    }

    suspend fun login(email: String, otp: String): LoginResult {
        val body = request(
            method = "POST",
            path = "auth/login",
            body = JSONObject()
                .put("email", email.trim())
                .put("otp", otp.trim()),
            authenticated = false,
        )
        val user = body.getJSONObject("user")
        return LoginResult(
            accessToken = body.getString("access_token"),
            expiresAt = body.optString("expires_at"),
            user = parseUserProfile(user),
        )
    }

    suspend fun me(): UserProfile {
        return parseUserProfile(request("GET", "auth/me"))
    }

    suspend fun updateProfile(
        displayName: String,
        studentCode: String? = null,
    ): UserProfile {
        val cleanName = displayName.trim()
        val cleanCode = studentCode?.trim()?.takeIf { it.isNotEmpty() }
        val payload = JSONObject()
            .put("display_name", cleanName)
            .put("student_code", cleanCode ?: JSONObject.NULL)
        return parseUserProfile(request(method = "PATCH", path = "auth/me", body = payload))
    }

    suspend fun preferences(): NotificationPreferences {
        val body = request("GET", "auth/me/preferences")
        return NotificationPreferences(
            reminder = body.optBoolean("reminder", true),
            release = body.optBoolean("release", true),
        )
    }

    suspend fun updatePreferences(
        reminder: Boolean,
        release: Boolean,
    ): NotificationPreferences {
        val body = request(
            method = "PATCH",
            path = "auth/me/preferences",
            body = JSONObject()
                .put("reminder", reminder)
                .put("release", release),
        )
        return NotificationPreferences(
            reminder = body.optBoolean("reminder", reminder),
            release = body.optBoolean("release", release),
        )
    }

    suspend fun personalDashboard(): PersonalDashboard {
        val body = request("GET", "dashboard/me")
        val upcomingArray = body.optJSONArray("upcoming") ?: JSONArray()
        val noticesArray = body.optJSONArray("notifications") ?: JSONArray()
        val upcoming = (0 until upcomingArray.length()).map { index ->
            parseBooking(upcomingArray.getJSONObject(index))
        }
        val notices = (0 until noticesArray.length()).map { index ->
            val item = noticesArray.getJSONObject(index)
            BookingNotice(
                id = item.getString("id"),
                bookingId = item.getInt("booking_id"),
                title = item.getString("title"),
                message = item.getString("message"),
                createdAt = item.getString("created_at"),
            )
        }
        return PersonalDashboard(
            totalBookings = body.optInt("total_bookings", 0),
            completed = body.optInt("completed", 0),
            noShows = body.optInt("no_shows", 0),
            attendanceRate = body.optionalDouble("attendance_rate"),
            upcoming = upcoming,
            notifications = notices,
        )
    }

    suspend fun logout() {
        request("POST", "auth/logout")
    }

    suspend fun rooms(
        campusCode: String? = null,
        roomType: String? = null,
        limit: Int = 100,
    ): List<Room> {
        val allRooms = mutableListOf<Room>()
        var offset = 0
        while (true) {
            val params = buildList {
                add("limit=$limit")
                if (offset > 0) add("offset=$offset")
                if (!campusCode.isNullOrBlank()) {
                    add("campus_code=${URLEncoder.encode(campusCode.trim(), "UTF-8")}")
                }
                if (!roomType.isNullOrBlank()) {
                    add("room_type=${URLEncoder.encode(roomType.trim(), "UTF-8")}")
                }
            }
            val page = request("GET", "rooms?${params.joinToString("&")}")
            val items = page.getJSONArray("items")
            for (index in 0 until items.length()) {
                allRooms += parseRoom(items.getJSONObject(index))
            }
            val total = page.optInt("total", -1)
            if (items.length() == 0 || total <= 0 || allRooms.size >= total) break
            offset += items.length()
        }
        return allRooms
    }

    suspend fun room(roomId: Int): Room {
        return parseRoom(request("GET", "rooms/$roomId"))
    }

    suspend fun currentOccupancy(campus: String? = null): CampusOccupancySummary {
        val query = if (!campus.isNullOrBlank()) {
            "?campus=${URLEncoder.encode(campus.trim(), "UTF-8")}"
        } else {
            ""
        }
        val body = request("GET", "occupancy/current$query")
        return CampusOccupancySummary(
            currentCount = body.optionalInt("current_count"),
            updatedAt = body.optionalString("updated_at"),
            location = body.optString("location", "Thư viện UTH"),
            webLoggedInCount = body.optInt("web_logged_in_count", 0),
            activeRoomCount = body.optInt("active_room_count", 0),
            dataStatus = body.optionalString("data_status"),
        )
    }

    suspend fun roomOccupancyStatuses(campus: String? = null): RoomOccupancyStatusOverview {
        val query = if (!campus.isNullOrBlank()) {
            "?campus=${URLEncoder.encode(campus.trim(), "UTF-8")}"
        } else {
            ""
        }
        val body = request("GET", "occupancy/rooms/status$query")
        val items = body.getJSONArray("rooms")
        val rooms = (0 until items.length()).map { index ->
            val item = items.getJSONObject(index)
            val currentCount = item.optionalInt("current_count")
            val isStale = item.optBoolean("is_stale", false)
            val resolvedStatus = item.optionalString("data_status")
                ?: item.optionalString("occupancy_status")
                ?: when {
                    isStale -> "stale"
                    currentCount != null -> "fresh"
                    else -> "insufficient"
                }
            RoomOccupancyStatusItem(
                roomId = item.getInt("room_id"),
                roomCode = item.getString("room_code"),
                roomName = item.getString("room_name"),
                campusCode = item.optionalString("campus_code"),
                campusName = item.optionalString("campus_name"),
                capacity = item.getInt("capacity"),
                capacityConfirmed = item.optBoolean("capacity_confirmed", true),
                currentCount = currentCount,
                availableSeats = item.optionalInt("available_seats"),
                overCapacity = item.optionalBoolean("over_capacity")
                    ?: item.optionalBoolean("is_over_capacity"),
                updatedAt = item.optionalString("updated_at"),
                isStale = isStale,
                occupancyStatus = resolvedStatus,
                crowdLevel = item.optionalString("crowd_level")
                    ?: item.optionalString("density_level"),
                recordedAt = item.optionalString("recorded_at"),
                dataStatus = resolvedStatus,
                roomType = item.optionalString("room_type"),
                countSource = item.optionalString("count_source"),
                bookingStatus = item.optionalString("booking_status"),
                activeBookingEndsAt = item.optionalString("active_booking_ends_at"),
            )
        }
        return RoomOccupancyStatusOverview(
            rooms = rooms,
            totalRooms = body.optInt("total_rooms", rooms.size),
            webLoggedInCount = body.optInt("web_logged_in_count", 0),
            totalPeopleInRooms = body.optionalInt("total_people_in_rooms"),
            updatedAt = body.optionalString("updated_at"),
        )
    }

    suspend fun occupancy(roomId: Int): RoomOccupancy {
        val body = request("GET", "occupancy/rooms/$roomId/latest")
        val count = body.optionalInt("current_count")
            ?: body.optionalInt("estimated_occupancy")
            ?: body.optionalInt("people_count")
            ?: body.optionalInt("tracked_count")
        val legacyIsStale = body.optBoolean("is_stale", false)
        val deviceStatus = body.optionalString("device_status")
        val resolvedStatus = body.optionalString("data_status")
            ?: body.optionalString("occupancy_status")
            ?: when {
                deviceStatus == "offline" || deviceStatus == "error" -> "offline"
                count == null -> "insufficient"
                legacyIsStale -> "stale"
                else -> "fresh"
            }
        return RoomOccupancy(
            estimatedOccupancy = count,
            isStale = legacyIsStale,
            roomCode = body.optionalString("room_code"),
            cameraId = body.optionalString("camera_id"),
            peopleCount = body.optionalInt("people_count"),
            trackedCount = body.optionalInt("tracked_count"),
            availableSeats = body.optionalInt("available_seats"),
            overCapacity = body.optionalBoolean("over_capacity")
                ?: body.optionalBoolean("is_over_capacity"),
            recordedAt = body.optionalString("recorded_at"),
            receivedAt = body.optionalString("received_at"),
            occupancyStatus = resolvedStatus,
            crowdLevel = body.optionalString("crowd_level")
                ?: body.optionalString("density_level"),
            currentCount = count,
            dataStatus = resolvedStatus,
            sourceType = body.optionalString("source_type"),
            occupancyUnderflow = body.optionalBoolean("occupancy_underflow"),
        )
    }

    suspend fun roomOccupancyHistory(
        roomId: Int,
        startTime: String,
        endTime: String,
        interval: Int = 15,
        limit: Int = 100,
        offset: Int = 0,
    ): RoomOccupancyHistory {
        val encodedStart = URLEncoder.encode(startTime, Charsets.UTF_8.name())
        val encodedEnd = URLEncoder.encode(endTime, Charsets.UTF_8.name())
        val body = request(
            "GET",
            "rooms/$roomId/occupancy/history?start_time=$encodedStart&end_time=$encodedEnd&interval=$interval&limit=$limit&offset=$offset",
        )
        val items = body.optJSONArray("records") ?: JSONArray()
        val records = (0 until items.length()).map { index ->
            val item = items.getJSONObject(index)
            RoomOccupancyHistoryPoint(
                id = item.getInt("id"),
                currentCount = item.getInt("current_count"),
                availableSeats = item.optionalInt("available_seats"),
                recordedAt = item.getString("recorded_at"),
                source = item.getString("source"),
                deviceStatus = item.optionalString("device_status"),
                occupancyLevel = item.optionalString("occupancy_level"),
                densityRatio = item.optionalDouble("density_ratio"),
            )
        }
        return RoomOccupancyHistory(
            roomId = body.getInt("room_id"),
            roomCode = body.getString("room_code"),
            startTime = body.getString("start_time"),
            endTime = body.getString("end_time"),
            records = records,
            limit = body.optInt("limit", limit),
            offset = body.optInt("offset", offset),
            total = body.optInt("total", records.size),
            averageCount = body.optionalDouble("average_count"),
            averageDensityRatio = body.optionalDouble("average_density_ratio"),
        )
    }

    suspend fun bookings(limit: Int = 100): List<Booking> {
        val allBookings = mutableListOf<Booking>()
        var offset = 0
        while (true) {
            val query = if (offset > 0) "bookings?limit=$limit&offset=$offset" else "bookings?limit=$limit"
            val page = request("GET", query)
            val items = page.getJSONArray("items")
            for (index in 0 until items.length()) {
                allBookings += parseBooking(items.getJSONObject(index))
            }
            val total = page.optInt("total", -1)
            if (items.length() == 0 || total <= 0 || allBookings.size >= total) break
            offset += items.length()
        }
        return allBookings
    }

    suspend fun bookingAvailability(roomId: Int, date: String): List<AvailabilitySlot> {
        val encodedDate = URLEncoder.encode(date, Charsets.UTF_8.name())
        val slots = request("GET", "bookings/availability?room_id=$roomId&date=$encodedDate")
            .getJSONArray("slots")
        return (0 until slots.length()).map { index ->
            val obj = slots.getJSONObject(index)
            AvailabilitySlot(
                startsAt = obj.getString("starts_at"),
                endsAt = obj.getString("ends_at"),
            )
        }
    }

    /**
     * Fetches occupied intervals (with server 15-minute gap buffer) for a topic room on a UTC date.
     */
    suspend fun availability(roomId: Int, date: String): List<AvailabilitySlot> {
        val encodedDate = URLEncoder.encode(date, Charsets.UTF_8.name())
        val busy = request("GET", "rooms/$roomId/availability?date=$encodedDate", authenticated = false)
            .getJSONArray("busy_slots")
        return (0 until busy.length()).map { index ->
            val obj = busy.getJSONObject(index)
            AvailabilitySlot(
                startsAt = obj.getString("starts_at"),
                endsAt = obj.getString("ends_at"),
            )
        }
    }

    /** Backwards-compatible alias for [availability]. */
    suspend fun roomAvailability(roomId: Int, date: String): List<AvailabilitySlot> =
        availability(roomId, date)

    suspend fun createBooking(
        roomId: Int,
        startsAt: OffsetDateTime,
        endsAt: OffsetDateTime,
        participantCount: Int,
        studentCode: String? = null,
        purpose: String? = null,
    ): Booking {
        val payload = JSONObject()
            .put("room_id", roomId)
            .put("starts_at", startsAt.toString())
            .put("ends_at", endsAt.toString())
            .put("participant_count", participantCount)
        if (!studentCode.isNullOrBlank()) {
            payload.put("student_code", studentCode.trim())
        }
        if (!purpose.isNullOrBlank()) {
            payload.put("purpose", purpose.trim())
        }
        val body = request(
            method = "POST",
            path = "bookings",
            body = payload,
        )
        return parseBooking(body)
    }

    suspend fun cancelBooking(bookingId: Int) {
        request("DELETE", "bookings/$bookingId")
    }

    suspend fun returnBookingEarly(bookingId: Int): Booking {
        val body = request("POST", "bookings/$bookingId/return")
        return parseBooking(body)
    }

    suspend fun notifications(): NotificationListResult {
        val body = request("GET", "notifications")
        val itemsArray = body.optJSONArray("items") ?: JSONArray()
        val items = (0 until itemsArray.length()).map { index ->
            parseNotification(itemsArray.getJSONObject(index))
        }
        return NotificationListResult(
            items = items,
            unreadCount = body.optInt("unread_count", items.count { it.readAt == null }),
        )
    }

    suspend fun markNotificationRead(notificationId: Int): LibraryNotification {
        return parseNotification(request("POST", "notifications/$notificationId/read"))
    }

    suspend fun createCheckInToken(bookingId: Int): CheckInToken {
        val body = request("POST", "bookings/$bookingId/check-in-token")
        return CheckInToken(
            bookingId = body.getInt("booking_id"),
            token = body.getString("qr_token"),
            expiresAt = body.getString("expires_at"),
            validFrom = body.optString("valid_from", ""),
            fallbackCode = body.optionalString("fallback_code"),
            fallbackCodeExpiresAt = body.optionalString("fallback_code_expires_at"),
        )
    }

    suspend fun createCheckInFallbackCode(bookingId: Int): CheckInFallbackCode {
        val body = request("POST", "bookings/$bookingId/check-in-code")
        return CheckInFallbackCode(
            bookingId = body.getInt("booking_id"),
            fallbackCode = body.getString("fallback_code"),
            expiresAt = body.getString("expires_at"),
        )
    }

    suspend fun checkIn(bookingId: Int, qrToken: String) {
        request(
            method = "POST",
            path = "check-in",
            body = JSONObject().put("booking_id", bookingId).put("qr_token", qrToken),
        )
    }

    /**
     * Sends a student/librarian question and capped conversation history to `POST /api/v1/chat`.
     */
    suspend fun sendChat(
        message: String,
        history: List<ChatHistoryItem> = emptyList(),
    ): ChatResponse {
        val trimmedMessage = message.trim()
        if (trimmedMessage.isEmpty()) {
            throw ApiFailure(422, "validation_error", "Vui lòng nhập câu hỏi trước khi gửi.")
        }
        if (trimmedMessage.length > CHAT_MESSAGE_MAX_LENGTH) {
            throw ApiFailure(
                422,
                "validation_error",
                "Câu hỏi tối đa $CHAT_MESSAGE_MAX_LENGTH ký tự.",
            )
        }
        val historyArray = JSONArray()
        for (item in sanitizeChatHistory(history)) {
            historyArray.put(
                JSONObject()
                    .put("role", item.role)
                    .put("content", item.content),
            )
        }
        val body = request(
            method = "POST",
            path = "chat",
            body = JSONObject()
                .put("message", trimmedMessage)
                .put("history", historyArray),
        )
        return parseChatResponse(body)
    }

    internal fun sanitizeChatHistory(history: List<ChatHistoryItem>): List<ChatHistoryItem> =
        history.mapNotNull { item ->
            val role = item.role.trim().lowercase()
            val content = item.content.trim()
            if (role !in VALID_CHAT_ROLES || content.isEmpty()) {
                null
            } else {
                ChatHistoryItem(role = role, content = content.take(CHAT_HISTORY_MAX_LENGTH))
            }
        }.takeLast(CHAT_HISTORY_LIMIT)

    private suspend fun request(
        method: String,
        path: String,
        body: JSONObject? = null,
        authenticated: Boolean = true,
    ): JSONObject = withContext(Dispatchers.IO) {
        val targetUrl = "${baseUrl.trimEnd('/')}/${path.trimStart('/')}"
        val builder = Request.Builder()
            .url(targetUrl)
            .header("Accept", "application/json")
        if (authenticated) {
            val token = tokenStore.read()
                ?: throw ApiFailure(401, "unauthorized", ERROR_MESSAGES.getValue("unauthorized"))
            builder.header("Authorization", "Bearer $token")
        }
        val requestBody = when {
            body != null -> body.toString().toRequestBody(JSON_MEDIA_TYPE)
            HttpMethod.requiresRequestBody(method) -> ByteArray(0).toRequestBody(null)
            else -> null
        }
        builder.method(method, requestBody)
        httpClient.newCall(builder.build()).execute().use { httpResponse ->
            val statusCode = httpResponse.code
            val retryAfterSeconds = httpResponse.header("Retry-After")
                ?.trim()
                ?.toIntOrNull()
                ?.takeIf { it > 0 }
            val responseText = httpResponse.body?.string().orEmpty()
            val response = if (responseText.isBlank()) {
                JSONObject()
            } else {
                try {
                    JSONObject(responseText)
                } catch (_: JSONException) {
                    throw ApiFailure(
                        statusCode,
                        "invalid_response",
                        "Máy chủ trả về dữ liệu JSON không hợp lệ.",
                        retryAfterSeconds = retryAfterSeconds,
                    )
                }
            }
            if (statusCode !in 200..299) {
                throw parseApiFailure(statusCode, response, retryAfterSeconds)
            }
            response
        }
    }

    private fun parseApiFailure(
        statusCode: Int,
        response: JSONObject,
        retryAfterSeconds: Int? = null,
    ): ApiFailure {
        val payload = response.optJSONObject("error") ?: response.optJSONObject("detail")
        val rawDetailList = response.optJSONArray("detail")
        val details = payload?.optJSONArray("details") ?: rawDetailList
        val code = payload?.optString("code").orEmpty().ifBlank {
            when {
                rawDetailList != null -> "validation_error"
                statusCode == 401 -> "unauthorized"
                statusCode == 422 -> "validation_error"
                statusCode == 429 -> "chat_rate_limit_exceeded"
                statusCode == 503 -> "service_unavailable"
                statusCode == 504 -> "chat_timeout"
                else -> "request_failed"
            }
        }
        val serverMessage = payload?.optString("message").orEmpty()
        val detailMessage = formatValidationDetails(details)
        val message = when {
            code == "validation_error" && detailMessage != null -> detailMessage
            ERROR_MESSAGES.containsKey(code) -> ERROR_MESSAGES.getValue(code)
            detailMessage != null && statusCode == 422 -> detailMessage
            statusCode == 401 -> ERROR_MESSAGES.getValue("unauthorized")
            statusCode == 429 -> ERROR_MESSAGES.getValue("chat_rate_limit_exceeded")
            statusCode == 503 -> serverMessage.ifBlank { "Dịch vụ tạm thời không khả dụng. Vui lòng thử lại sau." }
            statusCode == 504 -> ERROR_MESSAGES.getValue("chat_timeout")
            statusCode == 409 -> serverMessage.ifBlank { "Thao tác xung đột với dữ liệu hoặc trạng thái hiện tại." }
            statusCode == 422 -> ERROR_MESSAGES.getValue("validation_error")
            else -> serverMessage.ifBlank { "Yêu cầu thất bại (HTTP $statusCode)." }
        }
        return ApiFailure(
            statusCode = statusCode,
            code = code,
            message = message,
            retryAfterSeconds = retryAfterSeconds,
        )
    }

    private fun formatValidationDetails(details: JSONArray?): String? {
        if (details == null || details.length() == 0) return null
        val first = details.optJSONObject(0) ?: return null
        val rawField = first.optionalString("field")
            ?: first.optJSONArray("loc")?.let { loc ->
                (0 until loc.length()).mapNotNull { idx ->
                    loc.opt(idx)?.toString()?.takeIf { it != "body" && it != "query" && it != "path" }
                }.joinToString(".")
            }.orEmpty()
        val issue = first.optionalString("issue") ?: first.optionalString("msg").orEmpty()
        val normalizedField = rawField.substringAfterLast('.').lowercase()
        return when (normalizedField) {
            "participant_count" -> when {
                issue.contains("6") -> "Số lượng thành viên tối thiểu là 6 sinh viên."
                issue.contains("7") -> "Số lượng thành viên tối thiểu là 7 sinh viên."
                else -> "Số lượng thành viên chưa hợp lệ (tối thiểu 6, tối đa theo sức chứa phòng)."
            }
            "student_code" -> "Mã số sinh viên chỉ được gồm chữ số."
            "email" -> "Địa chỉ email không hợp lệ."
            "otp" -> "Mã OTP phải gồm 6 chữ số hợp lệ."
            "date" -> "Ngày kiểm tra lịch không hợp lệ (định dạng YYYY-MM-DD)."
            "starts_at", "ends_at" -> "Thời gian bắt đầu hoặc kết thúc chưa hợp lệ."
            "purpose" -> "Mục đích sử dụng phòng chưa hợp lệ."
            "room_id" -> "Mã phòng không hợp lệ."
            "booking_id", "qr_token" -> "Thông tin check-in QR không hợp lệ."
            "message" -> "Câu hỏi không được để trống và tối đa $CHAT_MESSAGE_MAX_LENGTH ký tự."
            "history" -> "Lịch sử hội thoại chưa hợp lệ."
            else -> if (issue.isNotBlank()) "Dữ liệu nhập chưa hợp lệ ($issue)." else null
        }
    }

    private fun parseChatResponse(body: JSONObject): ChatResponse {
        val answer = body.optString("answer").trim()
        if (answer.isEmpty()) {
            throw ApiFailure(
                502,
                "chat_llm_invalid_response",
                ERROR_MESSAGES.getValue("chat_llm_invalid_response"),
            )
        }
        val actionsArray = body.optJSONArray("suggested_actions")
        val suggestedActions = if (actionsArray != null) {
            (0 until actionsArray.length()).mapNotNull { index ->
                val item = actionsArray.optJSONObject(index) ?: return@mapNotNull null
                val type = item.optionalString("type") ?: return@mapNotNull null
                val label = item.optionalString("label") ?: return@mapNotNull null
                val url = item.optString("url", "")
                val shiftsArray = item.optJSONArray("available_shifts")
                val availableShifts = if (shiftsArray != null) {
                    (0 until shiftsArray.length()).mapNotNull { idx ->
                        shiftsArray.optString(idx, "").trim().takeIf(String::isNotEmpty)
                    }
                } else {
                    emptyList()
                }
                ChatSuggestedAction(
                    type = type,
                    label = label,
                    url = url,
                    roomId = item.optionalInt("room_id"),
                    date = item.optionalString("date"),
                    startTime = item.optionalString("start_time"),
                    durationMinutes = item.optionalInt("duration_minutes"),
                    participantCount = item.optionalInt("participant_count"),
                    purpose = item.optionalString("purpose"),
                    availableShifts = availableShifts,
                )
            }
        } else {
            emptyList()
        }
        val roomLinksArray = body.optJSONArray("room_links")
        val roomLinks = if (roomLinksArray != null) {
            (0 until roomLinksArray.length()).mapNotNull { index ->
                val item = roomLinksArray.optJSONObject(index) ?: return@mapNotNull null
                val roomId = item.optionalInt("room_id") ?: return@mapNotNull null
                val label = item.optionalString("label") ?: return@mapNotNull null
                ChatRoomLink(
                    roomId = roomId,
                    label = label,
                    url = item.optString("url", ""),
                    dataStatus = item.optionalString("data_status"),
                    availableSeats = item.optionalInt("available_seats"),
                    recordedAt = item.optionalString("recorded_at"),
                )
            }
        } else {
            emptyList()
        }
        val warningsArray = body.optJSONArray("warnings")
        val warnings = if (warningsArray != null) {
            (0 until warningsArray.length()).mapNotNull { index ->
                warningsArray.optString(index).trim().takeIf { it.isNotEmpty() }
            }
        } else {
            emptyList()
        }
        val toolsArray = body.optJSONArray("tools_used")
        val toolsUsed = if (toolsArray != null) {
            (0 until toolsArray.length()).mapNotNull { index ->
                toolsArray.optString(index).trim().takeIf { it.isNotEmpty() }
            }
        } else {
            emptyList()
        }
        return ChatResponse(
            answer = answer,
            suggestedActions = suggestedActions,
            roomLinks = roomLinks,
            warnings = warnings,
            toolsUsed = toolsUsed,
        )
    }

    private fun parseUserProfile(item: JSONObject): UserProfile = UserProfile(
        id = item.getInt("id"),
        email = item.getString("email"),
        displayName = item.getString("display_name"),
        role = item.getString("role"),
        studentCode = item.optionalString("student_code"),
    )

    private fun parseRoom(item: JSONObject): Room = Room(
        id = item.getInt("id"),
        code = item.getString("code"),
        name = item.getString("name"),
        roomType = item.getString("room_type"),
        capacity = item.getInt("capacity"),
        campusCode = item.optionalString("campus_code"),
        building = item.optionalString("building"),
        location = item.optionalString("location"),
        isActive = item.optBoolean("is_active", true),
        capacityConfirmed = item.optBoolean("capacity_confirmed", true),
    )

    private fun parseNotification(item: JSONObject): LibraryNotification = LibraryNotification(
        id = item.getInt("id"),
        bookingId = item.optionalInt("booking_id"),
        type = item.optString("type", "info"),
        title = item.getString("title"),
        message = item.getString("message"),
        createdAt = item.getString("created_at"),
        readAt = item.optionalString("read_at"),
    )

    private fun parseBooking(item: JSONObject): Booking {
        val room = item.getJSONObject("room")
        return Booking(
            id = item.getInt("id"),
            roomId = item.getInt("room_id"),
            roomName = room.getString("name"),
            participantCount = item.optionalInt("participant_count") ?: 1,
            status = item.getString("status"),
            startsAt = item.getString("starts_at"),
            endsAt = item.getString("ends_at"),
            roomCode = room.optString("code", ""),
            campusCode = room.optionalString("campus_code"),
            building = room.optionalString("building"),
            location = room.optionalString("location"),
            bookingKind = item.optString("booking_kind", "first"),
            checkinOpenAt = item.optionalString("checkin_open_at"),
            checkinAt = item.optionalString("checkin_at"),
            checkinDeadline = item.optionalString("checkin_deadline"),
            noShowAt = item.optionalString("no_show_at"),
            studentCode = item.optionalString("student_code"),
            purpose = item.optionalString("purpose"),
            cancellationReason = item.optionalString("cancellation_reason"),
        )
    }

    private fun JSONObject.optionalString(key: String): String? =
        if (isNull(key)) null else optString(key).takeIf(String::isNotBlank)

    private fun JSONObject.optionalInt(key: String): Int? =
        if (isNull(key)) null else optInt(key)

    private fun JSONObject.optionalDouble(key: String): Double? =
        if (isNull(key)) null else optDouble(key).takeIf { !it.isNaN() }

    private fun JSONObject.optionalBoolean(key: String): Boolean? =
        if (isNull(key)) null else optBoolean(key)

    private companion object {
        const val CHAT_MESSAGE_MAX_LENGTH = 500
        const val CHAT_HISTORY_MAX_LENGTH = 4000
        const val CHAT_HISTORY_LIMIT = 10
        val VALID_CHAT_ROLES = setOf("user", "assistant")
        val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
        val ERROR_MESSAGES = mapOf(
            "email_not_allowed" to "Email này chưa nằm trong danh sách được phép.",
            "otp_resend_too_soon" to "Vui lòng đợi trước khi yêu cầu mã OTP mới.",
            "invalid_otp" to "Thông tin xác thực không hợp lệ hoặc mã OTP đã hết hạn. Vui lòng kiểm tra lại email hoặc thử gửi lại mã mới.",
            "email_auth_unavailable" to "Đăng nhập OTP chưa được cấu hình trên máy chủ.",
            "otp_delivery_failed" to "Không gửi được email OTP. Vui lòng thử lại sau.",
            "account_inactive" to "Tài khoản hiện không hoạt động.",
            "unauthorized" to "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
            "forbidden" to "Bạn không có quyền thực hiện thao tác này.",
            "validation_error" to "Dữ liệu nhập chưa hợp lệ. Vui lòng kiểm tra lại.",
            "room_not_found" to "Phòng không tồn tại hoặc đang ngừng hoạt động.",
            "occupancy_not_found" to "Chưa có dữ liệu chỗ trống cho phòng này.",
            "booking_not_found" to "Không tìm thấy lượt đặt phòng.",
            "booking_conflict" to "Phòng đã có lượt đặt trùng thời gian này.",
            "daily_limit_exceeded" to "Bạn đã đạt giới hạn đặt phòng trong ngày.",
            "room_not_bookable" to "Không thể đặt loại không gian này.",
            "participant_limit_exceeded" to "Số thành viên không hợp lệ (tối thiểu 6, tối đa theo sức chứa phòng).",
            "invalid_booking_time" to "Vui lòng chọn một trong 6 ca cố định 2 giờ còn hiệu lực (07:30 – 19:30).",
            "booking_too_late" to "Ca này chỉ còn dưới 5 phút nên đã đóng nhận đặt.",
            "invalid_booking_duration" to "Mỗi ca đặt phòng cố định kéo dài 2 giờ.",
            "booking_advance_limit" to "Thời gian đặt vượt quá giới hạn đặt trước (tối đa 7 ngày).",
            "invalid_booking_date" to "Ngày đặt phòng không hợp lệ.",
            "availability_limit_exceeded" to "Khoảng thời gian kiểm tra vượt quá giới hạn cho phép.",
            "booking_cancel_window_closed" to "Đã qua hạn check-in; không thể hủy lượt đặt trực tuyến.",
            "booking_not_active" to "Lượt đặt này không còn ở trạng thái hoạt động.",
            "booking_not_checked_in" to "Chỉ lượt đặt đã check-in mới có thể trả phòng sớm.",
            "checkin_window_not_open" to "Chưa đến khung giờ check-in (mở từ 15 phút trước ca đặt trước).",
            "checkin_window_closed" to "Đã quá hạn check-in cho lượt đặt này.",
            "invalid_qr_token" to "Mã QR không hợp lệ, đã hết hạn hoặc đã được sử dụng.",
            "checkin_token_expired" to "Mã check-in đã hết hạn.",
            "checkin_token_not_available" to "Vui lòng bấm \"Cấp mã QR\" mới trước khi tạo mã dự phòng.",
            "checkin_already_used" to "Mã check-in đã được sử dụng.",
            "checkin_signing_unavailable" to "Dịch vụ ký mã QR check-in chưa sẵn sàng trên máy chủ.",
            "invalid_manual_code" to "Mã dự phòng check-in không hợp lệ.",
            "manual_code_expired" to "Mã dự phòng đã hết hạn. Vui lòng tạo mã mới.",
            "manual_code_locked" to "Nhập sai mã dự phòng quá số lần cho phép. Vui lòng thử lại sau vài phút.",
            "occupancy_unavailable" to "Chưa có dữ liệu chỗ trống cho phòng này.",
            "chat_disabled" to "Trợ lý AI hiện chưa được bật trên máy chủ.",
            "chat_unavailable" to "Trợ lý AI hiện chưa sẵn sàng. Vui lòng thử lại sau.",
            "chat_llm_unavailable" to "Dịch vụ trợ lý AI tạm thời gián đoạn. Vui lòng thử lại sau.",
            "chat_context_unavailable" to "Dữ liệu hướng dẫn của trợ lý AI hiện chưa sẵn sàng trên máy chủ.",
            "chat_data_unavailable" to "Chưa thể tra cứu dữ liệu thư viện. Bạn có thể hỏi tại quầy thủ thư để biết thêm chi tiết.",
            "chat_llm_invalid_response" to "Trợ lý AI trả về dữ liệu không hợp lệ.",
            "chat_tool_limit" to "Trợ lý AI xử lý quá giới hạn truy vấn. Vui lòng thử lại.",
            "chat_timeout" to "Trợ lý AI phản hồi quá thời gian. Vui lòng thử lại.",
            "chat_rate_limit_exceeded" to "Bạn gửi quá nhiều câu hỏi. Vui lòng đợi một phút rồi thử lại.",
            "service_unavailable" to "Hệ thống máy chủ hoặc cơ sở dữ liệu tạm thời gián đoạn.",
        )
    }
}
