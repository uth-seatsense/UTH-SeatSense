package vn.edu.uth.seatsense.data

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

private data class TestHttpRequest(
    val method: String,
    val path: String,
    val headers: Map<String, String>,
    val body: String,
    val query: String = "",
) {
    fun header(name: String): String? = headers[name.lowercase()]
}

private data class TestHttpResponse(
    val statusCode: Int,
    val body: ByteArray,
    val headers: Map<String, String> = emptyMap(),
)

private class LocalHttpTestServer {
    private val serverSocket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    private val running = AtomicBoolean(true)
    private val routes = ConcurrentHashMap<String, (TestHttpRequest) -> TestHttpResponse>()
    private var acceptThread: Thread? = null

    val port: Int
        get() = serverSocket.localPort

    fun start() {
        acceptThread = thread(isDaemon = true, name = "ApiClientTestHttpServer") {
            while (running.get()) {
                try {
                    val client = serverSocket.accept()
                    thread(isDaemon = true) { handleClient(client) }
                } catch (_: SocketException) {
                    break
                }
            }
        }
    }

    fun stop() {
        running.set(false)
        runCatching { serverSocket.close() }
        acceptThread?.join(1_000)
    }

    fun route(path: String, handler: (TestHttpRequest) -> TestHttpResponse) {
        routes[path] = handler
    }

    private fun handleClient(socket: Socket) {
        socket.use { client ->
            val input = BufferedInputStream(client.getInputStream())
            val rawHeader = readHeaderBytes(input) ?: return
            val headerLines = rawHeader.toString(Charsets.US_ASCII).split("\r\n")
            val requestLineParts = headerLines.firstOrNull().orEmpty().split(" ")
            val method = requestLineParts.getOrElse(0) { "GET" }
            val fullTarget = requestLineParts.getOrElse(1) { "/" }
            val path = fullTarget.substringBefore('?')
            val query = fullTarget.substringAfter('?', "")

            val headers = mutableMapOf<String, String>()
            for (line in headerLines.drop(1)) {
                val colonIndex = line.indexOf(':')
                if (colonIndex > 0) {
                    val key = line.substring(0, colonIndex).trim().lowercase()
                    val value = line.substring(colonIndex + 1).trim()
                    headers[key] = value
                }
            }

            val contentLength = headers["content-length"]?.toIntOrNull() ?: 0
            val bodyBytes = if (contentLength > 0) readExactBytes(input, contentLength) else ByteArray(0)
            val request = TestHttpRequest(
                method = method,
                path = path,
                headers = headers,
                body = bodyBytes.toString(Charsets.UTF_8),
                query = query,
            )

            val response = routes[path]?.invoke(request)
                ?: TestHttpResponse(404, """{"error":{"code":"not_found"}}""".toByteArray(Charsets.UTF_8))

            val statusText = when (response.statusCode) {
                200 -> "OK"
                201 -> "Created"
                202 -> "Accepted"
                204 -> "No Content"
                401 -> "Unauthorized"
                404 -> "Not Found"
                409 -> "Conflict"
                413 -> "Payload Too Large"
                422 -> "Unprocessable Entity"
                429 -> "Too Many Requests"
                503 -> "Service Unavailable"
                504 -> "Gateway Timeout"
                else -> "OK"
            }
            val headerBlock = buildString {
                append("HTTP/1.1 ").append(response.statusCode).append(' ').append(statusText).append("\r\n")
                append("Content-Type: application/json; charset=utf-8\r\n")
                append("Content-Length: ").append(response.body.size).append("\r\n")
                for ((name, value) in response.headers) {
                    append(name).append(": ").append(value).append("\r\n")
                }
                append("Connection: close\r\n\r\n")
            }
            val output = client.getOutputStream()
            output.write(headerBlock.toByteArray(Charsets.US_ASCII))
            output.write(response.body)
            output.flush()
        }
    }

    private fun readHeaderBytes(input: BufferedInputStream): ByteArray? {
        val buffer = ByteArrayOutputStream()
        var matched = 0
        while (true) {
            val next = input.read()
            if (next == -1) return if (buffer.size() == 0) null else buffer.toByteArray()
            buffer.write(next)
            matched = when {
                (matched == 0 || matched == 2) && next == '\r'.code -> matched + 1
                matched == 1 && next == '\n'.code -> 2
                matched == 3 && next == '\n'.code -> return buffer.toByteArray()
                next == '\r'.code -> 1
                else -> 0
            }
        }
    }

    private fun readExactBytes(input: BufferedInputStream, length: Int): ByteArray {
        val result = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val read = input.read(result, offset, length - offset)
            if (read == -1) throw EOFException("Unexpected end of request body")
            offset += read
        }
        return result
    }
}

class ApiClientTest {
    private lateinit var server: LocalHttpTestServer
    private lateinit var baseUrl: String

    @Before
    fun setUp() {
        server = LocalHttpTestServer()
        server.start()
        baseUrl = "http://127.0.0.1:${server.port}/api/v1/"
    }

    @After
    fun tearDown() {
        server.stop()
    }

    @Test
    fun normalizeBaseUrl_addsTrailingSlashAndRejectsInvalidScheme() {
        assertEquals(
            "http://10.0.2.2:8000/api/v1/",
            ApiConfig.normalizeBaseUrl("http://10.0.2.2:8000/api/v1"),
        )
        try {
            ApiConfig.normalizeBaseUrl("ftp://example.com")
            fail("Expected invalid scheme to fail")
        } catch (_: IllegalArgumentException) {
            // expected
        }
    }

