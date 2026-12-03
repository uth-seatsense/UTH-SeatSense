package vn.edu.uth.seatsense.data

/**
 * Nguồn dữ liệu Mock cho các tính năng Figma trên Mobile hiện chưa có API từ Backend/Web.
 *
 * Tất cả dữ liệu nghiệp vụ chính (đăng nhập OTP, danh sách phòng, mật độ camera theo thời gian
 * thực, tạo/hủy lượt đặt phòng, cấp/quét QR check-in) đều gọi trực tiếp API dùng chung với Web
 * trong [ApiClient]. Tệp này chỉ giữ phần giao diện chưa có endpoint tương ứng ở Backend.
 */
object MobileMockData {

    enum class AmenityIconType {
        WIFI,
        POWER,
        QUIET,
        AC,
    }

    data class RoomAmenityMock(
        val label: String,
        val icon: AmenityIconType,
    )

    data class HourlyForecastSlot(
        val timeRange: String,
        val percent: Int,
        val densityLabel: String,
        val hint: String,
    )

    data class AcademicMetaMock(
        val programLabel: String,
        val facultyLabel: String,
        val cohortLabel: String,
    )

    val cs3HourlyAiForecast: List<HourlyForecastSlot> = listOf(
        HourlyForecastSlot(
            timeRange = "08:00 - 11:00",
            percent = 36,
            densityLabel = "Thoáng",
            hint = "Nhiều bàn trống gần ổ cắm",
        ),
        HourlyForecastSlot(
            timeRange = "13:00 - 16:00",
            percent = 72,
            densityLabel = "Vừa phải",
            hint = "Giờ học nhóm cao điểm",
        ),
        HourlyForecastSlot(
            timeRange = "17:00 - 20:00",
            percent = 84,
            densityLabel = "Đông",
            hint = "Nên đến sớm để giữ chỗ",
        ),
    )

    fun amenitiesForRoom(roomCode: String, roomType: String): List<RoomAmenityMock> {
        return when {
            roomType == "topic_room" -> listOf(
                RoomAmenityMock("Wifi 6 mạnh", AmenityIconType.WIFI),
                RoomAmenityMock("Ổ cắm bàn", AmenityIconType.POWER),
                RoomAmenityMock("Cách âm", AmenityIconType.QUIET),
                RoomAmenityMock("Điều hòa", AmenityIconType.AC),
            )
            roomCode.contains("L2", ignoreCase = true) -> listOf(
                RoomAmenityMock("Giữ im lặng", AmenityIconType.QUIET),
                RoomAmenityMock("Sóng khỏe", AmenityIconType.WIFI),
                RoomAmenityMock("Điều hòa", AmenityIconType.AC),
            )
            else -> listOf(
                RoomAmenityMock("Sóng khỏe", AmenityIconType.WIFI),
                RoomAmenityMock("Có ổ cắm", AmenityIconType.POWER),
                RoomAmenityMock("Điều hòa", AmenityIconType.AC),
            )
        }
    }

    fun topicRoomEquipmentTags(roomCode: String): List<String> {
        val code = roomCode.uppercase()
        return when {
            code.contains("CD02") || code.contains("PCD2") || code.endsWith("02") -> listOf(
                "SmartTV 55\"",
                "Bảng kính",
                "Điều hòa",
            )
            code.contains("PCD3") || code.contains("CD03") -> listOf(
                "SmartTV 75\"",
                "Bảng kính",
                "Cách âm",
                "HDMI / Type-C",
            )
            else -> listOf(
                "SmartTV 65\"",
                "Bảng kính",
                "Cách âm",
                "HDMI / Type-C",
            )
        }
    }

    fun expectedCheckoutMockHint(roomType: String, currentCount: Int?, capacity: Int): String? {
        if (roomType != "topic_room") return null
        if (currentCount == null || capacity <= 0 || currentCount < capacity) return null
        return "Dự kiến trả phòng: theo ca 2 giờ (dữ liệu tham khảo)"
    }

    /**
     * Mã PIN 6 chữ số minh họa khi Backend chưa cung cấp API keypad mở cửa.
     */
    fun backupPinSample(bookingId: Int): String {
        val normalized = ((bookingId * 73856093) xor 19349663) and 0x7FFFFFFF
        val sixDigits = 100000 + (normalized % 900000)
        return sixDigits.toString()
    }

    fun academicMetaForEmail(email: String): AcademicMetaMock {
        val handle = email.substringBefore("@").trim()
        val cohort = if (handle.length >= 2 && handle.take(2).all { it.isDigit() }) {
            "Khóa K${handle.take(2)}"
        } else {
            "Sinh viên UTH"
        }
        return AcademicMetaMock(
            programLabel = "Chính quy",
            facultyLabel = "Thư viện CS1 & CS3",
            cohortLabel = cohort,
        )
    }
}
