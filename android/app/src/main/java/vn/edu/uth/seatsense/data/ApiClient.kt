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
)

data class RoomOccupancyStatusOverview(
    val rooms: List<RoomOccupancyStatusItem>,
    val totalRooms: Int,
    val webLoggedInCount: Int,
    val totalPeopleInRooms: Int?,
    val updatedAt: String?,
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
    val checkinAt: String? = null,
    val noShowAt: String? = null,
    val studentCode: String? = null,
    val purpose: String? = null,
    val cancellationReason: String? = null,
    val bookingKind: String = "first",
    val checkinOpenAt: String? = null,
    val checkinDeadline: String? = null,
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
)

class ApiFailure(
    val statusCode: Int,
    val code: String,
    override val message: String,
) : Exception(message) {
    /** True when the caller should clear local auth state and return to Login. */
    val requiresRelogin: Boolean
        get() = statusCode == 401 && code !in NON_SESSION_401_CODES

    private companion object {
        val NON_SESSION_401_CODES = setOf("invalid_qr_token", "checkin_token_expired", "invalid_otp")
    }
}

/**
 * Helpers for normalizing and validating the configured API base URL.
 */
object ApiConfig {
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
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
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

    suspend fun returnBookingEarly(bookingId: Int) {
        request("POST", "bookings/$bookingId/return")
    }

    suspend fun createCheckInToken(bookingId: Int): CheckInToken {
        val body = request("POST", "bookings/$bookingId/check-in-token")
        return CheckInToken(
            bookingId = body.getInt("booking_id"),
            token = body.getString("qr_token"),
            expiresAt = body.getString("expires_at"),
            validFrom = body.optString("valid_from", ""),
        )
    }

    suspend fun checkIn(bookingId: Int, qrToken: String) {
        request(
            method = "POST",
            path = "check-in",
            body = JSONObject().put("booking_id", bookingId).put("qr_token", qrToken),
        )
    }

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
                    )
                }
            }
            if (statusCode !in 200..299) {
                throw parseApiFailure(statusCode, response)
            }
            response
        }
    }

    private fun parseApiFailure(statusCode: Int, response: JSONObject): ApiFailure {
        val payload = response.optJSONObject("error") ?: response.optJSONObject("detail")
        val rawDetailList = response.optJSONArray("detail")
        val details = payload?.optJSONArray("details") ?: rawDetailList
        val code = payload?.optString("code").orEmpty().ifBlank {
            when {
                rawDetailList != null -> "validation_error"
                statusCode == 401 -> "unauthorized"
                statusCode == 422 -> "validation_error"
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
            statusCode == 409 -> serverMessage.ifBlank { "Thao tác xung đột với dữ liệu hoặc trạng thái hiện tại." }
            statusCode == 422 -> ERROR_MESSAGES.getValue("validation_error")
            else -> serverMessage.ifBlank { "Yêu cầu thất bại (HTTP $statusCode)." }
        }
        return ApiFailure(
            statusCode = statusCode,
            code = code,
            message = message,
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
            "participant_count" -> if (issue.contains("7")) {
                "Số lượng thành viên tối thiểu là 7 sinh viên."
            } else {
                "Số lượng thành viên chưa hợp lệ (tối thiểu 7, tối đa theo sức chứa phòng)."
            }
            "student_code" -> "Mã số sinh viên chỉ được gồm chữ số."
            "email" -> "Địa chỉ email không hợp lệ."
            "otp" -> "Mã OTP phải gồm 6 chữ số hợp lệ."
            "date" -> "Ngày kiểm tra lịch không hợp lệ (định dạng YYYY-MM-DD)."
            "starts_at", "ends_at" -> "Thời gian bắt đầu hoặc kết thúc chưa hợp lệ."
            "purpose" -> "Mục đích sử dụng phòng chưa hợp lệ."
            "room_id" -> "Mã phòng không hợp lệ."
            "booking_id", "qr_token" -> "Thông tin check-in QR không hợp lệ."
            else -> if (issue.isNotBlank()) "Dữ liệu nhập chưa hợp lệ ($issue)." else null
        }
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
            checkinAt = item.optionalString("checkin_at"),
            noShowAt = item.optionalString("no_show_at"),
            studentCode = item.optionalString("student_code"),
            purpose = item.optionalString("purpose"),
            cancellationReason = item.optionalString("cancellation_reason"),
            bookingKind = item.optionalString("booking_kind") ?: "first",
            checkinOpenAt = item.optionalString("checkin_open_at"),
            checkinDeadline = item.optionalString("checkin_deadline"),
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
            "participant_limit_exceeded" to "Số thành viên không hợp lệ (tối thiểu 7, tối đa theo sức chứa phòng).",
            "invalid_booking_time" to "Chỉ được đặt sáu ca cố định, mỗi ca hai giờ.",
            "booking_too_late" to "Không nhận đặt trong năm phút cuối của ca.",
            "invalid_booking_duration" to "Mỗi lượt đặt kéo dài đúng hai giờ.",
            "booking_advance_limit" to "Thời gian đặt vượt quá giới hạn đặt trước (tối đa 7 ngày).",
            "invalid_booking_date" to "Ngày đặt phòng không hợp lệ.",
            "availability_limit_exceeded" to "Khoảng thời gian kiểm tra vượt quá giới hạn cho phép.",
            "booking_cancel_window_closed" to "Đã hết hạn check-in nên không thể hủy lượt đặt.",
            "booking_not_active" to "Lượt đặt này không còn ở trạng thái hoạt động.",
            "checkin_window_not_open" to "Chưa đến khung giờ check-in của ca này.",
            "checkin_window_closed" to "Đã quá thời hạn check-in 15 phút.",
            "invalid_qr_token" to "Mã QR không hợp lệ, đã hết hạn hoặc đã được sử dụng.",
            "checkin_token_expired" to "Mã check-in đã hết hạn.",
            "checkin_already_used" to "Mã check-in đã được sử dụng.",
            "checkin_signing_unavailable" to "Dịch vụ ký mã QR check-in chưa sẵn sàng trên máy chủ.",
            "occupancy_unavailable" to "Chưa có dữ liệu chỗ trống cho phòng này.",
            "service_unavailable" to "Hệ thống máy chủ hoặc cơ sở dữ liệu tạm thời gián đoạn.",
        )
    }
}