    @Test
    fun requestOtp_andLogin_workAgainstSharedAuthEndpoints() = runBlocking {
        var registerEmail: String? = null
        var registerAuthHeader: String? = null
        server.route("/api/v1/auth/register") { req ->
            registerAuthHeader = req.header("Authorization")
            val body = JSONObject(req.body)
            registerEmail = body.getString("email")
            TestHttpResponse(202, """{"status":"otp_sent"}""".toByteArray(Charsets.UTF_8))
        }
        server.route("/api/v1/auth/login") {
            val payload = """
                {
                  "access_token": "tok_test_123",
                  "token_type": "bearer",
                  "expires_at": "2026-11-28T05:00:00Z",
                  "user": {
                    "id": 7,
                    "email": "2151050123@ut.edu.vn",
                    "display_name": "Minh Anh",
                    "role": "student"
                  }
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }

        val store = InMemoryTokenStore()
        val client = ApiClient(store, baseUrl)
        client.requestOtp("2151050123@ut.edu.vn")
        assertNull(registerAuthHeader)
        assertEquals("2151050123@ut.edu.vn", registerEmail)

        val result = client.login("2151050123@ut.edu.vn", "482910")
        assertEquals("tok_test_123", result.accessToken)
        assertEquals("Minh Anh", result.user.displayName)
        assertEquals("student", result.user.role)
    }

    @Test
    fun authenticatedRequests_sendBearerHeaderAndMapErrors() = runBlocking {
        var receivedAuth: String? = null
        server.route("/api/v1/auth/me") { req ->
            receivedAuth = req.header("Authorization")
            val payload = """
                {
                  "id": 7,
                  "email": "2151050123@ut.edu.vn",
                  "display_name": "Minh Anh",
                  "role": "student"
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/auth/login") {
            val payload = """
                {"error":{"code":"invalid_otp","message":"Invalid OTP"}}
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(401, payload)
        }

        val store = InMemoryTokenStore("secret_token")
        val client = ApiClient(store, baseUrl)
        val profile = client.me()
        assertEquals("Bearer secret_token", receivedAuth)
        assertEquals(7, profile.id)

        try {
            client.login("2151050123@ut.edu.vn", "000000")
            fail("Expected ApiFailure")
        } catch (failure: ApiFailure) {
            assertEquals(401, failure.statusCode)
            assertEquals("invalid_otp", failure.code)
        }
    }

    @Test
    fun rooms_occupancy_and_bookings_matchWebApiContracts() = runBlocking {
        server.route("/api/v1/rooms") {
            val payload = """
                {
                  "items": [
                    {
                      "id": 2,
                      "code": "DEMO-CS1-TOPIC-01",
                      "name": "Phòng chuyên đề CS1",
                      "room_type": "topic_room",
                      "capacity": 12,
                      "campus_code": "CS1",
                      "building": "Cơ sở 1",
                      "location": "Tầng 2, Khu A",
                      "is_active": true
                    }
                  ],
                  "limit": 100,
                  "offset": 0,
                  "total": 1
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/occupancy/current") {
            val payload = """
                {
                  "current_count": 73,
                  "updated_at": "2026-11-30T03:50:00Z",
                  "location": "Cơ sở 1",
                  "web_logged_in_count": 4,
                  "active_room_count": 2,
                  "data_status": "fresh"
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/occupancy/rooms/status") {
            val payload = """
                {
                  "rooms": [
                    {
                      "room_id": 2,
                      "room_code": "DEMO-CS1-TOPIC-01",
                      "room_name": "Phòng chuyên đề CS1",
                      "campus_code": "CS1",
                      "campus_name": "Cơ sở 1",
                      "capacity": 12,
                      "capacity_confirmed": true,
                      "current_count": 4,
                      "available_seats": 8,
                      "over_capacity": false,
                      "updated_at": "2026-11-30T03:50:00Z",
                      "recorded_at": "2026-11-30T03:49:58Z",
                      "is_stale": false,
                      "data_status": "fresh",
                      "crowd_level": "medium",
                      "occupancy_status": "fresh"
                    }
                  ],
                  "total_rooms": 1,
                  "web_logged_in_count": 4,
                  "total_people_in_rooms": 4,
                  "updated_at": "2026-11-30T03:50:00Z"
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/occupancy/rooms/2/latest") {
            val payload = """
                {
                  "room_id": 2,
                  "room_code": "DEMO-CS1-TOPIC-01",
                  "camera_id": "cam-01",
                  "source_type": "webcam",
                  "people_count": 4,
                  "tracked_count": 4,
                  "estimated_occupancy": 4,
                  "available_seats": 8,
                  "over_capacity": false,
                  "occupancy_underflow": false,
                  "recorded_at": "2026-11-30T03:49:58Z",
                  "received_at": "2026-11-30T03:50:00Z",
                  "is_stale": false,
                  "data_status": "fresh",
                  "crowd_level": "low",
                  "occupancy_status": "fresh"
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/bookings") { req ->
            if (req.method == "POST") {
                val payload = """
                    {"error":{"code":"booking_conflict","message":"Conflict"}}
                """.trimIndent().toByteArray(Charsets.UTF_8)
                TestHttpResponse(409, payload)
            } else {
                val payload = """
                    {
                      "items": [
                        {
                          "id": 15,
                          "room_id": 2,
                          "user_id": 7,
                          "participant_count": 5,
                          "status": "booked",
                          "starts_at": "2026-12-01T06:30:00Z",
                          "ends_at": "2026-12-01T08:30:00Z",
                          "checkin_at": null,
                          "no_show_at": null,
                          "room": {
                            "id": 2,
                            "code": "DEMO-CS1-TOPIC-01",
                            "name": "Phòng chuyên đề CS1",
                            "room_type": "topic_room",
                            "capacity": 12,
                            "campus_code": "CS1",
                            "building": "Cơ sở 1",
                            "location": "Tầng 2, Khu A",
                            "is_active": true
                          }
                        }
                      ],
                      "limit": 100,
                      "offset": 0,
                      "total": 1
                    }
                """.trimIndent().toByteArray(Charsets.UTF_8)
                TestHttpResponse(200, payload)
            }
        }
        server.route("/api/v1/bookings/15/check-in-token") {
            val payload = """
                {
                  "booking_id": 15,
                  "qr_token": "tok_qr_abc",
                  "valid_from": "2026-12-01T06:30:00Z",
                  "expires_at": "2026-12-01T06:45:00Z"
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(201, payload)
        }
        server.route("/api/v1/bookings/availability") {
            val payload = """
                {
                  "room_id": 2,
                  "date": "2026-12-01",
                  "slots": [
                    {
                      "starts_at": "2026-12-01T00:00:00Z",
                      "ends_at": "2026-12-01T06:15:00Z"
                    }
                  ],
                  "gap_minutes": 15
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)

        val rooms = client.rooms(campusCode = "CS1")
        assertEquals(1, rooms.size)
        assertEquals("Tầng 2, Khu A", rooms[0].location)
        assertTrue(rooms[0].isActive)

        val summary = client.currentOccupancy("CS1")
        assertEquals(73, summary.currentCount)
        assertEquals("fresh", summary.dataStatus)

        val overview = client.roomOccupancyStatuses("CS1")
        assertEquals(1, overview.totalRooms)
        assertEquals(8, overview.rooms[0].availableSeats)
        assertEquals("medium", overview.rooms[0].crowdLevel)

        val detail = client.occupancy(2)
        assertEquals(4, detail.estimatedOccupancy)
        assertEquals("cam-01", detail.cameraId)
        assertEquals("low", detail.crowdLevel)
        assertFalse(detail.isStale)

        val bookings = client.bookings()
        assertEquals(1, bookings.size)
        assertEquals("Tầng 2, Khu A", bookings[0].location)
        assertNull(bookings[0].checkinAt)

        val qr = client.createCheckInToken(15)
        assertEquals("tok_qr_abc", qr.token)
        assertEquals("2026-12-01T06:30:00Z", qr.validFrom)
        assertNull(qr.fallbackCode)
        assertNull(qr.fallbackCodeExpiresAt)

        val windows = client.bookingAvailability(roomId = 2, date = "2026-12-01")
        assertEquals(1, windows.size)
        assertEquals("2026-12-01T00:00:00Z", windows[0].startsAt)
        assertEquals("2026-12-01T06:15:00Z", windows[0].endsAt)

        try {
            client.createBooking(
                roomId = 2,
                startsAt = OffsetDateTime.of(2026, 12, 1, 6, 30, 0, 0, ZoneOffset.UTC),
                endsAt = OffsetDateTime.of(2026, 12, 1, 8, 30, 0, 0, ZoneOffset.UTC),
                participantCount = 4,
            )
            fail("Expected booking conflict failure")
        } catch (failure: ApiFailure) {
            assertEquals("booking_conflict", failure.code)
            assertEquals("Phòng đã có lượt đặt trùng thời gian này.", failure.message)
        }
    }

    @Test
    fun bookingMetadata_roomAvailability_andCheckInErrors_matchNewApis() = runBlocking {
        var postedBody: JSONObject? = null
        server.route("/api/v1/rooms/2/availability") { req ->
            assertNull(req.header("Authorization"))
            val payload = """
                {
                  "room_id": 2,
                  "date": "2026-12-02",
                  "busy_slots": [
                    {
                      "starts_at": "2026-12-02T01:00:00Z",
                      "ends_at": "2026-12-02T03:00:00Z"
                    }
                  ]
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/bookings") { req ->
            postedBody = JSONObject(req.body)
            val payload = """
                {
                  "id": 99,
                  "room_id": 2,
                  "user_id": 7,
                  "student_code": "2151050123",
                  "purpose": "research",
                  "participant_count": 3,
                  "status": "booked",
                  "starts_at": "2026-12-02T04:00:00Z",
                  "ends_at": "2026-12-02T06:00:00Z",
                  "checkin_at": null,
                  "no_show_at": null,
                  "room": {
                    "id": 2,
                    "code": "PCD1",
                    "name": "Phòng chuyên đề 1",
                    "room_type": "topic_room",
                    "capacity": 12,
                    "campus_code": "CS1",
                    "building": "Cơ sở 1",
                    "location": "Tầng 2, Khu A",
                    "is_active": true
                  }
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(201, payload)
        }
        server.route("/api/v1/check-in") { req ->
            val token = JSONObject(req.body).getString("qr_token")
            if (token == "used") {
                TestHttpResponse(409, """{"error":{"code":"checkin_already_used","message":"Used"}}""".toByteArray(Charsets.UTF_8))
            } else {
                TestHttpResponse(401, """{"error":{"code":"checkin_token_expired","message":"Expired"}}""".toByteArray(Charsets.UTF_8))
            }
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val busy = client.roomAvailability(roomId = 2, date = "2026-12-02")
        assertEquals(1, busy.size)
        assertEquals("2026-12-02T01:00:00Z", busy[0].startsAt)

        val created = client.createBooking(
            roomId = 2,
            startsAt = OffsetDateTime.of(2026, 12, 2, 4, 0, 0, 0, ZoneOffset.UTC),
            endsAt = OffsetDateTime.of(2026, 12, 2, 6, 0, 0, 0, ZoneOffset.UTC),
            participantCount = 3,
            studentCode = "2151050123",
            purpose = "research",
        )
        assertEquals("2151050123", postedBody?.getString("student_code"))
        assertEquals("research", postedBody?.getString("purpose"))
        assertEquals("2151050123", created.studentCode)
        assertEquals("research", created.purpose)

        try {
            client.checkIn(bookingId = 99, qrToken = "used")
            fail("Expected checkin_already_used")
        } catch (failure: ApiFailure) {
            assertEquals(409, failure.statusCode)
            assertEquals("checkin_already_used", failure.code)
            assertEquals("Mã check-in đã được sử dụng.", failure.message)
        }

        try {
            client.checkIn(bookingId = 99, qrToken = "expired")
            fail("Expected checkin_token_expired")
        } catch (failure: ApiFailure) {
            assertEquals(401, failure.statusCode)
            assertEquals("checkin_token_expired", failure.code)
            assertEquals("Mã check-in đã hết hạn.", failure.message)
        }
    }

    @Test
    fun profile_preferences_dashboard_andPagination_workWithNewBackendApis() = runBlocking {
        var patchedProfile: JSONObject? = null
        var patchedPrefs: JSONObject? = null
        var bookingsCalls = 0

        server.route("/api/v1/auth/me") { req ->
            if (req.method == "PATCH") {
                patchedProfile = JSONObject(req.body)
                val payload = """
                    {
                      "id": 7,
                      "email": "2151050123@ut.edu.vn",
                      "display_name": "Trâm Đỗ",
                      "role": "student",
                      "student_code": "2151050123"
                    }
                """.trimIndent().toByteArray(Charsets.UTF_8)
                TestHttpResponse(200, payload)
            } else {
                val payload = """
                    {
                      "id": 7,
                      "email": "2151050123@ut.edu.vn",
                      "display_name": "Sinh viên UTH",
                      "role": "student",
                      "student_code": null
                    }
                """.trimIndent().toByteArray(Charsets.UTF_8)
                TestHttpResponse(200, payload)
            }
        }
        server.route("/api/v1/auth/me/preferences") { req ->
            if (req.method == "PATCH") {
                patchedPrefs = JSONObject(req.body)
                TestHttpResponse(200, req.body.toByteArray(Charsets.UTF_8))
            } else {
                TestHttpResponse(200, """{"reminder":true,"release":false}""".toByteArray(Charsets.UTF_8))
            }
        }
        server.route("/api/v1/dashboard/me") {
            val payload = """
                {
                  "total_bookings": 4,
                  "completed": 3,
                  "no_shows": 0,
                  "attendance_rate": 100.0,
                  "upcoming": [],
                  "notifications": [
                    {
                      "id": "15:booked",
                      "booking_id": 15,
                      "title": "Nhắc lịch check-in",
                      "message": "Lượt đặt #15 sắp bắt đầu.",
                      "created_at": "2026-12-02T06:15:00Z"
                    }
                  ]
                }
            """.trimIndent().toByteArray(Charsets.UTF_8)
            TestHttpResponse(200, payload)
        }
        server.route("/api/v1/bookings") {
            bookingsCalls += 1
            val payload = if (bookingsCalls == 1) {
                """
                    {
                      "items": [
                        {
                          "id": 15,
                          "room_id": 2,
                          "user_id": 7,
                          "participant_count": 3,
                          "status": "booked",
                          "starts_at": "2026-12-02T06:30:00Z",
                          "ends_at": "2026-12-02T08:30:00Z",
                          "checkin_at": null,
                          "no_show_at": null,
                          "room": {"id": 2, "code": "PCD1", "name": "Phòng chuyên đề 1", "room_type": "topic_room", "capacity": 12}
                        }
                      ],
                      "limit": 1,
                      "offset": 0,
                      "total": 2
                    }
                """.trimIndent()
            } else {
                """
                    {
                      "items": [
                        {
                          "id": 16,
                          "room_id": 2,
                          "user_id": 7,
                          "participant_count": null,
                          "status": "cancelled",
                          "starts_at": "2026-12-01T06:30:00Z",
                          "ends_at": "2026-12-01T08:30:00Z",
                          "checkin_at": null,
                          "no_show_at": null,
                          "cancellation_reason": "Bảo trì máy lạnh",
                          "room": {"id": 2, "code": "PCD1", "name": "Phòng chuyên đề 1", "room_type": "topic_room", "capacity": 12}
                        }
                      ],
                      "limit": 1,
                      "offset": 1,
                      "total": 2
                    }
                """.trimIndent()
            }
            TestHttpResponse(200, payload.toByteArray(Charsets.UTF_8))
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)

        val initialUser = client.me()
        assertNull(initialUser.studentCode)

        val updatedUser = client.updateProfile("Trâm Đỗ", "2151050123")
        assertEquals("Trâm Đỗ", patchedProfile?.getString("display_name"))
        assertEquals("2151050123", updatedUser.studentCode)

        val prefs = client.preferences()
        assertTrue(prefs.reminder)
        assertFalse(prefs.release)

        val updatedPrefs = client.updatePreferences(reminder = false, release = true)
        assertEquals(false, patchedPrefs?.getBoolean("reminder"))
        assertEquals(true, patchedPrefs?.getBoolean("release"))
        assertFalse(updatedPrefs.reminder)
        assertTrue(updatedPrefs.release)

        val dashboard = client.personalDashboard()
        assertEquals(4, dashboard.totalBookings)
        assertEquals(3, dashboard.completed)
        assertEquals(100.0, dashboard.attendanceRate ?: 0.0, 0.01)
        assertEquals(1, dashboard.notifications.size)
        assertEquals("Nhắc lịch check-in", dashboard.notifications[0].title)

        val pagedBookings = client.bookings(limit = 1)
        assertEquals(2, bookingsCalls)
        assertEquals(2, pagedBookings.size)
        assertEquals(1, pagedBookings[1].participantCount)
        assertEquals("Bảo trì máy lạnh", pagedBookings[1].cancellationReason)
    }

    @Test
    fun availability_parsesBusySlotsWithoutAuth_andHandlesEmptyList() = runBlocking {
        var authHeaderSeen: String? = "unexpected"
        server.route("/api/v1/rooms/1/availability") { req ->
            authHeaderSeen = req.headers["Authorization"]
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "date": "2026-12-05",
                  "busy_slots": [
                    {"starts_at": "2026-12-05T02:15:00Z", "ends_at": "2026-12-05T04:45:00Z"},
                    {"starts_at": "2026-12-05T06:45:00Z", "ends_at": "2026-12-05T09:15:00Z"}
                  ]
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/rooms/7/availability") {
            TestHttpResponse(
                200,
                """{"room_id":7,"date":"2026-12-05","busy_slots":[]}""".toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val busy = client.availability(roomId = 1, date = "2026-12-05")
        assertNull(authHeaderSeen)
        assertEquals(2, busy.size)
        assertEquals("2026-12-05T02:15:00Z", busy[0].startsAt)
        assertEquals("2026-12-05T09:15:00Z", busy[1].endsAt)

        val empty = client.availability(roomId = 7, date = "2026-12-05")
        assertTrue(empty.isEmpty())
    }

    @Test
    fun occupancy_readsAllFourDataStatuses_overCapacity_andLegacyFallback() = runBlocking {
        server.route("/api/v1/occupancy/rooms/1/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "room_code": "PCD1",
                  "estimated_occupancy": 15,
                  "available_seats": 0,
                  "over_capacity": true,
                  "recorded_at": "2026-12-05T03:00:00Z",
                  "is_stale": false,
                  "data_status": "fresh",
                  "crowd_level": "high"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/2/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 2,
                  "room_code": "B301A-L1",
                  "estimated_occupancy": 42,
                  "available_seats": 18,
                  "over_capacity": false,
                  "recorded_at": "2026-12-05T02:58:00Z",
                  "is_stale": true,
                  "data_status": "stale",
                  "crowd_level": "medium"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/3/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 3,
                  "room_code": "CS3-TK1",
                  "estimated_occupancy": 30,
                  "available_seats": 70,
                  "over_capacity": false,
                  "recorded_at": "2026-12-05T02:40:00Z",
                  "is_stale": true,
                  "data_status": "offline",
                  "crowd_level": "low"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/7/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 7,
                  "room_code": "PCD2",
                  "estimated_occupancy": null,
                  "available_seats": null,
                  "over_capacity": null,
                  "recorded_at": null,
                  "is_stale": false,
                  "data_status": "insufficient",
                  "crowd_level": null
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/9/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 9,
                  "room_code": "B301A-L2",
                  "people_count": 24,
                  "is_stale": true,
                  "density_level": "vua",
                  "is_over_capacity": false
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)

        val fresh = client.occupancy(1)
        assertEquals("fresh", fresh.dataStatus)
        assertEquals("high", fresh.crowdLevel)
        assertEquals(0, fresh.availableSeats)
        assertEquals(true, fresh.overCapacity)
        assertEquals(15, fresh.currentCount)

        val stale = client.occupancy(2)
        assertEquals("stale", stale.dataStatus)
        assertEquals("medium", stale.crowdLevel)
        assertEquals(18, stale.availableSeats)
        assertTrue(stale.isStale)

        val offline = client.occupancy(3)
        assertEquals("offline", offline.dataStatus)
        assertEquals("offline", offline.occupancyStatus)
        assertTrue(offline.isStale)

        val insufficient = client.occupancy(7)
        assertEquals("insufficient", insufficient.dataStatus)
        assertNull(insufficient.currentCount)
        assertNull(insufficient.availableSeats)
        assertNull(insufficient.overCapacity)

        val legacy = client.occupancy(9)
        assertEquals(24, legacy.currentCount)
        assertEquals("stale", legacy.dataStatus)
        assertEquals("vua", legacy.crowdLevel)
        assertEquals(false, legacy.overCapacity)
    }

    @Test
    fun errorHandling_maps409Conflict_422ValidationDetails_and401RequiresRelogin() = runBlocking {
        server.route("/api/v1/bookings") { req ->
            val count = JSONObject(req.body).getInt("participant_count")
            if (count < 7) {
                TestHttpResponse(
                    422,
                    """
                    {
                      "error": {
                        "code": "validation_error",
                        "message": "Request validation failed",
                        "details": [
                          {"field": "participant_count", "issue": "Input should be greater than or equal to 7"}
                        ]
                      }
                    }
                    """.trimIndent().toByteArray(Charsets.UTF_8),
                )
            } else {
                TestHttpResponse(
                    409,
                    """{"error":{"code":"booking_conflict","message":"Conflict"}}""".toByteArray(Charsets.UTF_8),
                )
            }
        }
        server.route("/api/v1/auth/me") {
            TestHttpResponse(
                401,
                """{"error":{"code":"unauthorized","message":"Invalid token"}}""".toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/check-in") {
            TestHttpResponse(
                401,
                """{"error":{"code":"invalid_qr_token","message":"Invalid QR"}}""".toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val start = OffsetDateTime.of(2026, 12, 5, 4, 0, 0, 0, ZoneOffset.UTC)
        val end = start.plusHours(2)

        try {
            client.createBooking(roomId = 1, startsAt = start, endsAt = end, participantCount = 4)
            fail("Expected 422")
        } catch (failure: ApiFailure) {
            assertEquals(422, failure.statusCode)
            assertEquals("Số lượng thành viên tối thiểu là 7 sinh viên.", failure.message)
            assertFalse(failure.requiresRelogin)
        }

        try {
            client.createBooking(roomId = 1, startsAt = start, endsAt = end, participantCount = 8)
            fail("Expected 409")
        } catch (failure: ApiFailure) {
            assertEquals(409, failure.statusCode)
            assertEquals("Phòng đã có lượt đặt trùng thời gian này.", failure.message)
            assertFalse(failure.requiresRelogin)
        }

        try {
            client.me()
            fail("Expected 401")
        } catch (failure: ApiFailure) {
            assertEquals(401, failure.statusCode)
            assertEquals("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", failure.message)
            assertTrue(failure.requiresRelogin)
        }

        try {
            client.checkIn(bookingId = 1, qrToken = "bad-qr")
            fail("Expected 401 invalid_qr_token")
        } catch (failure: ApiFailure) {
            assertEquals(401, failure.statusCode)
            assertEquals("invalid_qr_token", failure.code)
            assertFalse(failure.requiresRelogin)
        }
    }

    @Test
    fun sendChat_postsTrimmedMessageAndCappedHistory_andParsesActions() = runBlocking {
        var capturedRequest: TestHttpRequest? = null
        server.route("/api/v1/chat") { req ->
            capturedRequest = req
            TestHttpResponse(
                200,
                """
                {
                  "answer": "Lịch phòng PCD1 ngày 10/12/2026 còn trống 08:00–11:00.",
                  "suggested_actions": [
                    {
                      "type": "view_availability",
                      "label": "Mở lịch đặt phòng",
                      "url": "/booking?roomId=5&date=2026-12-10",
                      "room_id": 5,
                      "date": "2026-12-10"
                    }
                  ],
                  "room_links": [
                    {
                      "room_id": 5,
                      "label": "PCD1",
                      "url": "/booking?roomId=5",
                      "data_status": "fresh",
                      "available_seats": 12,
                      "recorded_at": "2026-12-09T10:30:00Z"
                    }
                  ],
                  "warnings": ["Dữ liệu mang tính tham khảo."],
                  "tools_used": ["get_room_availability"]
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("chat_token_123"), baseUrl)
        val rawHistory = buildList {
            add(ChatHistoryItem("system", "should-be-filtered"))
            add(ChatHistoryItem("user", "   "))
            for (i in 1..12) {
                val role = if (i % 2 == 1) "user" else "assistant"
                val content = if (i == 12) "x".repeat(4500) else "msg-$i"
                add(ChatHistoryItem(role, content))
            }
        }

        val result = client.sendChat("  Ngày mai PCD1 trống giờ nào?  ", rawHistory)

        val request = capturedRequest ?: fail("Expected POST /api/v1/chat") as Nothing
        assertEquals("POST", request.method)
        assertEquals("Bearer chat_token_123", request.header("authorization"))
        val sentJson = JSONObject(request.body)
        assertEquals("Ngày mai PCD1 trống giờ nào?", sentJson.getString("message"))
        val sentHistory = sentJson.getJSONArray("history")
        assertEquals(10, sentHistory.length())
        assertEquals("msg-3", sentHistory.getJSONObject(0).getString("content"))
        assertEquals(4000, sentHistory.getJSONObject(9).getString("content").length)

        assertEquals("Lịch phòng PCD1 ngày 10/12/2026 còn trống 08:00–11:00.", result.answer)
        assertEquals(1, result.suggestedActions.size)
        assertEquals("view_availability", result.suggestedActions[0].type)
        assertEquals(5, result.suggestedActions[0].roomId)
        assertEquals("2026-12-10", result.suggestedActions[0].date)
        assertEquals(1, result.roomLinks.size)
        assertEquals(12, result.roomLinks[0].availableSeats)
        assertEquals(listOf("Dữ liệu mang tính tham khảo."), result.warnings)
        assertEquals(listOf("get_room_availability"), result.toolsUsed)
    }

    @Test
    fun sendChat_handles401_429WithRetryAfter_503Disabled_andValidation() = runBlocking {
        var nextResponse = TestHttpResponse(
            429,
            """{"detail":{"code":"chat_rate_limit_exceeded","message":"Too many chat requests"}}""".toByteArray(Charsets.UTF_8),
            mapOf("Retry-After" to "45"),
        )
        server.route("/api/v1/chat") { nextResponse }

        val client = ApiClient(InMemoryTokenStore("chat_token_123"), baseUrl)

        try {
            client.sendChat("Xem mật độ phòng CS1")
            fail("Expected 429")
        } catch (failure: ApiFailure) {
            assertEquals(429, failure.statusCode)
            assertEquals("chat_rate_limit_exceeded", failure.code)
            assertEquals(45, failure.retryAfterSeconds)
            assertFalse(failure.requiresRelogin)
        }

        nextResponse = TestHttpResponse(
            401,
            """{"error":{"code":"unauthorized","message":"Expired"}}""".toByteArray(Charsets.UTF_8),
        )
        try {
            client.sendChat("Xem mật độ phòng CS1")
            fail("Expected 401")
        } catch (failure: ApiFailure) {
            assertEquals(401, failure.statusCode)
            assertTrue(failure.requiresRelogin)
        }

        nextResponse = TestHttpResponse(
            503,
            """{"error":{"code":"chat_disabled","message":"Disabled"}}""".toByteArray(Charsets.UTF_8),
        )
        try {
            client.sendChat("Xem mật độ phòng CS1")
            fail("Expected 503")
        } catch (failure: ApiFailure) {
            assertEquals(503, failure.statusCode)
            assertEquals("Trợ lý AI hiện chưa được bật trên máy chủ.", failure.message)
            assertFalse(failure.requiresRelogin)
        }

        nextResponse = TestHttpResponse(
            200,
            """{"answer":"   "}""".toByteArray(Charsets.UTF_8),
        )
        try {
            client.sendChat("Xem mật độ phòng CS1")
            fail("Expected 502 blank answer")
        } catch (failure: ApiFailure) {
            assertEquals(502, failure.statusCode)
            assertEquals("chat_llm_invalid_response", failure.code)
        }

        try {
            client.sendChat("   ")
            fail("Expected 422 blank message")
        } catch (failure: ApiFailure) {
            assertEquals(422, failure.statusCode)
            assertEquals("Vui lòng nhập câu hỏi trước khi gửi.", failure.message)
        }
    }

    @Test
    fun occupancy_parsesWebcamTelemetryFields_andServerPresetsContainCloudAndEmulator() = runBlocking {
        server.route("/api/v1/occupancy/rooms/1/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "room_code": "B301A-L1",
                  "camera_id": "web-B301A-L1-2-3bfe2c0a",
                  "source_type": "webcam",
                  "people_count": 4,
                  "tracked_count": 4,
                  "estimated_occupancy": 1,
                  "available_seats": 59,
                  "over_capacity": false,
                  "occupancy_underflow": true,
                  "recorded_at": "2026-12-09T03:52:36.858475Z",
                  "received_at": "2026-12-09T03:52:37.155525Z",
                  "is_stale": false,
                  "occupancy_status": "fresh",
                  "data_status": "fresh",
                  "crowd_level": "low"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val detail = client.occupancy(1)
        assertEquals("web-B301A-L1-2-3bfe2c0a", detail.cameraId)
        assertEquals("webcam", detail.sourceType)
        assertEquals(4, detail.peopleCount)
        assertEquals(4, detail.trackedCount)
        assertEquals(1, detail.currentCount)
        assertEquals(59, detail.availableSeats)
        assertEquals(true, detail.occupancyUnderflow)
        assertEquals("fresh", detail.dataStatus)

        assertEquals(2, ApiConfig.SERVER_PRESETS.size)
        assertEquals(ApiConfig.CLOUD_BASE_URL, ApiConfig.SERVER_PRESETS[0].url)
        assertEquals(ApiConfig.EMULATOR_LOCAL_BASE_URL, ApiConfig.SERVER_PRESETS[1].url)
    }

    @Test
    fun checkInToken_andCreateFallbackCode_parseShortCodeAndErrors() = runBlocking {
        server.route("/api/v1/bookings/41/check-in-token") {
            TestHttpResponse(
                201,
                """
                {
                  "booking_id": 41,
                  "qr_token": "v1.41.signed",
                  "valid_from": "2026-12-09T07:00:00Z",
                  "expires_at": "2026-12-09T07:15:00Z",
                  "fallback_code": "A7K9M",
                  "fallback_code_expires_at": "2026-12-09T07:05:00Z"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/bookings/41/check-in-code") {
            TestHttpResponse(
                201,
                """
                {
                  "booking_id": 41,
                  "fallback_code": "B3P8X",
                  "expires_at": "2026-12-09T07:09:00Z"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/bookings/42/check-in-code") {
            TestHttpResponse(
                409,
                """{"error":{"code":"checkin_token_not_available","message":"Refresh QR first"}}""".toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val token = client.createCheckInToken(41)
        assertEquals(41, token.bookingId)
        assertEquals("A7K9M", token.fallbackCode)
        assertEquals("2026-12-09T07:05:00Z", token.fallbackCodeExpiresAt)

        val fallback = client.createCheckInFallbackCode(41)
        assertEquals(41, fallback.bookingId)
        assertEquals("B3P8X", fallback.fallbackCode)
        assertEquals("2026-12-09T07:09:00Z", fallback.expiresAt)

        try {
            client.createCheckInFallbackCode(42)
            fail("Expected checkin_token_not_available failure")
        } catch (failure: ApiFailure) {
            assertEquals(409, failure.statusCode)
            assertEquals("checkin_token_not_available", failure.code)
            assertTrue(failure.message.contains("Cấp mã QR"))
        }
    }

    @Test
    fun roomOccupancyStatus_historyAndChatErrors_parseLatestBackendFields() = runBlocking {
        server.route("/api/v1/occupancy/rooms/status") { req ->
            assertEquals("campus=CS1", req.query)
            TestHttpResponse(
                200,
                """
                {
                  "rooms": [
                    {
                      "room_id": 1,
                      "room_code": "B301A-L1",
                      "room_name": "Khu tự học tầng dưới",
                      "room_type": "free_area",
                      "campus_code": "CS1",
                      "campus_name": "Cơ sở 1",
                      "capacity": 60,
                      "capacity_confirmed": true,
                      "current_count": 0,
                      "available_seats": 60,
                      "over_capacity": false,
                      "updated_at": null,
                      "recorded_at": null,
                      "is_stale": false,
                      "occupancy_status": "insufficient",
                      "data_status": "insufficient",
                      "count_source": "cv"
                    },
                    {
                      "room_id": 5,
                      "room_code": "PCD1",
                      "room_name": "Phòng chuyên đề 1",
                      "room_type": "topic_room",
                      "campus_code": "CS1",
                      "campus_name": "Cơ sở 1",
                      "capacity": 12,
                      "capacity_confirmed": true,
                      "current_count": 8,
                      "available_seats": 0,
                      "over_capacity": false,
                      "updated_at": "2026-12-10T08:00:00Z",
                      "recorded_at": "2026-12-10T08:00:00Z",
                      "is_stale": false,
                      "occupancy_status": "fresh",
                      "data_status": "fresh",
                      "count_source": "booking",
                      "booking_status": "in_use",
                      "active_booking_ends_at": "2026-12-10T09:30:00Z"
                    }
                  ],
                  "total_rooms": 2,
                  "web_logged_in_count": 3,
                  "total_people_in_rooms": 8,
                  "updated_at": "2026-12-10T08:00:00Z"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/rooms/1/occupancy-history") { req ->
            assertTrue(req.query.contains("interval=15"))
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "room_code": "B301A-L1",
                  "start_time": "2026-12-09T08:00:00Z",
                  "end_time": "2026-12-10T08:00:00Z",
                  "records": [
                    {
                      "id": 99,
                      "current_count": 24,
                      "available_seats": 36,
                      "recorded_at": "2026-12-10T07:45:00Z",
                      "source": "cv",
                      "device_status": "online",
                      "occupancy_level": "vua",
                      "density_ratio": 0.4
                    }
                  ],
                  "limit": 100,
                  "offset": 0,
                  "total": 1,
                  "average_count": 24.5,
                  "average_density_ratio": 0.4083
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/chat") {
            TestHttpResponse(
                503,
                """{"error":{"code":"chat_data_unavailable","message":"DB unavailable"}}""".toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val statusOverview = client.roomOccupancyStatuses("CS1")
        assertEquals(8, statusOverview.totalPeopleInRooms)
        assertEquals("cv", statusOverview.rooms[0].countSource)
        assertEquals("free_area", statusOverview.rooms[0].roomType)
        assertEquals("booking", statusOverview.rooms[1].countSource)
        assertEquals("in_use", statusOverview.rooms[1].bookingStatus)
        assertEquals("2026-12-10T09:30:00Z", statusOverview.rooms[1].activeBookingEndsAt)

        val history = client.roomOccupancyHistory(1, "2026-12-09T08:00:00Z", "2026-12-10T08:00:00Z")
        assertEquals(24.5, history.averageCount ?: 0.0, 0.001)
        assertEquals(0.4083, history.averageDensityRatio ?: 0.0, 0.0001)
        assertEquals("vua", history.records.single().occupancyLevel)
        assertEquals(0.4, history.records.single().densityRatio ?: 0.0, 0.001)

        try {
            client.sendChat("CS1 còn chỗ không?")
            fail("Expected chat_data_unavailable failure")
        } catch (failure: ApiFailure) {
            assertEquals("chat_data_unavailable", failure.code)
            assertTrue(failure.message.contains("thủ thư"))
        }
    }

    @Test
    fun sendChat_parsesOptionalBookingSlotPrefillFields() = runBlocking {
        server.route("/api/v1/chat") {
            TestHttpResponse(
                200,
                """
                {
                  "answer": "PCD1 còn trống khung 09:30–11:00.",
                  "suggested_actions": [
                    {
                      "type": "view_availability",
                      "label": "Đặt phòng ngay",
                      "url": "/booking?roomId=5&date=2030-01-02",
                      "room_id": 5,
                      "date": "2030-01-02",
                      "start_time": "09:30",
                      "duration_minutes": 90
                    }
                  ],
                  "room_links": [],
                  "warnings": [],
                  "tools_used": ["get_room_free_slots"]
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val response = client.sendChat("Ngày mai PCD1 trống giờ nào?")
        val action = response.suggestedActions.single()
        assertEquals(5, action.roomId)
        assertEquals("2030-01-02", action.date)
        assertEquals("09:30", action.startTime)
        assertEquals(90, action.durationMinutes)
    }

    @Test
    fun syncApis_parseReturnBookingEarly_notifications_andBookRoomChatAction() = runBlocking {
        server.route("/api/v1/bookings/55/return") {
            TestHttpResponse(
                200,
                """
                {
                  "id": 55,
                  "room_id": 1,
                  "user_id": 7,
                  "participant_count": 6,
                  "status": "completed",
                  "starts_at": "2026-12-14T02:30:00Z",
                  "ends_at": "2026-12-14T03:45:00Z",
                  "booking_kind": "first",
                  "checkin_open_at": "2026-12-14T02:15:00Z",
                  "checkin_at": "2026-12-14T02:20:00Z",
                  "checkin_deadline": "2026-12-14T02:30:00Z",
                  "no_show_at": null,
                  "room": {
                    "id": 1,
                    "code": "PCD1",
                    "name": "Phòng chuyên đề 1",
                    "room_type": "topic_room",
                    "capacity": 12,
                    "campus_code": "CS1",
                    "building": "A",
                    "location": "Tầng 2",
                    "is_active": true
                  }
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/notifications") {
            TestHttpResponse(
                200,
                """
                {
                  "items": [
                    {
                      "id": 12,
                      "booking_id": 55,
                      "type": "early_release",
                      "title": "Phòng đã được trả",
                      "message": "Phòng hiện có thể được đặt lại.",
                      "created_at": "2026-12-14T03:45:00Z",
                      "read_at": null
                    }
                  ],
                  "unread_count": 1
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/notifications/12/read") {
            TestHttpResponse(
                200,
                """
                {
                  "id": 12,
                  "booking_id": 55,
                  "type": "early_release",
                  "title": "Phòng đã được trả",
                  "message": "Phòng hiện có thể được đặt lại.",
                  "created_at": "2026-12-14T03:45:00Z",
                  "read_at": "2026-12-14T03:46:00Z"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/chat") {
            TestHttpResponse(
                200,
                """
                {
                  "answer": "Có, bạn có thể đặt ngay ca 13:30–15:30.",
                  "suggested_actions": [
                    {
                      "type": "book_room",
                      "label": "Xác nhận đặt PCD1 (13:30–15:30)",
                      "url": "/booking?roomId=1&date=2026-12-14&startTime=13:30",
                      "room_id": 1,
                      "date": "2026-12-14",
                      "start_time": "13:30",
                      "duration_minutes": 120,
                      "participant_count": 6,
                      "purpose": "group",
                      "available_shifts": ["13:30", "15:30", "17:30"]
                    }
                  ],
                  "room_links": [],
                  "warnings": [],
                  "tools_used": ["prepare_booking"]
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val returned = client.returnBookingEarly(55)
        assertEquals("completed", returned.status)
        assertEquals("first", returned.bookingKind)
        assertEquals("2026-12-14T02:30:00Z", returned.checkinDeadline)

        val notices = client.notifications()
        assertEquals(1, notices.unreadCount)
        assertNull(notices.items.single().readAt)

        val marked = client.markNotificationRead(12)
        assertEquals("2026-12-14T03:46:00Z", marked.readAt)

        val chat = client.sendChat("bạn có thể đặt phòng học cho tôi ngay bây giờ không ?")
        val bookAction = chat.suggestedActions.single()
        assertEquals("book_room", bookAction.type)
        assertEquals(6, bookAction.participantCount)
        assertEquals("group", bookAction.purpose)
        assertEquals(listOf("13:30", "15:30", "17:30"), bookAction.availableShifts)
    }
}
