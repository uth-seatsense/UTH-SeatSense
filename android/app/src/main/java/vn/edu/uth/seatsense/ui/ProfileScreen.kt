package vn.edu.uth.seatsense.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import vn.edu.uth.seatsense.R
import vn.edu.uth.seatsense.data.Booking
import vn.edu.uth.seatsense.data.MobileMockData
import vn.edu.uth.seatsense.data.PersonalDashboard
import vn.edu.uth.seatsense.data.UserProfile

@Composable
internal fun ProfileTopBar(
    hasUnreadNotice: Boolean,
    onOpenNotices: () -> Unit,
) {
    val uriHandler = LocalUriHandler.current
    Surface(
        color = SeatSenseColors.BgProfile,
        shadowElevation = 2.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .height(56.dp)
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(32.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SeatSenseColors.BrandTealMid),
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_book,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(width = 15.dp, height = 18.dp),
                    )
                }
                Column {
                    Text(
                        text = "Hồ sơ cá nhân",
                        color = SeatSenseColors.TextNavy,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = "UTH-SEATSENSE SYSTEM",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = 0.5.sp,
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    color = Color(0xFFE6F5F3),
                    shape = RoundedCornerShape(999.dp),
                    border = BorderStroke(1.dp, SeatSenseColors.BrandTealMid.copy(alpha = 0.2f)),
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .clickable { runCatching { uriHandler.openUri("https://portal.ut.edu.vn") } },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_school,
                            contentDescription = null,
                            tint = SeatSenseColors.BrandTealMid,
                            modifier = Modifier.size(width = 13.dp, height = 10.5.dp),
                        )
                        Text(
                            text = "Portal UTH",
                            color = SeatSenseColors.BrandTealMid,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }

                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .clickable { onOpenNotices() },
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_notifications,
                        contentDescription = "Thông báo",
                        tint = SeatSenseColors.TextNavy,
                        modifier = Modifier.size(width = 13.5.dp, height = 17.dp),
                    )
                    if (hasUnreadNotice) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .offset(x = (-6).dp, y = 6.dp)
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(SeatSenseColors.ErrorRed)
                                .border(1.5.dp, SeatSenseColors.BgProfile, CircleShape),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun ProfileScreen(
    user: UserProfile,
    bookings: List<Booking>,
    personalDashboard: PersonalDashboard? = null,
    apiBaseUrl: String,
    reminder15m: Boolean,
    lateWarning: Boolean,
    busy: Boolean,
    error: String?,
    notice: String?,
    onClearFeedback: () -> Unit,
    onUpdateProfile: (displayName: String, studentCode: String?) -> Unit = { _, _ -> },
    onToggleReminder15m: (Boolean) -> Unit,
    onToggleLateWarning: (Boolean) -> Unit,
    onUpdateApiBaseUrl: (String) -> Unit,
    onViewAllBookings: () -> Unit,
    onLogout: () -> Unit,
) {
    val metrics = remember(bookings) { SeatSenseFormatters.bookingMetrics(bookings) }
    val totalBookingsCount = personalDashboard?.totalBookings ?: metrics.totalBookings
    val noShowsCount = personalDashboard?.noShows ?: metrics.noShowCount
    val complianceScore = personalDashboard?.attendanceRate?.toInt() ?: metrics.trustScore
    val complianceLabel = if (personalDashboard?.attendanceRate != null) {
        "Tỉ lệ tham gia (${personalDashboard.completed} hoàn tất)"
    } else {
        "Điểm tuân thủ check-in"
    }
    val handle = remember(user) { user.email.substringBefore("@") }
    val studentDisplayCode = remember(user, handle) {
        user.studentCode?.takeIf { it.isNotBlank() } ?: handle
    }
    val digitalId = remember(user, studentDisplayCode) { "UTH-LIB-${user.id}-$studentDisplayCode".uppercase() }
    var showDigitalCardQr by remember { mutableStateOf(false) }
    var showServerDialog by remember { mutableStateOf(false) }
    var showEditProfileDialog by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(SeatSenseColors.BgProfile)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (error != null || notice != null) {
            StatusFeedbackBanner(
                error = error,
                notice = notice,
                onDismiss = onClearFeedback,
            )
        }

        // Hero Profile Card + Digital Pass Strip
        Surface(
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
            shadowElevation = 1.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Box(modifier = Modifier.size(64.dp)) {
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(64.dp)
                                .clip(RoundedCornerShape(16.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(SeatSenseColors.BrandTealMid, SeatSenseColors.BrandTealDark),
                                    ),
                                ),
                        ) {
                            Text(
                                text = SeatSenseFormatters.userInitials(user.displayName, user.email),
                                color = Color.White,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.ExtraBold,
                            )
                        }
                        Surface(
                            color = SeatSenseColors.SuccessGreen,
                            shape = CircleShape,
                            border = BorderStroke(2.dp, Color.White),
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .offset(x = 3.dp, y = 3.dp)
                                .size(20.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                DrawableIcon(
                                    resId = R.drawable.ic_check,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(10.dp),
                                )
                            }
                        }
                    }

                    Column(
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                color = SeatSenseColors.ProfilePillBg,
                                shape = RoundedCornerShape(999.dp),
                            ) {
                                Text(
                                    text = SeatSenseFormatters.roleLabel(user.role),
                                    color = SeatSenseColors.TextNavy,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                )
                            }
                            Surface(
                                color = Color(0xFF82F7D8),
                                shape = RoundedCornerShape(999.dp),
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(6.dp)
                                            .clip(CircleShape)
                                            .background(Color(0xFF005142)),
                                    )
                                    Text(
                                        text = "Đang trực tuyến",
                                        color = Color(0xFF005142),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }
                        }

                        val academicMeta = remember(user.email) {
                            MobileMockData.academicMetaForEmail(user.email)
                        }
                        Text(
                            text = "${academicMeta.programLabel} · ${academicMeta.cohortLabel} · ${academicMeta.facultyLabel}",
                            color = SeatSenseColors.TextMuted,
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = user.displayName,
                                color = SeatSenseColors.TextNavy,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = "Chỉnh sửa",
                                color = SeatSenseColors.BrandTeal,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable(enabled = !busy) { showEditProfileDialog = true }
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_badge,
                                contentDescription = null,
                                tint = SeatSenseColors.TextSecondary,
                                modifier = Modifier.size(11.dp),
                            )
                            Text(
                                text = if (!user.studentCode.isNullOrBlank()) {
                                    "Tài khoản #${user.id} · MSSV ${user.studentCode}"
                                } else {
                                    "Tài khoản #${user.id} · $handle"
                                },
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_mail,
                                contentDescription = null,
                                tint = SeatSenseColors.TextSecondary,
                                modifier = Modifier.size(width = 11.dp, height = 9.dp),
                            )
                            Text(
                                text = user.email,
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                HorizontalDivider(color = SeatSenseColors.BorderCard.copy(alpha = 0.6f))

                // Digital Library Card Strip
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(
                            Brush.linearGradient(
                                colors = listOf(SeatSenseColors.BrandTealMid, SeatSenseColors.BrandTealDark),
                            ),
                        )
                        .padding(14.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(
                                    text = "THẺ THƯ VIỆN SỐ • UTH DIGITAL PASS",
                                    color = Color(0xFFACC7FF),
                                    fontSize = 9.5.sp,
                                    letterSpacing = 0.5.sp,
                                )
                                Text(
                                    text = "ID: $digitalId",
                                    color = Color.White,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier
                                    .size(30.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { showDigitalCardQr = true },
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    DrawableIcon(
                                        resId = R.drawable.ic_qr_mini,
                                        contentDescription = "Mở mã thẻ số",
                                        tint = SeatSenseColors.BrandTealDark,
                                        modifier = Modifier.size(19.dp),
                                    )
                                }
                            }
                        }

                        HorizontalDivider(color = Color.White.copy(alpha = 0.16f))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(2.dp),
                                verticalAlignment = Alignment.Bottom,
                            ) {
                                listOf(4, 2, 6, 2, 4, 2, 7, 2, 4, 2, 6, 2, 4, 7, 2, 5).forEachIndexed { idx, widthDp ->
                                    val heightDp = when (idx % 3) {
                                        0 -> 20
                                        1 -> 14
                                        else -> 18
                                    }
                                    Box(
                                        modifier = Modifier
                                            .width(widthDp.dp)
                                            .height(heightDp.dp)
                                            .clip(RoundedCornerShape(1.5.dp))
                                            .background(Color.White.copy(alpha = if (idx % 2 == 0) 0.9f else 0.65f)),
                                    )
                                }
                            }
                            Text(
                                text = "Thư viện CS1 & CS3",
                                color = Color(0xFFACC7FF),
                                fontSize = 10.sp,
                            )
                        }
                    }
                }
            }
        }

        // KPI Metric Row (computed from real GET /bookings)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Chỉ số sử dụng không gian",
                    color = SeatSenseColors.TextNavy,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Đồng bộ API",
                    color = SeatSenseColors.TextMuted,
                    fontSize = 11.sp,
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Card 1: Booking Count & No-show count
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                    shadowElevation = 1.dp,
                    modifier = Modifier.weight(1f),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .size(28.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0xFFD9E2FF)),
                            ) {
                                DrawableIcon(
                                    resId = R.drawable.ic_nav_booking,
                                    contentDescription = null,
                                    tint = SeatSenseColors.TextNavy,
                                    modifier = Modifier.size(13.dp),
                                )
                            }
                            Surface(
                                color = if (noShowsCount == 0) Color(0xFFD1FAE5) else SeatSenseColors.ErrorBg,
                                shape = RoundedCornerShape(6.dp),
                            ) {
                                Text(
                                    text = "$noShowsCount vắng mặt",
                                    color = if (noShowsCount == 0) SeatSenseColors.SuccessGreen else SeatSenseColors.ErrorText,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }

                        Column {
                            Row(verticalAlignment = Alignment.Bottom) {
                                Text(
                                    text = "$totalBookingsCount",
                                    color = SeatSenseColors.TextNavy,
                                    fontSize = 24.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = "lượt",
                                    color = SeatSenseColors.TextSecondary,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(bottom = 3.dp),
                                )
                            }
                            Text(
                                text = "Đặt phòng chuyên đề",
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 11.sp,
                            )
                        }

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(SeatSenseColors.ProfileBlueBg),
                        ) {
                            val ratio = if (totalBookingsCount > 0) 1f else 0.15f
                            Box(
                                modifier = Modifier
                                    .fillMaxHeight()
                                    .fillMaxWidth(ratio)
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(SeatSenseColors.SuccessGreen),
                            )
                        }
                    }
                }

                // Card 2: Attendance / Credit Score
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(16.dp),
                    border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
                    shadowElevation = 1.dp,
                    modifier = Modifier.weight(1f),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(verticalAlignment = Alignment.Bottom) {
                            Text(
                                text = "$complianceScore",
                                color = SeatSenseColors.TextNavy,
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = if (personalDashboard?.attendanceRate != null) "%" else "/100",
                                color = SeatSenseColors.TextSecondary,
                                fontSize = 12.sp,
                                modifier = Modifier.padding(bottom = 3.dp),
                            )
                        }
                        Text(
                            text = complianceLabel,
                            color = SeatSenseColors.TextSecondary,
                            fontSize = 11.sp,
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            DrawableIcon(
                                resId = R.drawable.ic_bolt,
                                contentDescription = null,
                                tint = SeatSenseColors.BrandTeal,
                                modifier = Modifier.size(width = 9.dp, height = 11.dp),
                            )
                            Text(
                                text = "Đặt trước tối đa 7 ngày",
                                color = Color(0xFF004437),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            }
        }

        // Recent Activity Card
        Surface(
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
            shadowElevation = 1.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        DrawableIcon(
                            resId = R.drawable.ic_history,
                            contentDescription = null,
                            tint = SeatSenseColors.TextNavy,
                            modifier = Modifier.size(15.dp),
                        )
                        Text(
                            text = "Lịch đặt phòng",
                            color = SeatSenseColors.TextNavy,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    Text(
                        text = "Tất cả",
                        color = SeatSenseColors.TextBlueLink,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.clickable { onViewAllBookings() },
                    )
                }

                if (bookings.isEmpty()) {
                    Text(
                        text = "Chưa có lượt đặt phòng nào gần đây.",
                        color = SeatSenseColors.TextMuted,
                        fontSize = 12.sp,
                    )
                } else {
                    bookings.take(3).forEach { booking ->
                        RecentActivityRow(
                            booking = booking,
                            onClick = onViewAllBookings,
                        )
                    }
                }
            }
        }

        // Settings, Server Config & Logout
        Surface(
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, SeatSenseColors.BorderCard),
            shadowElevation = 1.dp,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_tune,
                        contentDescription = null,
                        tint = SeatSenseColors.TextNavy,
                        modifier = Modifier.size(15.dp),
                    )
                    Text(
                        text = "Cài đặt thông báo & Tiện ích",
                        color = SeatSenseColors.TextNavy,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }

                PreferenceSwitchRow(
                    iconRes = R.drawable.ic_alarm,
                    title = "Nhắc giờ hẹn trước 15 phút",
                    subtitle = "Hiển thị nhắc nhở trong mục thông báo",
                    checked = reminder15m,
                    onCheckedChange = onToggleReminder15m,
                )

                HorizontalDivider(color = SeatSenseColors.BorderCard.copy(alpha = 0.4f))

                PreferenceSwitchRow(
                    iconRes = R.drawable.ic_warning,
                    title = "Cảnh báo thu hồi chỗ trễ giờ",
                    subtitle = "Cảnh báo nếu chưa check-in QR sau 15 phút",
                    checked = lateWarning,
                    onCheckedChange = onToggleLateWarning,
                )

                HorizontalDivider(color = SeatSenseColors.BorderCard.copy(alpha = 0.4f))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { showServerDialog = true }
                        .padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Địa chỉ máy chủ API",
                            color = SeatSenseColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = apiBaseUrl,
                            color = SeatSenseColors.TextMuted,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        text = "Đổi",
                        color = SeatSenseColors.BrandTeal,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }

                HorizontalDivider(color = SeatSenseColors.BorderCard.copy(alpha = 0.4f))

                OutlinedButton(
                    onClick = onLogout,
                    enabled = !busy,
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, SeatSenseColors.ErrorRed.copy(alpha = 0.3f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = SeatSenseColors.ErrorRed.copy(alpha = 0.05f),
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp),
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_logout,
                        contentDescription = null,
                        tint = SeatSenseColors.ErrorRed,
                        modifier = Modifier.size(13.5.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "Đăng xuất tài khoản UTH",
                        color = SeatSenseColors.ErrorRed,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }

    if (showDigitalCardQr) {
        val cardQr = remember(digitalId) { generateQrBitmap(digitalId, 512) }
        AlertDialog(
            onDismissRequest = { showDigitalCardQr = false },
            title = { Text("Thẻ Thư viện số UTH", fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Image(
                        bitmap = cardQr.asImageBitmap(),
                        contentDescription = "Mã định danh $digitalId",
                        modifier = Modifier.size(200.dp),
                    )
                    Text(
                        text = digitalId,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = SeatSenseColors.BrandTeal,
                        fontSize = 13.sp,
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = { showDigitalCardQr = false },
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                ) {
                    Text("Đóng")
                }
            },
        )
    }

    if (showServerDialog) {
        ApiServerEditDialog(
            currentUrl = apiBaseUrl,
            onDismiss = { showServerDialog = false },
            onSave = { updated ->
                onUpdateApiBaseUrl(updated)
                showServerDialog = false
            },
        )
    }

    if (showEditProfileDialog) {
        var draftName by remember(user.displayName) { mutableStateOf(user.displayName) }
        var draftStudentCode by remember(user.studentCode) { mutableStateOf(user.studentCode.orEmpty()) }
        var localError by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { showEditProfileDialog = false },
            title = { Text("Cập nhật hồ sơ sinh viên", fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = draftName,
                        onValueChange = {
                            draftName = it
                            localError = null
                        },
                        label = { Text("Họ và tên") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = draftStudentCode,
                        onValueChange = { input ->
                            draftStudentCode = StudentId.input(input)
                            localError = null
                        },
                        label = { Text("MSSV (tuỳ chọn, 12 chữ số)") },
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (localError != null) {
                        Text(
                            text = localError!!,
                            color = SeatSenseColors.ErrorText,
                            fontSize = 11.5.sp,
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val trimmedName = draftName.trim()
                        if (trimmedName.isEmpty()) {
                            localError = "Vui lòng nhập họ và tên."
                            return@Button
                        }
                        if (draftStudentCode.isNotEmpty() && !StudentId.valid(draftStudentCode)) {
                            localError = StudentId.error
                            return@Button
                        }
                        showEditProfileDialog = false
                        onUpdateProfile(trimmedName, draftStudentCode.trim().takeIf { it.isNotEmpty() })
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SeatSenseColors.BrandTeal),
                ) {
                    Text("Lưu thay đổi")
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { showEditProfileDialog = false }) {
                    Text("Đóng")
                }
            },
        )
    }
}

@Composable
private fun RecentActivityRow(
    booking: Booking,
    onClick: () -> Unit,
) {
    val badgeColor = when (booking.status) {
        "checked_in", "completed" -> SeatSenseColors.SuccessGreen
        "no_show" -> SeatSenseColors.ErrorRed
        "cancelled" -> SeatSenseColors.TextMuted
        else -> SeatSenseColors.BrandTeal
    }
    val badgeBg = when (booking.status) {
        "checked_in", "completed" -> SeatSenseColors.SuccessBg
        "no_show" -> SeatSenseColors.ErrorBg
        "cancelled" -> SeatSenseColors.BgSoftStrong
        else -> SeatSenseColors.BrandMint
    }
    Surface(
        color = SeatSenseColors.BgProfile,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, SeatSenseColors.BorderCard.copy(alpha = 0.6f)),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable { onClick() },
    ) {
        Row(
            modifier = Modifier.padding(11.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(32.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0xFFE6F5F3)),
            ) {
                DrawableIcon(
                    resId = R.drawable.ic_group,
                    contentDescription = null,
                    tint = SeatSenseColors.BrandTealMid,
                    modifier = Modifier.size(width = 16.dp, height = 11.dp),
                )
            }

            Column(
                verticalArrangement = Arrangement.spacedBy(3.dp),
                modifier = Modifier.weight(1f),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = buildString {
                            append(booking.roomName)
                            if (!booking.campusCode.isNullOrBlank()) append(" - ${booking.campusCode}")
                        },
                        color = SeatSenseColors.TextPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(6.dp))
                    Surface(
                        color = badgeBg,
                        shape = RoundedCornerShape(4.dp),
                    ) {
                        Text(
                            text = SeatSenseFormatters.bookingStatusLabel(booking.status),
                            color = badgeColor,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    DrawableIcon(
                        resId = R.drawable.ic_clock,
                        contentDescription = null,
                        tint = SeatSenseColors.TextSecondary,
                        modifier = Modifier.size(10.dp),
                    )
                    Text(
                        text = "${SeatSenseFormatters.formatTimeRange(booking.startsAt, booking.endsAt)} • ${SeatSenseFormatters.formatLocalShortDate(booking.startsAt)} • ${booking.participantCount} thành viên",
                        color = SeatSenseColors.TextSecondary,
                        fontSize = 11.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun PreferenceSwitchRow(
    iconRes: Int,
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.weight(1f),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(SeatSenseColors.ProfileBlueBg),
            ) {
                DrawableIcon(
                    resId = iconRes,
                    contentDescription = null,
                    tint = SeatSenseColors.TextNavy,
                    modifier = Modifier.size(14.dp),
                )
            }
            Column {
                Text(
                    text = title,
                    color = SeatSenseColors.TextPrimary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = subtitle,
                    color = SeatSenseColors.TextMuted,
                    fontSize = 11.sp,
                )
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = SeatSenseColors.BrandTealMid,
            ),
        )
    }
}
