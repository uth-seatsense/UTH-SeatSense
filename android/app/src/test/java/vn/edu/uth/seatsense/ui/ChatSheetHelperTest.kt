package vn.edu.uth.seatsense.ui

import android.view.KeyEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uth.seatsense.data.ApiFailure
import vn.edu.uth.seatsense.data.ChatRoomLink
import vn.edu.uth.seatsense.data.ChatSuggestedAction
import vn.edu.uth.seatsense.data.Room

class ChatSheetHelperTest {
    @Test
    fun quickPromptsForRole_returnsStudentAndStaffPrompts() {
        val studentPrompts = ChatSheetHelper.quickPromptsForRole("student")
        assertTrue(studentPrompts.contains("Bạn có thể đặt phòng cho tôi ngay bây giờ không?"))
        assertTrue(studentPrompts.contains("Xem mật độ phòng CS1"))
        assertTrue(studentPrompts.contains("Ngày mai PCD1 trống giờ nào?"))
        assertTrue(studentPrompts.contains("Quy định check-in QR"))

        val staffPrompts = ChatSheetHelper.quickPromptsForRole("librarian")
        assertTrue(staffPrompts.contains("Phòng nào đang mất tín hiệu?"))
    }

    @Test
    fun visibleQuickPrompts_hidesAlreadyAskedPromptsAcrossPunctuation() {
        val visible = ChatSheetHelper.visibleQuickPrompts(
            role = "student",
            messages = listOf(
                ChatUiMessage(role = "user", content = "  quy định   check-in QR? "),
                ChatUiMessage(role = "assistant", content = "Ngày mai PCD1 trống giờ nào?"),
            ),
        )
        assertFalse(visible.contains("Quy định check-in QR"))
        assertTrue(visible.contains("Ngày mai PCD1 trống giờ nào?"))
        assertTrue(visible.contains("Bạn có thể đặt phòng cho tôi ngay bây giờ không?"))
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

    @Test
    fun formatActionLabel_and_resolveQuickBookShifts_distinguishRoomsAndShifts() {
        val rooms = listOf(
            Room(id = 1, code = "PCD1", name = "Phòng chuyên đề 1", roomType = "topic_room", capacity = 12, campusCode = "CS1", building = "A", location = "T2", isActive = true),
            Room(id = 7, code = "PCD2", name = "Phòng chuyên đề 2", roomType = "topic_room", capacity = 10, campusCode = "CS1", building = "A", location = "T2", isActive = true),
        )
        val links = listOf(ChatRoomLink(roomId = 7, label = "PCD2 — Phòng chuyên đề 2", url = "/rooms/7"))

        assertEquals(
            "Xem PCD1 — Phòng chuyên đề 1",
            ChatSheetHelper.formatActionLabel(
                ChatSuggestedAction(type = "view_room", label = "Xem phòng", url = "/rooms/1", roomId = 1),
                links,
                rooms,
            ),
        )
        assertEquals(
            "Đặt phòng PCD2",
            ChatSheetHelper.formatActionLabel(
                ChatSuggestedAction(type = "view_availability", label = "Đặt phòng ngay", url = "/booking?roomId=7", roomId = 7),
                links,
                rooms,
            ),
        )
        val action = ChatSuggestedAction(
            type = "book_room",
            label = "Chọn ca đặt PCD1 (3 ca trống)",
            url = "/booking",
            roomId = 1,
            date = "2026-12-15",
            startTime = "13:30",
            availableShifts = listOf("13:30", "15:30", "17:30"),
        )
        assertEquals(listOf("13:30", "15:30", "17:30"), ChatSheetHelper.resolveQuickBookShifts(action))
        assertEquals("17:30", ChatSheetHelper.shiftEndTime("15:30"))
    }

    @Test
    fun chatComposerState_syncsProgrammaticEditsWithoutInterruptingTyping() {
        val state = ChatComposerState()
        assertEquals("", state.text)
        assertEquals(0, state.syncVersion)

        state.onViewTextChanged("Xin chào Cú thủ thư, đặt phòng PCD1 lúc 09:30 được không?")
        assertEquals("Xin chào Cú thủ thư, đặt phòng PCD1 lúc 09:30 được không?", state.text)
        assertEquals(0, state.syncVersion)

        state.clear()
        assertEquals("", state.text)
        assertEquals("", state.programmaticText)
        assertEquals(1, state.syncVersion)

        state.replaceText("Đặt phòng chuyên đề 1 ngày mai")
        assertEquals("Đặt phòng chuyên đề 1 ngày mai", state.text)
        assertEquals("Đặt phòng chuyên đề 1 ngày mai", state.programmaticText)
        assertEquals(2, state.syncVersion)

        val oversized = "ế".repeat(525)
        state.onViewTextChanged(oversized)
        assertEquals(500, state.text.length)
        assertEquals(2, state.syncVersion)
    }

    @Test
    fun shouldSubmitOnEnter_respectsModifiersAndComposingSpan() {
        assertTrue(
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = KeyEvent.KEYCODE_ENTER,
                isShiftPressed = false,
                isAltPressed = false,
                isCtrlPressed = false,
                hasComposingSpan = false,
            ),
        )
        assertTrue(
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = KeyEvent.KEYCODE_NUMPAD_ENTER,
                isShiftPressed = false,
                isAltPressed = false,
                isCtrlPressed = false,
                hasComposingSpan = false,
            ),
        )
        assertFalse(
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = KeyEvent.KEYCODE_ENTER,
                isShiftPressed = true,
                isAltPressed = false,
                isCtrlPressed = false,
                hasComposingSpan = false,
            ),
        )
        assertFalse(
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = KeyEvent.KEYCODE_ENTER,
                isShiftPressed = false,
                isAltPressed = false,
                isCtrlPressed = false,
                hasComposingSpan = true,
            ),
        )
        assertFalse(
            ChatSheetHelper.shouldSubmitOnEnter(
                keyCode = KeyEvent.KEYCODE_SPACE,
                isShiftPressed = false,
                isAltPressed = false,
                isCtrlPressed = false,
                hasComposingSpan = false,
            ),
        )
    }
}
