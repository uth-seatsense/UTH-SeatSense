import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ApiError,
  clearAccessToken,
  getAccessToken,
  getCurrentUser,
  isMockEnabled,
} from "../services/api.js";
import {
  logout as logoutRequest,
  verifyLoginOtp,
} from "../services/authApi.ts";
import { updateProfile } from "../services/profileApi.js";

/**
 * @typedef {{ id: number|string, email: string, display_name: string, role?: string, student_code?: string|null }} AuthUser
 * @typedef {{
 *   user: AuthUser|null, status: string, authError: string,
 *   login: (email: string, otp: string) => Promise<AuthUser>,
 *   signOut: () => Promise<void>,
 *   saveProfile: (changes: {display_name: string, student_code: string|null}) => Promise<AuthUser>
 * }} AuthContextValue
 */
const AuthContext = createContext(/** @type {AuthContextValue|null} */ (null));
const MOCK_USER_KEY = "seatsense_mock_user";
function readMockUser() {
  if (!isMockEnabled()) return null;
  try {
    return JSON.parse(
      globalThis.sessionStorage?.getItem(MOCK_USER_KEY) ?? "null",
    );
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => readMockUser());
  const [status, setStatus] = useState(() =>
    getAccessToken()
      ? "loading"
      : readMockUser()
        ? "authenticated"
        : "unauthenticated",
  );
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    const handleUnauthorized = () => {
      clearAccessToken();
      globalThis.sessionStorage?.removeItem(MOCK_USER_KEY);
      setUser(null);
      setStatus("unauthenticated");
      setAuthError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    };
    globalThis.addEventListener?.("seatsense:unauthorized", handleUnauthorized);
    let active = true;
    if (!getAccessToken()) {
      return () => {
        active = false;
        globalThis.removeEventListener?.(
          "seatsense:unauthorized",
          handleUnauthorized,
        );
      };
    }

    getCurrentUser()
      .then((profile) => {
        if (active) {
          setUser(profile);
          setStatus("authenticated");
        }
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          clearAccessToken();
        } else {
          setAuthError(error.message);
        }
        setStatus("unauthenticated");
      });

    return () => {
      active = false;
      globalThis.removeEventListener?.(
        "seatsense:unauthorized",
        handleUnauthorized,
      );
    };
  }, []);

  const login = useCallback(async (email, otp) => {
    const profile = await verifyLoginOtp(email, otp);
    globalThis.sessionStorage?.setItem(MOCK_USER_KEY, JSON.stringify(profile));
    setUser(profile);
    setAuthError("");
    setStatus("authenticated");
    return profile;
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (getAccessToken()) await logoutRequest();
    } finally {
      clearAccessToken();
      globalThis.sessionStorage?.removeItem(MOCK_USER_KEY);
      setUser(null);
      setStatus("unauthenticated");
    }
  }, []);

  const saveProfile = useCallback(async (changes) => {
    const profile = await updateProfile(changes);
    setUser(profile);
    return profile;
  }, []);

  const value = useMemo(
    () => ({ user, status, authError, login, signOut, saveProfile }),
    [user, status, authError, login, signOut, saveProfile],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
