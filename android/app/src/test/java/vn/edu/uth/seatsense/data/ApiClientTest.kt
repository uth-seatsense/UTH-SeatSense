package vn.edu.uth.seatsense.data

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

private data class TestHttpRequest(
    val method: String,
    val path: String,
    val headers: Map<String, String>,
    val body: String,
) {
    fun header(name: String): String? = headers[name.lowercase()]
}

private data class TestHttpResponse(
    val statusCode: Int,
    val body: ByteArray,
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
            val path = requestLineParts.getOrElse(1) { "/" }.substringBefore('?')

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
            )

            val response = routes[path]?.invoke(request)
                ?: TestHttpResponse(404, """{"error":{"code":"not_found"}}""".toByteArray(Charsets.UTF_8))

            val statusText = when (response.statusCode) {
                200 -> "OK"
                202 -> "Accepted"
                401 -> "Unauthorized"
                404 -> "Not Found"
                else -> "OK"
            }
            val headerBlock = buildString {
                append("HTTP/1.1 ").append(response.statusCode).append(' ').append(statusText).append("\r\n")
                append("Content-Type: application/json; charset=utf-8\r\n")
                append("Content-Length: ").append(response.body.size).append("\r\n")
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
}
