import authMock from "../../mocks/auth.json";
import {
  ApiError,
  clearAccessToken,
  isMockEnabled,
  requestApi,
  saveAccessToken,
} from "./api.js";

type MockInbox = {
  to: string;
  subject: string;
  otp: string;
};

type OtpRequestResult = {
  status: "otp_sent";
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  mockInbox?: MockInbox;
};

type AuthUser = {
  id: number | string;
  email: string;
  display_name: string;
  created_at?: string;
  role?: string;
};

const challenges = new Map<string, { expiresAt: number; lastSentAt: number }>();

export async function requestLoginOtp(
  email: string,
): Promise<OtpRequestResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isMockEnabled()) {
    const result = await requestApi("auth/register", {
      method: "POST",
      body: { email: normalizedEmail },
      authenticated: false,
      signal: AbortSignal.timeout(65000),
    });
    return {
      status: result.status,
      expiresInSeconds: result.expires_in_seconds ?? 300,
      resendCooldownSeconds: result.resend_cooldown_seconds ?? 60,
    };
  }

  const account = authMock.accounts.find(
    (candidate) => candidate.email.toLowerCase() === normalizedEmail,
  );
  if (!account) {
    throw new ApiError(
      422,
      "email_not_allowed",
      "Email không có trong danh sách đăng nhập thử.",
    );
  }

  const now = Date.now();
  const previous = challenges.get(normalizedEmail);
  if (
    previous &&
    now - previous.lastSentAt < authMock.resendCooldownSeconds * 1000
  ) {
    throw new ApiError(
      429,
      "otp_resend_too_soon",
      "Vui lòng đợi trước khi gửi lại mã.",
    );
  }
  challenges.set(normalizedEmail, {
    expiresAt: now + authMock.otpTtlSeconds * 1000,
    lastSentAt: now,
  });

  return {
    status: "otp_sent",
    expiresInSeconds: authMock.otpTtlSeconds,
    resendCooldownSeconds: authMock.resendCooldownSeconds,
    mockInbox: {
      to: normalizedEmail,
      subject:
        "Mã xác thực đăng nhập UTH-SeatSense",
      otp: account.otp,
    },
  };
}

export async function verifyLoginOtp(
  email: string,
  otp: string,
): Promise<AuthUser> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isMockEnabled()) {
    const result = await requestApi("auth/login", {
      method: "POST",
      body: { email: normalizedEmail, otp },
      authenticated: false,
      signal: AbortSignal.timeout(65000),
    });
    saveAccessToken(result.access_token);
    return result.user;
  }

  const account = authMock.accounts.find(
    (candidate) => candidate.email.toLowerCase() === normalizedEmail,
  );
  const challenge = challenges.get(normalizedEmail);
  if (!account || !challenge) {
    throw new ApiError(
      401,
      "invalid_otp",
      "Yêu cầu mã OTP mới trước khi đăng nhập.",
    );
  }
  if (Date.now() >= challenge.expiresAt) {
    challenges.delete(normalizedEmail);
    throw new ApiError(
      401,
      "otp_expired",
      "Mã OTP đã hết hạn. Hãy gửi lại mã mới.",
    );
  }
  if (!/^\d{6}$/.test(otp) || otp !== account.otp) {
    throw new ApiError(
      401,
      "invalid_otp",
      "Mã OTP không đúng. Vui lòng kiểm tra lại.",
    );
  }

  challenges.delete(normalizedEmail);
  saveAccessToken("mock-token-" + Date.now());
  return {
    id: 1,
    email: normalizedEmail,
    display_name: account.displayName,
    created_at: new Date().toISOString(),
  };
}

export async function logout(): Promise<void> {
  try {
    if (!isMockEnabled()) {
      await requestApi("auth/logout", { method: "POST" });
    }
  } finally {
    clearAccessToken();
  }
}

export function resetAuthMock(): void {
  challenges.clear();
}
