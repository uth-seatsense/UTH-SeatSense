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
    const savedUser = globalThis.localStorage?.getItem(MOCK_USER_KEY);
    const legacyUser = globalThis.sessionStorage?.getItem(MOCK_USER_KEY);
    if (!savedUser && legacyUser) {
      globalThis.localStorage?.setItem(MOCK_USER_KEY, legacyUser);
      globalThis.sessionStorage?.removeItem(MOCK_USER_KEY);
    }
    return JSON.parse(savedUser ?? legacyUser ?? "null");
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
      globalThis.localStorage?.removeItem(MOCK_USER_KEY);
      setUser(null);
      setStatus("unauthenticated");
      setAuthError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    };
    globalThis.addEventListener?.("seatsense:unauthorized", handleUnauthorized);
    const handleStorage = (event) => {
      if (event.key === MOCK_USER_KEY) {
        if (!event.newValue) {
          setUser(null);
          setStatus("unauthenticated");
          return;
        }
        try {
          setUser(JSON.parse(event.newValue));
          setAuthError("");
          setStatus("authenticated");
        } catch {
          setUser(null);
          setStatus("unauthenticated");
        }
        return;
      }
      if (event.key === "seatsense_access_token" && !event.newValue) {
        globalThis.localStorage?.removeItem(MOCK_USER_KEY);
        setUser(null);
        setStatus("unauthenticated");
        return;
      }
      if (event.key === "seatsense_access_token" && event.newValue) {
        setStatus("loading");
        getCurrentUser()
          .then((profile) => {
            setUser(profile);
            setAuthError("");
            setStatus("authenticated");
          })
          .catch((error) => {
            setAuthError(error.message);
            setStatus("unauthenticated");
          });
      }
    };
    globalThis.addEventListener?.("storage", handleStorage);
    let active = true;
    if (!getAccessToken()) {
      return () => {
        active = false;
        globalThis.removeEventListener?.(
          "seatsense:unauthorized",
          handleUnauthorized,
        );
        globalThis.removeEventListener?.("storage", handleStorage);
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
      globalThis.removeEventListener?.("storage", handleStorage);
    };
  }, []);

  const login = useCallback(async (email, otp) => {
    const profile = await verifyLoginOtp(email, otp);
    globalThis.localStorage?.setItem(MOCK_USER_KEY, JSON.stringify(profile));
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
      globalThis.localStorage?.removeItem(MOCK_USER_KEY);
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
