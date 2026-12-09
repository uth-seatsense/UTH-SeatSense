package vn.edu.uth.seatsense.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uth.seatsense.data.ApiFailure

class ChatSheetHelperTest {
    @Test
    fun quickPromptsForRole_returnsStudentAndStaffPrompts() {
        val studentPrompts = ChatSheetHelper.quickPromptsForRole("student")
        assertTrue(studentPrompts.contains("Xem mật độ phòng CS1"))
        assertTrue(studentPrompts.contains("Ngày mai PCD1 trống giờ nào?"))
        assertTrue(studentPrompts.contains("Quy định check-in QR"))

        val staffPrompts = ChatSheetHelper.quickPromptsForRole("librarian")
        assertTrue(staffPrompts.contains("Phòng nào đang mất tín hiệu?"))
    }

    @Test
    fun toHistoryItems_keepsValidNonBlankMessagesInOrder() {
        val items = ChatSheetHelper.toHistoryItems(
            listOf(
                ChatUiMessage(role = "user", content = "  Chào Cú  "),
                ChatUiMessage(role = "system", content = "ignore"),
                ChatUiMessage(role = "assistant", content = "   "),
                ChatUiMessage(role = "assistant", content = "Chào bạn!"),
            ),
        )
        assertEquals(2, items.size)
        assertEquals("user", items[0].role)
        assertEquals("Chào Cú", items[0].content)
        assertEquals("assistant", items[1].role)
        assertEquals("Chào bạn!", items[1].content)
    }

    @Test
    fun resolveCooldownSeconds_usesRetryAfterOrFallbackFor429Only() {
        assertEquals(
            45,
            ChatSheetHelper.resolveCooldownSeconds(
                ApiFailure(429, "chat_rate_limit_exceeded", "Rate limit", retryAfterSeconds = 45),
            ),
        )
        assertEquals(
            60,
            ChatSheetHelper.resolveCooldownSeconds(
                ApiFailure(429, "chat_rate_limit_exceeded", "Rate limit", retryAfterSeconds = null),
            ),
        )
        assertEquals(
            0,
            ChatSheetHelper.resolveCooldownSeconds(
                ApiFailure(503, "chat_disabled", "Disabled"),
            ),
        )
    }

    @Test
    fun clampFloatingDelta_keepsButtonInsideViewportMargins() {
        val (x1, y1) = ChatSheetHelper.clampFloatingDelta(
            deltaX = -900f,
            deltaY = -2500f,
            containerWidth = 1080,
            containerHeight = 1934,
            buttonWidth = 300,
            buttonHeight = 126,
            marginPx = 42f,
        )
        assertEquals(-696f, x1, 0.01f)
        assertEquals(-1724f, y1, 0.01f)

        val (x2, y2) = ChatSheetHelper.clampFloatingDelta(
            deltaX = 120f,
            deltaY = 85f,
            containerWidth = 1080,
            containerHeight = 1934,
            buttonWidth = 300,
            buttonHeight = 126,
            marginPx = 42f,
        )
        assertEquals(0f, x2, 0.01f)
        assertEquals(0f, y2, 0.01f)
    }
}
