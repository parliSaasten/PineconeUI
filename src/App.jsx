import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useOutletContext,
} from "react-router-dom";
import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock3,
  Database,
  FileText,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PlugZap,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserCircle,
  X,
  Users,
  Save,
} from "lucide-react";
import {
  deleteKnowledgeDocumentByDocumentId,
  updateKnowledgeDocumentByDocumentId,
  fetchActivityLogs,
  fetchKnowledgeDocuments,
  insertActivityLog,
  insertKnowledgeDocument,
  mapSupabaseDocumentToHistoryItem,
  mapSupabaseLogToLocalLog,

  fetchBotNamespaces,
  insertBotNamespace,
  updateBotNamespace,
  deleteBotNamespace,
  mapSupabaseBotToLocalBot,
  fetchAppSettings,
  upsertAppSettings,
} from "./services/knowledgeRepository";
import {
  fetchCurrentUserProfile,
  getCurrentSession,
  signInWithEmailPassword,
  signOutUser,
  subscribeAuthStateChange,
} from "./services/authRepository";
import {
  fetchUserProfiles,
  updateUserProfile,
} from "./services/userRepository";

const STORAGE_KEYS = {
  settings: "knowledgeManagerSettings",
  history: "knowledgeUploadHistory",
  logs: "knowledgeActivityLogs",
  bots: "knowledgeBots",
};

const defaultSettings = {
  uploadWebhookUrl: import.meta.env.VITE_N8N_WEBHOOK_URL || "",
  retrievalWebhookUrl: import.meta.env.VITE_N8N_RETRIEVAL_WEBHOOK_URL || "",
  deleteWebhookUrl: import.meta.env.VITE_N8N_DELETE_WEBHOOK_URL || "",
  defaultBotName: "WAHA AI Bot",
  defaultNamespace: "waha-knowledge",
  defaultCategory: "FAQ",
  maxFileSizeMb: 10,
};

const defaultBots = [
  {
    id: "waha-ai-bot",
    name: "WAHA AI Bot",
    namespace: "waha-knowledge",
    channel: "WhatsApp",
    status: "Active",
    description: "Knowledge base untuk chatbot WhatsApp berbasis WAHA, n8n, Gemini, dan Pinecone.",
  },
];

const navItems = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { label: "Upload Knowledge", path: "/upload", icon: UploadCloud },
  { label: "Knowledge Library", path: "/library", icon: FileText },
  { label: "Retrieval Test", path: "/retrieval-test", icon: Search },
  { label: "Bot / Namespace", path: "/bots", icon: Bot },
  { label: "Activity Logs", path: "/logs", icon: Activity },
  {
  label: "User Management",
  path: "/users",
  icon: Users,
  roles: ["Admin"],
  },
  { label: "Settings", path: "/settings", icon: Settings2 },
  
];
const ROLE_ACCESS = {
  Admin: ["/dashboard", "/upload", "/library", "/retrieval-test", "/bots", "/logs", "/users", "/settings"],
  Uploader: ["/dashboard", "/upload", "/library", "/retrieval-test", "/logs"],
  Viewer: ["/dashboard", "/library", "/retrieval-test"],
};

function getUserRole(profile) {
  return profile?.role || "Viewer";
}

function canAccessRoute(role, path) {
  const allowedRoutes = ROLE_ACCESS[role] || ROLE_ACCESS.Viewer;
  return allowedRoutes.includes(path);
}

function getPermissions(role) {
  const normalizedRole = role || "Viewer";

  return {
    role: normalizedRole,
    isAdmin: normalizedRole === "Admin",
    canUpload: ["Admin", "Uploader"].includes(normalizedRole),
    canReindex: ["Admin", "Uploader"].includes(normalizedRole),
    canDeleteKnowledge: normalizedRole === "Admin",
    canManageBots: normalizedRole === "Admin",
    canManageSettings: normalizedRole === "Admin",
    canViewLogs: ["Admin", "Uploader"].includes(normalizedRole),
  };
}


function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function safeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

async function safeReadResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  const responseText = await response.text();

  if (!responseText) {
    return {};
  }

  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(responseText);
    } catch {
      return { message: responseText };
    }
  }

  try {
    return JSON.parse(responseText);
  } catch {
    return { message: responseText };
  }
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value || ""
  );
}

function RoleRoute({ role, path, children }) {
  if (!canAccessRoute(role, path)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  const loadProfileForSession = async (currentSession) => {
    if (!currentSession?.user?.id) {
      setProfile(null);
      return null;
    }

    const currentProfile = await fetchCurrentUserProfile(currentSession.user.id);
    setProfile(currentProfile);
    return currentProfile;
  };

  useEffect(() => {
    let isMounted = true;

    async function initializeAuth() {
      try {
        setAuthLoading(true);
        const currentSession = await getCurrentSession();

        if (!isMounted) return;

        setSession(currentSession);

        if (currentSession) {
          await loadProfileForSession(currentSession);
        }

        setAuthError(null);
      } catch (error) {
        console.error("Gagal inisialisasi auth:", error);
        if (isMounted) setAuthError(error.message || "Gagal memuat session user.");
      } finally {
        if (isMounted) setAuthLoading(false);
      }
    }

    initializeAuth();

    const subscription = subscribeAuthStateChange(async (nextSession) => {
      if (!isMounted) return;

      setSession(nextSession);

      if (nextSession) {
        try {
          await loadProfileForSession(nextSession);
          setAuthError(null);
        } catch (error) {
          console.error("Gagal load profile user:", error);
          setAuthError(error.message || "Gagal memuat profile user.");
        }
      } else {
        setProfile(null);
      }
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe?.();
    };
  }, []);

  const handleLogin = async ({ email, password }) => {
    setAuthError(null);

    const data = await signInWithEmailPassword(email, password);
    setSession(data.session);

    if (data.session) {
      await loadProfileForSession(data.session);
    }

    return data;
  };

  const handleLogout = async () => {
    await signOutUser();
    setSession(null);
    setProfile(null);
  };

  if (authLoading) {
    return <AuthLoadingPage />;
  }

  if (!session) {
    return <LoginPage onLogin={handleLogin} initialError={authError} />;
  }

  if (authError && !profile) {
    return (
      <AccountBlockedPage
        title="Profile tidak ditemukan"
        message={authError}
        onLogout={handleLogout}
      />
    );
  }

  if (profile?.status !== "Active") {
    return (
      <AccountBlockedPage
        title="Account Inactive"
        message="Akun kamu belum aktif atau sudah dinonaktifkan. Hubungi administrator portal."
        onLogout={handleLogout}
      />
    );
  }

  const role = getUserRole(profile);

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell session={session} profile={profile} onLogout={handleLogout} />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route
            path="/upload"
            element={
              <RoleRoute role={role} path="/upload">
                <UploadKnowledgePage />
              </RoleRoute>
            }
          />
          <Route
            path="/library"
            element={
              <RoleRoute role={role} path="/library">
                <KnowledgeLibraryPage />
              </RoleRoute>
            }
          />
          <Route
            path="/retrieval-test"
            element={
              <RoleRoute role={role} path="/retrieval-test">
                <RetrievalTestPage />
              </RoleRoute>
            }
          />
          <Route
            path="/bots"
            element={
              <RoleRoute role={role} path="/bots">
                <BotNamespacePage />
              </RoleRoute>
            }
          />
          <Route
            path="/logs"
            element={
              <RoleRoute role={role} path="/logs">
                <ActivityLogsPage />
              </RoleRoute>
            }
          />
          <Route
            path="/users"
            element={
              <RoleRoute role={role} path="/users">
                <UserManagementPage />
              </RoleRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <RoleRoute role={role} path="/settings">
                <SettingsPage />
              </RoleRoute>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

function AuthLoadingPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-200">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
        <p className="text-lg font-semibold">Loading session...</p>
        <p className="mt-2 text-sm text-slate-400">Memvalidasi Supabase Auth dan user profile.</p>
      </div>
    </div>
  );
}

function LoginPage({ onLogin, initialError }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError || null);

  useEffect(() => {
    setError(initialError || null);
  }, [initialError]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Email dan password wajib diisi.");
      return;
    }

    try {
      setLoading(true);
      await onLogin({ email: email.trim(), password });
    } catch (err) {
      setError(err?.message || "Login gagal. Cek email dan password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 px-5 py-10 text-slate-100">
      <div className="mx-auto grid min-h-[calc(100vh-5rem)] max-w-6xl items-center gap-8 lg:grid-cols-[1fr_0.85fr]">
        <div>
          <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-400/20">
            <Bot className="h-8 w-8" />
          </div>
          <p className="text-sm font-semibold uppercase tracking-[0.3em] text-cyan-200">Knowledge AI Manager</p>
          <h1 className="mt-4 max-w-2xl text-4xl font-bold leading-tight md:text-5xl">
            Secure Knowledge Operations Portal
          </h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-slate-400">
            Login untuk mengelola upload knowledge, retrieval validation, re-index, delete vector, namespace bot, dan analytics berbasis Supabase.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="font-semibold text-cyan-100">Admin</p>
              <p className="mt-1 text-xs text-slate-400">Full access</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="font-semibold text-emerald-100">Uploader</p>
              <p className="mt-1 text-xs text-slate-400">Upload & re-index</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="font-semibold text-slate-100">Viewer</p>
              <p className="mt-1 text-xs text-slate-400">View & test retrieval</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl">
          <div className="mb-6">
            <h2 className="text-2xl font-bold">Sign in</h2>
            <p className="mt-1 text-sm text-slate-400">Gunakan user yang sudah dibuat di Supabase Auth.</p>
          </div>

          <div className="space-y-4">
            <Field label="Email">
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="input"
                placeholder="admin@example.com"
                autoComplete="email"
              />
            </Field>

            <Field label="Password">
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input"
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </Field>

            {error && <ErrorBox message={error} />}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AccountBlockedPage({ title, message, onLogout }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
      <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-white/[0.04] p-6 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-400/10 text-rose-200">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">{message}</p>
        <button
          onClick={onLogout}
          className="mt-6 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-300"
        >
          Back to Login
        </button>
      </div>
    </div>
  );
}

function AccessDeniedPage({ title = "Access denied", description = "Role kamu tidak memiliki akses ke halaman atau action ini." }) {
  return (
    <PageMotion>
      <div className="rounded-3xl border border-amber-300/20 bg-amber-300/10 p-6 text-amber-100">
        <div className="mb-3 flex items-center gap-2 font-semibold">
          <AlertCircle className="h-5 w-5" />
          {title}
        </div>
        <p className="text-sm leading-6 text-amber-50/80">{description}</p>
      </div>
    </PageMotion>
  );
}

function AppShell({ session, profile, onLogout }) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [settings, setSettings] = useState(() => ({
    ...defaultSettings,
    ...readStorage(STORAGE_KEYS.settings, {}),
  }));
  const [history, setHistory] = useState(() => readStorage(STORAGE_KEYS.history, []));
  const [logs, setLogs] = useState(() => readStorage(STORAGE_KEYS.logs, []));
  const [bots, setBots] = useState(() => readStorage(STORAGE_KEYS.bots, defaultBots));
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [databaseError, setDatabaseError] = useState(null);

  const refreshApplicationData = async (options = {}) => {
    const { showLoading = false } = options;

    try {
      if (showLoading) setIsBootstrapping(true);

      const [documents, activityLogs, botNamespaces, appSettings] = await Promise.all([
        fetchKnowledgeDocuments(),
        fetchActivityLogs(),
        fetchBotNamespaces(),
        fetchAppSettings(),
      ]);

      const mappedDocuments = documents.map(mapSupabaseDocumentToHistoryItem);
      const mappedLogs = activityLogs.map(mapSupabaseLogToLocalLog);
      const mappedBots = botNamespaces.map(mapSupabaseBotToLocalBot);
      const mappedSettings = {
        ...defaultSettings,
        ...readStorage(STORAGE_KEYS.settings, {}),
        ...(appSettings || {}),
      };

      setHistory(mappedDocuments);
      setLogs(mappedLogs);
      setBots(mappedBots);
      setSettings(mappedSettings);

      writeStorage(STORAGE_KEYS.history, mappedDocuments);
      writeStorage(STORAGE_KEYS.logs, mappedLogs);
      writeStorage(STORAGE_KEYS.bots, mappedBots);
      writeStorage(STORAGE_KEYS.settings, mappedSettings);

      setDatabaseError(null);

      return {
        documents: mappedDocuments,
        logs: mappedLogs,
        bots: mappedBots,
        settings: mappedSettings,
      };
    } catch (error) {
      console.error("Gagal refresh data dari Database:", error);
      setDatabaseError(
        error.message || "Gagal refresh data dari Database. Menggunakan localStorage sebagai fallback."
      );
      throw error;
    } finally {
      if (showLoading) setIsBootstrapping(false);
    }
  };

  useEffect(() => {
    refreshApplicationData({ showLoading: true }).catch(() => {
      // Fallback data tetap berasal dari localStorage state awal.
    });
  }, []);

  const addLog = async (type, message, detail = {}) => {
    const actor = {
      userId: session?.user?.id || profile?.id || null,
      userEmail: profile?.email || session?.user?.email || null,
      userRole: profile?.role || "Viewer",
    };

    const item = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      type,
      message,
      detail,
      ...actor,
      createdAt: new Date().toISOString(),
    };

    setLogs((current) => {
      const next = [item, ...current].slice(0, 100);
      writeStorage(STORAGE_KEYS.logs, next);
      return next;
    });

    try {
      const inserted = await insertActivityLog(type, message, detail, actor);
      const mapped = mapSupabaseLogToLocalLog(inserted);

      setLogs((current) => {
        const withoutTemp = current.filter((log) => log.id !== item.id);
        const next = [mapped, ...withoutTemp].slice(0, 100);
        writeStorage(STORAGE_KEYS.logs, next);
        return next;
      });
    } catch (error) {
      console.error("Gagal insert activity log ke Supabase:", error);
    }
  };

  const updateSettings = async (nextSettings) => {
    const mergedSettings = {
      ...settings,
      ...nextSettings,
    };

    setSettings(mergedSettings);
    writeStorage(STORAGE_KEYS.settings, mergedSettings);

    try {
      const savedSettings = await upsertAppSettings(mergedSettings);
      const finalSettings = {
        ...defaultSettings,
        ...(savedSettings || mergedSettings),
      };

      setSettings(finalSettings);
      writeStorage(STORAGE_KEYS.settings, finalSettings);

      return finalSettings;
    } catch (error) {
      console.error("Gagal save settings ke Supabase:", error);
      throw error;
    }
  };

  const addHistoryItem = async (item) => {
    setHistory((current) => {
      const next = [item, ...current].slice(0, 100);
      writeStorage(STORAGE_KEYS.history, next);
      return next;
    });

    try {
      const inserted = await insertKnowledgeDocument(item);
      const mapped = mapSupabaseDocumentToHistoryItem(inserted);

      setHistory((current) => {
        const withoutTemp = current.filter((doc) => doc.id !== item.id);
        const next = [mapped, ...withoutTemp].slice(0, 100);
        writeStorage(STORAGE_KEYS.history, next);
        return next;
      });
    } catch (error) {
      console.error("Gagal insert knowledge document ke Supabase:", error);
    }
  };

  const updateHistoryItem = async (id, updates, options = {}) => {
    const previousHistory = history;
    const currentItem = history.find((item) => item.id === id);

    if (!currentItem) {
      throw new Error("Document tidak ditemukan di Knowledge Library.");
    }

    const nextItem = {
      ...currentItem,
      ...updates,
    };

    setHistory((current) => {
      const next = current.map((item) => (item.id === id ? nextItem : item));
      writeStorage(STORAGE_KEYS.history, next);
      return next;
    });

    const shouldUpdateDatabase = options.updateDatabase !== false;

    if (shouldUpdateDatabase && nextItem.documentId) {
      try {
        const updated = await updateKnowledgeDocumentByDocumentId(
          nextItem.documentId,
          nextItem
        );
        const mapped = mapSupabaseDocumentToHistoryItem(updated);

        setHistory((current) => {
          const next = current.map((item) =>
            item.id === id || item.documentId === mapped.documentId ? mapped : item
          );
          writeStorage(STORAGE_KEYS.history, next);
          return next;
        });

        return mapped;
      } catch (error) {
        setHistory(previousHistory);
        writeStorage(STORAGE_KEYS.history, previousHistory);
        console.error("Gagal update knowledge document di Supabase:", error);
        throw error;
      }
    }

    return nextItem;
  };

  const removeHistoryItem = async (id, options = {}) => {
    const currentItem = history.find((item) => item.id === id);
    const documentId = options.documentId || currentItem?.documentId;
    const shouldDeleteFromDatabase = options.deleteFromDatabase !== false;

    setHistory((current) => {
      const next = current.filter((item) => item.id !== id);
      writeStorage(STORAGE_KEYS.history, next);
      return next;
    });

    if (shouldDeleteFromDatabase && documentId) {
      try {
        await deleteKnowledgeDocumentByDocumentId(documentId);
      } catch (error) {
        console.error("Gagal delete knowledge document dari Supabase:", error);
      }
    }
  };

  const clearHistory = () => {
    writeStorage(STORAGE_KEYS.history, []);
    setHistory([]);
    addLog("clear-history", "Local upload history cleared.");
  };

  const upsertBot = async (bot) => {
    const existingBot = bots.find(
      (item) => item.id === bot.id || item.namespace === bot.namespace
    );

    const optimisticBot = {
      ...existingBot,
      ...bot,
      id:
        existingBot?.id ||
        bot.id ||
        `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      status: bot.status || existingBot?.status || "Active",
      createdAt: existingBot?.createdAt || new Date().toISOString(),
    };

    setBots((current) => {
      const exists = current.some((item) => item.id === optimisticBot.id);
      const next = exists
        ? current.map((item) => (item.id === optimisticBot.id ? optimisticBot : item))
        : [optimisticBot, ...current];

      writeStorage(STORAGE_KEYS.bots, next);
      return next;
    });

    try {
      let saved;

      if (existingBot?.id && isUuid(existingBot.id)) {
        saved = await updateBotNamespace(existingBot.id, optimisticBot);
      } else {
        saved = await insertBotNamespace(optimisticBot);
      }

      const mapped = mapSupabaseBotToLocalBot(saved);

      setBots((current) => {
        const replaced = current.map((item) =>
          item.id === optimisticBot.id || item.namespace === mapped.namespace
            ? mapped
            : item
        );

        const hasMapped = replaced.some((item) => item.id === mapped.id);
        const next = hasMapped ? replaced : [mapped, ...replaced];

        writeStorage(STORAGE_KEYS.bots, next);
        return next;
      });

      addLog("bot-upsert", `Bot namespace saved: ${mapped.name}`, {
        namespace: mapped.namespace,
        channel: mapped.channel,
      });

      return mapped;
    } catch (error) {
      console.error("Gagal save bot namespace ke Supabase:", error);
      throw error;
    }
  };

  const removeBot = async (id) => {
    const target = bots.find((bot) => bot.id === id);
    if (!target) return true;

    const previousBots = bots;

    setBots((current) => {
      const next = current.filter((bot) => bot.id !== id);
      writeStorage(STORAGE_KEYS.bots, next);
      return next;
    });

    try {
      if (isUuid(id)) {
        await deleteBotNamespace(id);
      }

      addLog("bot-delete", `Bot namespace deleted: ${target.name}`, {
        namespace: target.namespace,
        channel: target.channel,
      });

      return true;
    } catch (error) {
      setBots(previousBots);
      writeStorage(STORAGE_KEYS.bots, previousBots);
      console.error("Gagal delete bot namespace dari Supabase:", error);
      throw error;
    }
  };

  const permissions = getPermissions(profile?.role);

  const context = {
    userProfile: profile,
    settings,
    updateSettings,
    history,
    addHistoryItem,
    updateHistoryItem,
    removeHistoryItem,
    clearHistory,
    logs,
    addLog,
    bots,
    upsertBot,
    removeBot,
    refreshApplicationData,
    isBootstrapping,
    databaseError,
    currentUser: session?.user || null,
    profile,
    permissions,
    onLogout,
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="flex min-h-screen">
        <Sidebar open={sidebarOpen} onToggle={() => setSidebarOpen((value) => !value)} profile={profile} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onMenu={() => setSidebarOpen((value) => !value)} profile={profile} onLogout={onLogout} />
          <main className="flex-1 px-5 py-6 lg:px-8">
            {databaseError && (
              <div className="mb-5 rounded-2xl border border-amber-300/20 bg-amber-300/10 p-4 text-sm text-amber-100">
                {databaseError}
              </div>
            )}
            {isBootstrapping && (
              <div className="mb-5 rounded-2xl border border-cyan-300/20 bg-cyan-300/10 p-4 text-sm text-cyan-100">
                Loading data from Supabase...
              </div>
            )}
            <Outlet context={context} />
          </main>
        </div>
      </div>
    </div>
  );
}

function useAppContext() {
  return useOutletContext();
}

function Sidebar({ open, onToggle, profile }) {
  const role = getUserRole(profile);
  const visibleNavItems = navItems.filter((item) => canAccessRoute(role, item.path));

  return (
    <aside className={`${open ? "w-72" : "w-20"} hidden shrink-0 border-r border-white/10 bg-slate-950/95 px-4 py-5 transition-all duration-300 lg:block`}>
      <div className="mb-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-400/20">
            <Bot className="h-6 w-6" />
          </div>
          {open && (
            <div>
              <p className="text-sm font-bold leading-tight">Knowledge AI</p>
              <p className="text-xs text-slate-400">Manager Portal</p>
            </div>
          )}
        </div>
        {open && (
          <button onClick={onToggle} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white">
            <PanelLeftClose className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="space-y-2">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition ${
                  isActive
                    ? "bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-400/20"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              {open && <span>{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      {open && (
        <div className="mt-8 rounded-3xl border border-cyan-400/20 bg-cyan-400/10 p-4 text-sm text-cyan-100">
          <p className="font-semibold">MVP Status</p>
          <p className="mt-2 text-xs leading-5 text-cyan-100/80">TXT dan PDF text/selectable sudah support. PDF scan butuh OCR tambahan.</p>
        </div>
      )}
    </aside>
  );
}

function Topbar({ onMenu, profile, onLogout }) {
  const location = useLocation();
  const current = navItems.find((item) => item.path === location.pathname);
  const role = getUserRole(profile);

  return (
    <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/80 px-5 py-4 backdrop-blur lg:px-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button onClick={onMenu} className="rounded-xl border border-white/10 p-2 text-slate-300 hover:bg-white/10 lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-200">WAHA AI Knowledge Manager</p>
            <h1 className="text-xl font-bold md:text-2xl">{current?.label || "Dashboard"}</h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-slate-300 md:flex">
            <UserCircle className="h-5 w-5 text-cyan-200" />
            <div className="text-right">
              <p className="max-w-52 truncate text-sm font-semibold text-slate-100">
                {profile?.full_name || profile?.email || "User"}
              </p>
              <p className="text-xs text-slate-400">{role}</p>
            </div>
          </div>

          <button
            onClick={onLogout}
            className="inline-flex items-center gap-2 rounded-2xl border border-white/10 px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function PageMotion({ children }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      {children}
    </motion.div>
  );
}

function DashboardPage() {
  const { history, bots, logs, refreshApplicationData, isBootstrapping } = useAppContext();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(null);

  const analytics = useMemo(() => {
    const documents = Array.isArray(history) ? history : [];
    const activityLogs = Array.isArray(logs) ? logs : [];
    const botList = Array.isArray(bots) ? bots : [];

    const totalDocuments = documents.length;
    const totalChunks = documents.reduce((sum, item) => sum + safeNumber(item.chunks), 0);
    const totalVectors = documents.reduce((sum, item) => sum + safeNumber(item.vectors), 0);
    const totalSize = documents.reduce((sum, item) => sum + safeNumber(item.fileSize), 0);
    const totalTextLength = documents.reduce((sum, item) => sum + safeNumber(item.textLength), 0);

    const namespaceMap = documents.reduce((acc, item) => {
      const key = item.namespace || "Unassigned";
      acc[key] = acc[key] || { name: key, documents: 0, chunks: 0, size: 0 };
      acc[key].documents += 1;
      acc[key].chunks += safeNumber(item.chunks);
      acc[key].size += safeNumber(item.fileSize);
      return acc;
    }, {});

    botList.forEach((bot) => {
      const key = bot.namespace || "Unassigned";
      if (!namespaceMap[key]) {
        namespaceMap[key] = { name: key, documents: 0, chunks: 0, size: 0 };
      }
    });

    const categoryMap = documents.reduce((acc, item) => {
      const key = item.category || "Uncategorized";
      acc[key] = acc[key] || { name: key, documents: 0, chunks: 0, size: 0 };
      acc[key].documents += 1;
      acc[key].chunks += safeNumber(item.chunks);
      acc[key].size += safeNumber(item.fileSize);
      return acc;
    }, {});

    const statusMap = documents.reduce((acc, item) => {
      const key = item.status || "unknown";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const sortedDocuments = [...documents].sort(
      (a, b) => new Date(b.uploadedAt || 0) - new Date(a.uploadedAt || 0)
    );

    const sortedLogs = [...activityLogs].sort(
      (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );

    const uploadLogs = sortedLogs.filter((log) =>
      String(log.type || "").toLowerCase().includes("upload") ||
      String(log.message || "").toLowerCase().includes("upload")
    );

    const deleteLogs = sortedLogs.filter((log) =>
      String(log.type || "").toLowerCase().includes("delete") ||
      String(log.message || "").toLowerCase().includes("hapus")
    );

    const reindexLogs = sortedLogs.filter((log) =>
      String(log.type || "").toLowerCase().includes("reindex") ||
      String(log.message || "").toLowerCase().includes("re-index")
    );

    return {
      totalDocuments,
      totalChunks,
      totalVectors,
      totalSize,
      totalTextLength,
      totalNamespaces: Object.keys(namespaceMap).length || botList.length,
      totalBots: botList.length,
      lastUpload: sortedDocuments[0],
      recentDocuments: sortedDocuments.slice(0, 5),
      recentLogs: sortedLogs.slice(0, 8),
      documentsByCategory: Object.values(categoryMap).sort((a, b) => b.documents - a.documents),
      documentsByNamespace: Object.values(namespaceMap).sort((a, b) => b.documents - a.documents),
      statusMap,
      uploadCount: uploadLogs.length,
      deleteCount: deleteLogs.length,
      reindexCount: reindexLogs.length,
    };
  }, [history, bots, logs]);

  const handleRefresh = async () => {
    setRefreshError(null);
    try {
      setIsRefreshing(true);
      await refreshApplicationData?.({ showLoading: false });
    } catch (error) {
      setRefreshError(error.message || "Gagal refresh dashboard dari Supabase.");
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <PageMotion>
      <div className="mb-6 flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-sm font-semibold text-cyan-200">Supabase Analytics</p>
          <h2 className="mt-1 text-2xl font-bold">Knowledge Operations Dashboard</h2>
          <p className="mt-1 text-sm leading-6 text-slate-400">
            Ringkasan dokumen, namespace, kategori, ukuran file, dan aktivitas terbaru dari database.
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing || isBootstrapping}
          className="inline-flex items-center justify-center gap-2 rounded-2xl border border-cyan-300/20 bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing || isBootstrapping ? "animate-spin" : ""}`} />
          {isRefreshing || isBootstrapping ? "Refreshing..." : "Refresh Data"}
        </button>
      </div>

      {refreshError && <div className="mb-5"><ErrorBox message={refreshError} /></div>}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatPanel
          icon={<FileText />}
          label="Total Documents"
          value={analytics.totalDocuments}
          hint="From knowledge_documents"
        />
        <StatPanel
          icon={<Layers />}
          label="Total Chunks"
          value={analytics.totalChunks || "-"}
          hint={`${analytics.totalVectors || 0} vector(s)`}
        />
        <StatPanel
          icon={<Database />}
          label="Namespaces"
          value={analytics.totalNamespaces || "-"}
          hint={`${analytics.totalBots} configured bot(s)`}
        />
        <StatPanel
          icon={<Clock3 />}
          label="Last Upload"
          value={analytics.lastUpload ? formatDate(analytics.lastUpload.uploadedAt) : "-"}
          hint={analytics.lastUpload?.fileName || "No upload yet"}
        />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatPanel
          icon={<Database />}
          label="Total File Size"
          value={formatBytes(analytics.totalSize)}
          hint="Uploaded knowledge size"
        />
        <StatPanel
          icon={<FileText />}
          label="Text Length"
          value={analytics.totalTextLength || "-"}
          hint="Extracted characters"
        />
        <StatPanel
          icon={<UploadCloud />}
          label="Upload Activity"
          value={analytics.uploadCount}
          hint="Recorded activity logs"
        />
        <StatPanel
          icon={<RefreshCw />}
          label="Re-index Activity"
          value={analytics.reindexCount}
          hint={`${analytics.deleteCount} delete activity`}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
        <Card title="Documents by Namespace" description="Distribusi dokumen berdasarkan namespace/bot knowledge segmentation.">
          {analytics.documentsByNamespace.length === 0 ? (
            <EmptyState title="Belum ada namespace" description="Buat bot namespace atau upload knowledge terlebih dahulu." />
          ) : (
            <div className="space-y-3">
              {analytics.documentsByNamespace.map((item) => (
                <DashboardMetricRow
                  key={item.name}
                  title={item.name}
                  subtitle={`${item.documents} document(s) • ${item.chunks || 0} chunk(s) • ${formatBytes(item.size)}`}
                  value={item.documents}
                  total={Math.max(analytics.totalDocuments, 1)}
                />
              ))}
            </div>
          )}
        </Card>

        <Card title="Documents by Category" description="Distribusi kategori knowledge yang sudah di-upload.">
          {analytics.documentsByCategory.length === 0 ? (
            <EmptyState title="Belum ada kategori" description="Upload document dengan metadata category terlebih dahulu." />
          ) : (
            <div className="space-y-3">
              {analytics.documentsByCategory.map((item) => (
                <DashboardMetricRow
                  key={item.name}
                  title={item.name}
                  subtitle={`${item.documents} document(s) • ${item.chunks || 0} chunk(s) • ${formatBytes(item.size)}`}
                  value={item.documents}
                  total={Math.max(analytics.totalDocuments, 1)}
                />
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card title="Recent Knowledge Documents" description="Dokumen terakhir berdasarkan uploaded_at di Supabase.">
          {analytics.recentDocuments.length === 0 ? (
            <EmptyState title="Belum ada dokumen" description="Upload knowledge pertama akan muncul di sini." />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/[0.04] text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Document</th>
                    <th className="px-4 py-3">Namespace</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Chunks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {analytics.recentDocuments.map((document) => (
                    <tr key={document.id || document.documentId} className="bg-slate-900/50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-100">{document.sourceName || document.fileName || "Untitled"}</p>
                        <p className="mt-1 text-xs text-slate-500">{formatDate(document.uploadedAt)}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{document.namespace || "-"}</td>
                      <td className="px-4 py-3 text-slate-300">{document.category || "-"}</td>
                      <td className="px-4 py-3 text-slate-300">{document.chunks ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Recent Activity" description="Aktivitas terbaru dari upload, re-index, delete, bot, dan settings.">
          {analytics.recentLogs.length === 0 ? (
            <EmptyState title="Belum ada activity" description="Upload knowledge pertama akan muncul di sini." />
          ) : (
            <div className="space-y-3">
              {analytics.recentLogs.map((log) => (
                <ActivityRow key={log.id} log={log} />
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <Card title="Document Status" description="Status dokumen berdasarkan field status di knowledge_documents.">
          {Object.keys(analytics.statusMap).length === 0 ? (
            <EmptyState title="Belum ada status" description="Status akan muncul setelah ada dokumen." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(analytics.statusMap).map(([status, count]) => (
                <div key={status} className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{status}</p>
                  <p className="mt-2 text-2xl font-bold">{count}</p>
                  <p className="mt-1 text-xs text-slate-400">document(s)</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Operational Notes" description="Catatan kesiapan produk berdasarkan data yang sudah masuk.">
          <div className="space-y-3 text-sm text-slate-300">
            <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4">
              <p className="font-semibold text-emerald-100">Database persistence sudah aktif</p>
              <p className="mt-1 text-emerald-50/80">
                Documents, logs, bot namespaces, dan settings sudah bisa dibaca ulang dari Supabase.
              </p>
            </div>
            <div className="rounded-2xl border border-cyan-400/20 bg-cyan-400/10 p-4">
              <p className="font-semibold text-cyan-100">Dashboard sekarang data-driven</p>
              <p className="mt-1 text-cyan-50/80">
                Angka dashboard dihitung dari state hasil fetch Supabase, bukan hardcoded UI.
              </p>
            </div>
            <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 p-4">
              <p className="font-semibold text-amber-100">Production note</p>
              <p className="mt-1 text-amber-50/80">
                RLS development masih terbuka untuk anon. Nanti wajib diganti dengan auth dan role-based policy.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </PageMotion>
  );
}

function DashboardMetricRow({ title, subtitle, value, total }) {
  const percentage = total > 0 ? Math.min(100, Math.round((safeNumber(value) / total) * 100)) : 0;

  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-semibold">{title}</p>
          <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
        </div>
        <div className="rounded-2xl bg-cyan-400/10 px-4 py-2 font-semibold text-cyan-200">
          {value}
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-cyan-300" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function UploadKnowledgePage() {
  const fileInputRef = useRef(null);
  const { settings, bots, addHistoryItem, addLog, permissions } = useAppContext();

  const [webhookUrl, setWebhookUrl] = useState(settings.uploadWebhookUrl);
  const [botName, setBotName] = useState(settings.defaultBotName);
  const [namespace, setNamespace] = useState(settings.defaultNamespace);
  const [sourceName, setSourceName] = useState("");
  const [category, setCategory] = useState(settings.defaultCategory);
  const [tags, setTags] = useState("");
  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const activeBots = useMemo(
    () => (bots || []).filter((bot) => (bot.status || "Active") === "Active"),
    [bots]
  );

  useEffect(() => {
    setWebhookUrl((current) => current || settings.uploadWebhookUrl || "");
    setBotName((current) => current || settings.defaultBotName || "WAHA AI Bot");
    setNamespace((current) =>
      !current || current === defaultSettings.defaultNamespace
        ? settings.defaultNamespace || current || "waha-knowledge"
        : current
    );
    setCategory((current) =>
      !current || current === defaultSettings.defaultCategory
        ? settings.defaultCategory || current || "FAQ"
        : current
    );
  }, [settings]);

  const totalSize = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);

  const handleBotSelection = (botId) => {
    const selectedBot = activeBots.find((bot) => bot.id === botId);
    if (!selectedBot) return;

    setBotName(selectedBot.name || "");
    setNamespace(selectedBot.namespace || "");
    setError(null);
  };

  const normalizeFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    const filtered = incoming.filter((file) => {
      const extension = file.name.toLowerCase().split(".").pop();
      const allowedExtension = ["pdf", "txt"].includes(extension);
      const allowedMimeType = ["application/pdf", "text/plain"].includes(file.type);
      return allowedExtension || allowedMimeType;
    });

    if (filtered.length === 0) {
      setError("Format file belum didukung. Gunakan PDF text/selectable atau TXT.");
      return;
    }

    const maxBytes = safeNumber(settings.maxFileSizeMb) * 1024 * 1024;
    if (maxBytes > 0 && filtered[0].size > maxBytes) {
      setError(`Ukuran file melebihi limit ${settings.maxFileSizeMb} MB.`);
      return;
    }

    setError(null);
    setFiles(filtered.slice(0, 1));

    if (!sourceName.trim() && filtered[0]?.name) {
      setSourceName(filtered[0].name.replace(/\.[^/.]+$/, ""));
    }
  };

  const resetUploadForm = () => {
    setFiles([]);
    setSourceName("");
    setTags("");
    setResult(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleUpload = async () => {
    setResult(null);
    setError(null);

    if (!webhookUrl || !webhookUrl.startsWith("http")) {
      setError("Webhook URL n8n belum valid.");
      return;
    }

    if (files.length === 0) {
      setError("Upload minimal 1 file knowledge.");
      return;
    }

    const selectedFile = files[0];
    const documentId =
      typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${selectedFile.name}`;
    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("documentId", documentId);
    formData.append("botName", botName);
    formData.append("namespace", namespace);
    formData.append("sourceName", sourceName || selectedFile.name);
    formData.append("category", category);
    formData.append("tags", tags);
    formData.append("uploadedAt", new Date().toISOString());

    try {
      setIsUploading(true);
      const response = await fetch(webhookUrl, { method: "POST", body: formData });
      const payload = await safeReadResponse(response);

      if (!response.ok) throw new Error(payload?.message || "Upload gagal diproses oleh n8n.");

      const successResult = {
        status: payload?.status || "success",
        message: payload?.message || "Knowledge berhasil dikirim ke n8n untuk diproses ke Pinecone.",
        namespace: payload?.namespace || namespace,
        sourceName: payload?.sourceName || sourceName || selectedFile.name,
        fileName: payload?.fileName || selectedFile.name,
        category: payload?.category || category,
        chunks: payload?.chunks,
        vectors: payload?.vectors,
        textLength: payload?.textLength,
        documentId: payload?.documentId || documentId,
      };

      setResult(successResult);
      await addHistoryItem({
        id: `${Date.now()}-${selectedFile.name}`,
        ...successResult,
        fileSize: selectedFile.size,
        fileType: selectedFile.type || "unknown",
        botName,
        tags,
        uploadedAt: new Date().toISOString(),
      });
      addLog("upload-success", `Knowledge uploaded: ${successResult.fileName}`, successResult);
    } catch (err) {
      const message = err?.message || "Terjadi error saat upload knowledge.";
      setError(message);
      addLog("upload-failed", message, { fileName: files[0]?.name });
    } finally {
      setIsUploading(false);
    }
  };

  if (!permissions?.canUpload) {
    return (
      <AccessDeniedPage
        title="Upload access denied"
        description="Role kamu tidak memiliki akses untuk upload knowledge. Hubungi Admin jika membutuhkan akses Uploader."
      />
    );
  }

  return (
    <PageMotion>
      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <Card title="Upload Knowledge" description="Upload PDF text/selectable atau TXT ke Pinecone melalui workflow n8n.">
          <div
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => { event.preventDefault(); setIsDragging(false); }}
            onDrop={(event) => { event.preventDefault(); setIsDragging(false); normalizeFiles(event.dataTransfer.files); }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex min-h-80 cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition ${isDragging ? "border-cyan-300 bg-cyan-300/10" : "border-slate-700 bg-slate-900/70 hover:border-cyan-500/70 hover:bg-slate-900"}`}
          >
            <input ref={fileInputRef} type="file" className="hidden" accept=".pdf,.txt" onChange={(event) => normalizeFiles(event.target.files)} />
            <div className="mb-5 rounded-3xl bg-cyan-400/10 p-5 text-cyan-200"><UploadCloud className="h-12 w-12" /></div>
            <h3 className="text-xl font-semibold">Drag & drop file di sini</h3>
            <p className="mt-2 max-w-lg text-sm leading-6 text-slate-400">File dikirim sebagai multipart/form-data dengan field name <span className="font-semibold text-cyan-200">file</span>. Credential Pinecone dan Gemini tetap aman di n8n.</p>
          </div>

          {files.length > 0 && (
            <div className="mt-5 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
              {files.map((file) => (
                <div key={`${file.name}-${file.size}`} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="rounded-2xl bg-white/10 p-3"><FileText className="h-5 w-5 text-cyan-200" /></div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{file.name}</p>
                      <p className="text-sm text-slate-400">{formatBytes(file.size)} · {file.type || "unknown"}</p>
                    </div>
                  </div>
                  <button onClick={() => setFiles([])} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
                </div>
              ))}
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-slate-400">
                <MiniResult label="Selected Files" value={files.length} />
                <MiniResult label="Total Size" value={formatBytes(totalSize)} />
              </div>
            </div>
          )}
        </Card>

        <Card title="Indexing Configuration" description="Metadata akan ikut disimpan untuk filtering dan audit knowledge.">
          <div className="space-y-4">
            {activeBots.length > 0 && (
              <Field label="Use Bot / Namespace Preset">
                <select
                  value=""
                  onChange={(event) => handleBotSelection(event.target.value)}
                  className="input"
                >
                  <option value="">Pilih preset bot / namespace...</option>
                  {activeBots.map((bot) => (
                    <option key={bot.id} value={bot.id}>
                      {bot.name} — {bot.namespace}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="n8n Upload Webhook URL"><input value={webhookUrl || ""} onChange={(event) => setWebhookUrl(event.target.value)} className="input" /></Field>
            <Field label="Bot Name"><input value={botName || ""} onChange={(event) => setBotName(event.target.value)} className="input" /></Field>
            <Field label="Pinecone Namespace"><input value={namespace || ""} onChange={(event) => setNamespace(event.target.value)} className="input" /></Field>
            <Field label="Source Name / Document Title"><input value={sourceName} onChange={(event) => setSourceName(event.target.value)} className="input" placeholder="Contoh: Price List Saasten 2026" /></Field>
            <Field label="Category"><CategorySelect value={category || "FAQ"} onChange={setCategory} /></Field>
            <Field label="Tags"><input value={tags} onChange={(event) => setTags(event.target.value)} className="input" placeholder="salesforce, pricing, faq" /></Field>

            <div className="grid grid-cols-2 gap-3">
              <button onClick={handleUpload} disabled={isUploading} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 shadow-lg shadow-cyan-400/20 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60">
                {isUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UploadCloud className="h-5 w-5" />}
                {isUploading ? "Uploading..." : "Upload"}
              </button>
              <button onClick={resetUploadForm} disabled={isUploading} className="rounded-2xl border border-white/10 px-4 py-3 font-semibold text-slate-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60">
                Reset
              </button>
            </div>

            {result && <SuccessBox result={result} />}
            {error && <ErrorBox message={error} />}
          </div>
        </Card>
      </div>
    </PageMotion>
  );
}

function getDocumentStatusLabel(item) {
  if (!item?.documentId) return "Legacy";

  const status = (item.status || "").toString().trim();
  if (!status || status.toLowerCase() === "success") return "Indexed";

  return status;
}

function getStatusBadgeClass(status) {
  const normalized = (status || "").toLowerCase();

  if (normalized === "indexed" || normalized === "success") {
    return "border-emerald-300/20 bg-emerald-300/10 text-emerald-200";
  }

  if (normalized === "legacy") {
    return "border-amber-300/20 bg-amber-300/10 text-amber-200";
  }

  if (normalized.includes("fail") || normalized.includes("error")) {
    return "border-rose-300/20 bg-rose-300/10 text-rose-200";
  }

  return "border-slate-300/20 bg-slate-300/10 text-slate-200";
}

function KnowledgeLibraryPage() {
  const { history, updateHistoryItem, removeHistoryItem, clearHistory, settings, addLog, permissions } = useAppContext();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [namespace, setNamespace] = useState("All");
  const [status, setStatus] = useState("All");
  const [selectedDocument, setSelectedDocument] = useState(null);
  const reindexFileInputRef = useRef(null);
  const [deletingId, setDeletingId] = useState(null);
  const [reindexingId, setReindexingId] = useState(null);
  const [reindexTarget, setReindexTarget] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(history.map((item) => item.category).filter(Boolean)))],
    [history]
  );

  const namespaces = useMemo(
    () => ["All", ...Array.from(new Set(history.map((item) => item.namespace).filter(Boolean)))],
    [history]
  );

  const statuses = useMemo(
    () => ["All", ...Array.from(new Set(history.map((item) => getDocumentStatusLabel(item)).filter(Boolean)))],
    [history]
  );

  const indexedCount = history.filter((item) => item.documentId).length;
  const legacyCount = history.length - indexedCount;

  const filtered = history.filter((item) => {
    const q = query.toLowerCase().trim();
    const documentStatus = getDocumentStatusLabel(item);
    const searchable = [
      item.fileName,
      item.sourceName,
      item.namespace,
      item.category,
      item.status,
      documentStatus,
      Array.isArray(item.tags) ? item.tags.join(" ") : item.tags,
      item.documentId,
      item.documentId ? "indexed" : "legacy local item",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesQuery = !q || searchable.includes(q);
    const matchesCategory = category === "All" || item.category === category;
    const matchesNamespace = namespace === "All" || item.namespace === namespace;
    const matchesStatus = status === "All" || documentStatus === status;

    return matchesQuery && matchesCategory && matchesNamespace && matchesStatus;
  });

  const resetFilters = () => {
    setQuery("");
    setCategory("All");
    setNamespace("All");
    setStatus("All");
  };

  const closeConfirmModal = () => {
    if (deletingId || reindexingId) return;
    setPendingAction(null);
  };

  const requestReindex = (item) => {
    setError(null);
    setSuccess(null);

    if (!permissions?.canReindex) {
      setError("Role kamu tidak memiliki akses untuk re-index knowledge.");
      return;
    }

    if (!item?.documentId) {
      setError("Item ini legacy local item dan tidak punya documentId. Upload ulang file agar bisa di-reindex.");
      return;
    }

    setReindexTarget(item);

    if (reindexFileInputRef.current) {
      reindexFileInputRef.current.value = "";
    }

    reindexFileInputRef.current?.click();
  };

  const handleReindexFileSelected = (event) => {
    const file = event.target.files?.[0];

    if (!file || !reindexTarget) return;

    const extension = file.name.toLowerCase().split(".").pop();
    const allowedExtension = ["pdf", "txt"].includes(extension);
    const allowedMimeType = ["application/pdf", "text/plain"].includes(file.type);

    if (!allowedExtension && !allowedMimeType) {
      setError("Format file re-index belum didukung. Gunakan PDF text/selectable atau TXT.");
      setReindexTarget(null);
      return;
    }

    const maxBytes = safeNumber(settings.maxFileSizeMb) * 1024 * 1024;
    if (maxBytes > 0 && file.size > maxBytes) {
      setError(`Ukuran file melebihi limit ${settings.maxFileSizeMb} MB.`);
      setReindexTarget(null);
      return;
    }

    setPendingAction({ type: "reindex", item: reindexTarget, file });
    setReindexTarget(null);
  };

  const requestPineconeDelete = (item) => {
    setError(null);
    setSuccess(null);

    if (!permissions?.canDeleteKnowledge) {
      setError("Role kamu tidak memiliki akses untuk delete knowledge dari Pinecone.");
      return;
    }

    if (!item?.documentId) {
      setError("Item ini legacy local item dan tidak punya documentId. Gunakan Remove Local Only atau upload ulang file agar bisa dihapus dari Pinecone.");
      return;
    }

    setPendingAction({ type: "pinecone-delete", item });
  };

  const requestRemoveLocalOnly = (item) => {
    setError(null);
    setSuccess(null);
    setPendingAction({ type: "local-remove", item });
  };

  const requestClearLocal = () => {
    setError(null);
    setSuccess(null);

    if (history.length === 0) return;

    setPendingAction({ type: "clear-local" });
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;

    const { type, item } = pendingAction;

    if (type === "local-remove") {
      await removeHistoryItem(item.id, { deleteFromDatabase: false });
      setSuccess(`Legacy local item dihapus dari browser: ${item.sourceName || item.fileName}`);
      addLog("remove-local-only", `Legacy local item removed: ${item.sourceName || item.fileName}`, {
        id: item.id,
        namespace: item.namespace,
        fileName: item.fileName,
      });
      setPendingAction(null);
      return;
    }

    if (type === "clear-local") {
      clearHistory();
      setSuccess("Semua local history berhasil dihapus dari browser.");
      setPendingAction(null);
      return;
    }

    if (type === "reindex") {
      const deleteWebhookUrl = settings.deleteWebhookUrl;
      const uploadWebhookUrl = settings.uploadWebhookUrl;
      const replacementFile = pendingAction.file;

      if (!replacementFile) {
        setError("File pengganti untuk re-index tidak ditemukan.");
        setPendingAction(null);
        return;
      }

      if (!deleteWebhookUrl || !deleteWebhookUrl.startsWith("http")) {
        setError("Delete webhook URL belum valid. Isi dulu di menu Settings.");
        setPendingAction(null);
        return;
      }

      if (!uploadWebhookUrl || !uploadWebhookUrl.startsWith("http")) {
        setError("Upload webhook URL belum valid. Isi dulu di menu Settings.");
        setPendingAction(null);
        return;
      }

      try {
        setReindexingId(item.id);

        const deleteResponse = await fetch(deleteWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            documentId: item.documentId,
            namespace: item.namespace || settings.defaultNamespace || "waha-knowledge",
          }),
        });

        const deletePayload = await safeReadResponse(deleteResponse);

        if (!deleteResponse.ok) {
          throw new Error(deletePayload?.message || "Gagal menghapus vector lama dari Pinecone sebelum re-index.");
        }

        const uploadedAt = new Date().toISOString();
        const formData = new FormData();
        formData.append("file", replacementFile);
        formData.append("documentId", item.documentId);
        formData.append("botName", item.botName || settings.defaultBotName || "WAHA AI Bot");
        formData.append("namespace", item.namespace || settings.defaultNamespace || "waha-knowledge");
        formData.append("sourceName", item.sourceName || item.fileName || replacementFile.name);
        formData.append("category", item.category || settings.defaultCategory || "FAQ");
        formData.append("tags", Array.isArray(item.tags) ? item.tags.join(",") : item.tags || "");
        formData.append("uploadedAt", uploadedAt);

        const uploadResponse = await fetch(uploadWebhookUrl, {
          method: "POST",
          body: formData,
        });

        const uploadPayload = await safeReadResponse(uploadResponse);

        if (!uploadResponse.ok) {
          throw new Error(uploadPayload?.message || "Upload file pengganti gagal saat re-index.");
        }

        const updatedDocument = {
          ...item,
          status: uploadPayload?.status || "success",
          message: uploadPayload?.message || "Knowledge berhasil di-reindex.",
          documentId: uploadPayload?.documentId || item.documentId,
          namespace: uploadPayload?.namespace || item.namespace || settings.defaultNamespace || "waha-knowledge",
          sourceName: uploadPayload?.sourceName || item.sourceName || replacementFile.name,
          fileName: uploadPayload?.fileName || replacementFile.name,
          category: uploadPayload?.category || item.category || settings.defaultCategory || "FAQ",
          chunks: uploadPayload?.chunks,
          vectors: uploadPayload?.vectors,
          textLength: uploadPayload?.textLength,
          fileSize: replacementFile.size,
          fileType: replacementFile.type || "unknown",
          uploadedAt,
        };

        await updateHistoryItem(item.id, updatedDocument, { updateDatabase: true });

        setSuccess(`Knowledge berhasil di-reindex: ${updatedDocument.sourceName || updatedDocument.fileName}`);
        addLog("reindex-success", `Knowledge re-indexed: ${updatedDocument.sourceName || updatedDocument.fileName}`, {
          documentId: updatedDocument.documentId,
          namespace: updatedDocument.namespace,
          oldFileName: item.fileName,
          newFileName: updatedDocument.fileName,
          deleteResponse: deletePayload,
          uploadResponse: uploadPayload,
        });
        setPendingAction(null);
      } catch (err) {
        const message = err?.message || "Terjadi error saat re-index knowledge.";
        setError(message);
        addLog("reindex-failed", message, {
          documentId: item?.documentId,
          namespace: item?.namespace,
          replacementFileName: replacementFile?.name,
        });
      } finally {
        setReindexingId(null);
      }

      return;
    }

    if (type !== "pinecone-delete") return;

    const deleteWebhookUrl = settings.deleteWebhookUrl;

    if (!deleteWebhookUrl || !deleteWebhookUrl.startsWith("http")) {
      setError("Delete webhook URL belum valid. Isi dulu di menu Settings.");
      setPendingAction(null);
      return;
    }

    try {
      setDeletingId(item.id);

      const response = await fetch(deleteWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: item.documentId,
          namespace: item.namespace || settings.defaultNamespace || "waha-knowledge",
        }),
      });

      const payload = await safeReadResponse(response);

      if (!response.ok) {
        throw new Error(payload?.message || "Gagal menghapus knowledge dari Pinecone.");
      }

      await removeHistoryItem(item.id, { documentId: item.documentId, deleteFromDatabase: true });
      setSuccess(`Knowledge berhasil dihapus dari Pinecone: ${item.sourceName || item.fileName}`);
      addLog("delete-success", `Knowledge deleted from Pinecone: ${item.sourceName || item.fileName}`, {
        documentId: item.documentId,
        namespace: item.namespace,
        response: payload,
      });
      setPendingAction(null);
    } catch (err) {
      const message = err?.message || "Terjadi error saat delete knowledge.";
      setError(message);
      addLog("delete-failed", message, {
        documentId: item?.documentId,
        namespace: item?.namespace,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <PageMotion>
      <Card title="Knowledge Library" description="Daftar knowledge dari Supabase. Filter, cek detail, delete, dan re-index berdasarkan documentId.">
        <input
          ref={reindexFileInputRef}
          type="file"
          accept=".pdf,.txt"
          className="hidden"
          onChange={handleReindexFileSelected}
        />

        <div className="mb-5 grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="input pl-11"
              placeholder="Search document, namespace, category, tag, documentId..."
            />
          </div>
          <select value={namespace} onChange={(event) => setNamespace(event.target.value)} className="input">
            {namespaces.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="input">
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="input md:col-span-1">
            {statuses.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <button onClick={resetFilters} className="rounded-2xl border border-white/10 px-4 py-3 text-sm text-slate-300 hover:bg-white/10">
            Reset Filter
          </button>
          <button onClick={requestClearLocal} disabled={!permissions?.isAdmin} title={!permissions?.isAdmin ? "Hanya Admin yang bisa clear local" : "Clear local history"} className="rounded-2xl border border-white/10 px-4 py-3 text-sm text-slate-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">
            Clear Local
          </button>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-300 md:col-span-1">
            Showing <span className="font-semibold text-cyan-200">{filtered.length}</span> / {history.length}
          </div>
        </div>

        <div className="mb-5 grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Indexed</p>
            <p className="mt-1 text-2xl font-bold text-emerald-200">{indexedCount}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Legacy Local</p>
            <p className="mt-1 text-2xl font-bold text-amber-200">{legacyCount}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
            <p className="text-xs uppercase tracking-wide text-slate-500">Namespaces</p>
            <p className="mt-1 text-2xl font-bold text-cyan-200">{Math.max(namespaces.length - 1, 0)}</p>
          </div>
        </div>

        {error && <div className="mb-4"><ErrorBox message={error} /></div>}
        {success && (
          <div className="mb-4 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
            {success}
          </div>
        )}

        {filtered.length === 0 ? (
          <EmptyState title="No documents found" description="Upload knowledge terlebih dahulu atau ubah filter pencarian." />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-white/10">
            <div className="grid grid-cols-[1.4fr_1fr_0.8fr_0.75fr_240px] bg-white/[0.04] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <span>Document</span><span>Namespace</span><span>Category</span><span>Status</span><span>Action</span>
            </div>
            <div className="divide-y divide-white/10">
              {filtered.map((item) => {
                const isLegacy = !item.documentId;
                const isDeleting = deletingId === item.id;
                const isReindexing = reindexingId === item.id;
                const displayStatus = getDocumentStatusLabel(item);

                return (
                  <div key={item.id} className="grid grid-cols-[1.4fr_1fr_0.8fr_0.75fr_240px] items-center px-4 py-4 text-sm">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <p className="truncate font-semibold">{item.sourceName || item.fileName}</p>
                        {isLegacy && (
                          <span className="shrink-0 rounded-full border border-amber-300/20 bg-amber-300/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                            Legacy Local Item
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-400">{item.fileName} · {formatDate(item.uploadedAt)}</p>
                      <p className="mt-1 truncate text-[11px] text-slate-500">ID: {item.documentId || "-"}</p>
                    </div>
                    <span className="truncate text-slate-300">{item.namespace || "-"}</span>
                    <span className="truncate text-slate-300">{item.category || "-"}</span>
                    <span className={`w-fit rounded-full border px-2 py-1 text-xs font-semibold ${getStatusBadgeClass(displayStatus)}`}>
                      {displayStatus}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => setSelectedDocument(item)}
                        title="View document detail"
                        className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
                      >
                        Detail
                      </button>
                      <button
                        onClick={() => requestReindex(item)}
                        disabled={isLegacy || isDeleting || isReindexing || !permissions?.canReindex}
                        title={!permissions?.canReindex ? "Role kamu tidak bisa re-index" : isLegacy ? "Legacy item tidak bisa di-reindex" : "Re-index document"}
                        className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isReindexing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                      </button>

                      {isLegacy ? (
                        <button
                          onClick={() => requestRemoveLocalOnly(item)}
                          title="Remove local history only"
                          className="rounded-xl border border-amber-300/20 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-300/10"
                        >
                          Remove Local Only
                        </button>
                      ) : (
                        <button
                          onClick={() => requestPineconeDelete(item)}
                          disabled={isDeleting || isLegacy || !permissions?.canDeleteKnowledge}
                          title={!permissions?.canDeleteKnowledge ? "Role kamu tidak bisa delete knowledge" : "Delete from Pinecone"}
                          className="rounded-xl p-2 text-rose-300 hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      <DocumentDetailModal
        document={selectedDocument}
        onClose={() => setSelectedDocument(null)}
      />

      <ConfirmActionModal
        action={pendingAction}
        loading={Boolean(deletingId || reindexingId)}
        onCancel={closeConfirmModal}
        onConfirm={handleConfirmAction}
      />
    </PageMotion>
  );
}

function DocumentDetailModal({ document, onClose }) {
  if (!document) return null;

  const tags = Array.isArray(document.tags) ? document.tags.join(", ") : document.tags || "-";
  const displayStatus = getDocumentStatusLabel(document);

  const rows = [
    ["Source Name", document.sourceName || "-"],
    ["File Name", document.fileName || "-"],
    ["Document ID", document.documentId || "-"],
    ["Namespace", document.namespace || "-"],
    ["Category", document.category || "-"],
    ["Tags", tags],
    ["Status", displayStatus],
    ["Chunks", document.chunks ?? "-"],
    ["Vectors", document.vectors ?? "-"],
    ["Text Length", document.textLength ?? "-"],
    ["File Size", document.fileSize ? formatBytes(document.fileSize) : "-"],
    ["File Type", document.fileType || "-"],
    ["Uploaded At", formatDate(document.uploadedAt)],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950 p-5 shadow-2xl"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-200">Document Detail</p>
            <h3 className="mt-1 text-xl font-semibold text-slate-100">{document.sourceName || document.fileName || "Knowledge Document"}</h3>
          </div>
          <button onClick={onClose} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 break-words text-sm font-medium text-slate-200">{value}</p>
            </div>
          ))}
        </div>

        <div className="mt-5 flex justify-end">
          <button onClick={onClose} className="rounded-2xl border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/10">
            Close
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function ConfirmActionModal({ action, loading, onCancel, onConfirm }) {
  if (!action) return null;

  const item = action.item || {};
  const targetName = item.sourceName || item.fileName || "selected item";

  const config = {
    "pinecone-delete": {
      title: "Delete Knowledge from Pinecone?",
      description: "Action ini akan memanggil n8n delete webhook untuk menghapus vector dari Pinecone berdasarkan documentId, lalu menghapus item dari local library.",
      warning: `Document ID: ${item.documentId || "-"}`,
      confirmLabel: "Delete from Pinecone",
      confirmClass: "bg-rose-400 text-slate-950 hover:bg-rose-300",
      iconClass: "bg-rose-400/10 text-rose-200",
    },
    "reindex": {
      title: "Re-index Knowledge?",
      description: "Action ini akan menghapus vector lama dari Pinecone berdasarkan documentId, lalu upload file pengganti dengan documentId yang sama dan update metadata di Supabase.",
      warning: `Document ID: ${item.documentId || "-"}
Replacement file: ${action.file?.name || "-"}`,
      confirmLabel: "Re-index Knowledge",
      confirmClass: "bg-cyan-400 text-slate-950 hover:bg-cyan-300",
      iconClass: "bg-cyan-400/10 text-cyan-200",
    },
    "local-remove": {
      title: "Remove Legacy Local Item?",
      description: "Item ini tidak punya documentId sehingga tidak bisa dihapus dari Pinecone by documentId. Action ini hanya menghapus riwayat lokal di browser.",
      warning: "Vector di Pinecone, jika ada, tidak akan ikut terhapus.",
      confirmLabel: "Remove Local Only",
      confirmClass: "bg-amber-300 text-slate-950 hover:bg-amber-200",
      iconClass: "bg-amber-300/10 text-amber-200",
    },
    "clear-local": {
      title: "Clear Local History?",
      description: "Action ini akan menghapus semua document list lokal di browser. Vector di Pinecone tidak akan ikut terhapus.",
      warning: "Gunakan hanya untuk membersihkan tampilan MVP/local history.",
      confirmLabel: "Clear Local History",
      confirmClass: "bg-amber-300 text-slate-950 hover:bg-amber-200",
      iconClass: "bg-amber-300/10 text-amber-200",
    },
  }[action.type];

  if (!config) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-950 p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="flex gap-3">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${config.iconClass}`}>
              {action.type === "pinecone-delete" ? (
                <Trash2 className="h-5 w-5" />
              ) : action.type === "reindex" ? (
                <RefreshCw className="h-5 w-5" />
              ) : (
                <AlertCircle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-100">{config.title}</h3>
              {action.type !== "clear-local" && (
                <p className="mt-1 text-sm font-medium text-slate-300">{targetName}</p>
              )}
            </div>
          </div>
          <button onClick={onCancel} disabled={loading} className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm leading-6 text-slate-400">{config.description}</p>
        <div className="mt-4 whitespace-pre-wrap rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-300">
          {config.warning}
        </div>

        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            onClick={onCancel}
            disabled={loading}
            className="rounded-2xl border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={loading}
            className={`flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${config.confirmClass}`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? "Processing..." : config.confirmLabel}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

// helper 
function normalizeRetrievalMatches(result) {
  if (!result) return [];

  const rawMatches = result.matches;

  if (Array.isArray(rawMatches)) {
    return rawMatches;
  }

  if (typeof rawMatches === "string") {
    try {
      const parsed = JSON.parse(rawMatches);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  return [];
}

function RetrievalTestPage() {
  const { settings, addLog } = useAppContext();
  const [retrievalWebhookUrl, setRetrievalWebhookUrl] = useState(settings.retrievalWebhookUrl);
  const [namespace, setNamespace] = useState(settings.defaultNamespace);
  const [question, setQuestion] = useState("");
  const [topK, setTopK] = useState(5);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleTest = async () => {
    setResult(null);
    setError(null);

    if (!retrievalWebhookUrl || !retrievalWebhookUrl.startsWith("http")) {
      setError("Retrieval webhook URL belum valid.");
      return;
    }
    if (!question.trim()) {
      setError("Masukkan pertanyaan terlebih dahulu.");
      return;
    }

    try {
      setLoading(true);
      const response = await fetch(retrievalWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, namespace, topK: Number(topK) || 5 }),
      });
      const payload = await safeReadResponse(response);
      if (!response.ok) throw new Error(payload?.message || "Retrieval test gagal diproses oleh n8n.");
      setResult(payload);
      addLog("retrieval-test", `Retrieval tested: ${question}`, { namespace, topK });
    } catch (err) {
      setError(err?.message || "Terjadi error saat test retrieval.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageMotion>
      <div className="grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
        <Card title="Retrieval Test" description="Validasi apakah knowledge di Pinecone bisa dicari sebelum dipakai chatbot.">
          <div className="space-y-4">
            <Field label="n8n Retrieval Webhook URL"><input value={retrievalWebhookUrl} onChange={(event) => setRetrievalWebhookUrl(event.target.value)} className="input" placeholder="https://domain-n8n.com/webhook/test-knowledge-retrieval" /></Field>
            <Field label="Namespace"><input value={namespace} onChange={(event) => setNamespace(event.target.value)} className="input" /></Field>
            <Field label="Top K"><input type="number" min="1" max="20" value={topK} onChange={(event) => setTopK(event.target.value)} className="input" /></Field>
            <Field label="Question"><textarea value={question} onChange={(event) => setQuestion(event.target.value)} className="input min-h-36 resize-none" placeholder="Contoh: Berapa harga Professional CRM?" /></Field>
            <button onClick={handleTest} disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-60">
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}
              {loading ? "Testing..." : "Run Retrieval Test"}
            </button>
            {error && <ErrorBox message={error} />}
          </div>
        </Card>

        <Card title="Retrieved Context" description="Response mentah dari n8n retrieval workflow.">
          {result ? (
            <RetrievalResultPanel result={result} />
          ) : (
            <EmptyState
              title="No retrieval result"
              description="Jalankan retrieval test untuk melihat matching chunks dari Pinecone."
            />
          )}
        </Card>
      </div>
    </PageMotion>
  );
}

function BotNamespacePage() {
  const { bots, upsertBot, removeBot, permissions } = useAppContext();

  const [selectedBotId, setSelectedBotId] = useState(null);
  const [name, setName] = useState("WAHA AI Bot");
  const [namespace, setNamespace] = useState("waha-knowledge");
  const [channel, setChannel] = useState("WhatsApp");
  const [status, setStatus] = useState("Active");
  const [description, setDescription] = useState("");

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState(null);

  const resetForm = () => {
    setSelectedBotId(null);
    setName("WAHA AI Bot");
    setNamespace("waha-knowledge");
    setChannel("WhatsApp");
    setStatus("Active");
    setDescription("");
  };

  const editBot = (bot) => {
    setSelectedBotId(bot.id);
    setName(bot.name || "");
    setNamespace(bot.namespace || "");
    setChannel(bot.channel || "");
    setStatus(bot.status || "Active");
    setDescription(bot.description || "");
    setSuccess(null);
    setError(null);
  };

  const saveBot = async () => {
    setSuccess(null);
    setError(null);

    if (!name.trim() || !namespace.trim()) {
      setError("Bot Name dan Namespace wajib diisi.");
      return;
    }

    const botPayload = {
      id:
        selectedBotId ||
        namespace.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: name.trim(),
      namespace: namespace.trim(),
      channel: channel.trim(),
      status,
      description: description.trim(),
    };

    try {
      setSaving(true);
      const saved = await upsertBot(botPayload);
      setSuccess(`Bot namespace berhasil disimpan: ${saved.name}`);
      resetForm();
    } catch (err) {
      setError(err?.message || "Gagal menyimpan bot namespace.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bot) => {
    setSuccess(null);
    setError(null);

    try {
      setDeletingId(bot.id);
      await removeBot(bot.id);
      setSuccess(`Bot namespace berhasil dihapus: ${bot.name}`);

      if (selectedBotId === bot.id) {
        resetForm();
      }
    } catch (err) {
      setError(err?.message || "Gagal menghapus bot namespace.");
    } finally {
      setDeletingId(null);
    }
  };

  if (!permissions?.canManageBots) {
    return (
      <AccessDeniedPage
        title="Bot namespace access denied"
        description="Hanya Admin yang bisa mengelola bot dan namespace."
      />
    );
  }

  return (
    <PageMotion>
      <div className="grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
        <Card
          title={selectedBotId ? "Edit Bot Namespace" : "Create Bot Namespace"}
          description="Namespace memisahkan knowledge antar bot, customer, channel, atau project."
        >
          <div className="space-y-4">
            <Field label="Bot Name">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input"
              />
            </Field>

            <Field label="Pinecone Namespace">
              <input
                value={namespace}
                onChange={(event) => setNamespace(event.target.value)}
                className="input"
              />
            </Field>

            <Field label="Channel">
              <input
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
                className="input"
                placeholder="WhatsApp, Web Chat, Email, Internal"
              />
            </Field>

            <Field label="Status">
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="input"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </Field>

            <Field label="Description">
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="input min-h-28 resize-none"
              />
            </Field>

            <div className="flex gap-3">
              <button
                onClick={saveBot}
                disabled={saving}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <Loader2 className="h-5 w-5 animate-spin" />}
                {saving ? "Saving..." : selectedBotId ? "Update Namespace" : "Save Namespace"}
              </button>

              {selectedBotId && (
                <button
                  onClick={resetForm}
                  className="rounded-2xl border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/10"
                >
                  Cancel
                </button>
              )}
            </div>

            {success && (
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
                {success}
              </div>
            )}

            {error && <ErrorBox message={error} />}
          </div>
        </Card>

        <Card title="Bot / Namespace List" description="Daftar bot namespace dari Supabase.">
          {bots.length === 0 ? (
            <EmptyState
              title="Belum ada bot namespace"
              description="Buat namespace pertama untuk memisahkan knowledge per bot/customer."
            />
          ) : (
            <div className="space-y-3">
              {bots.map((bot) => (
                <div
                  key={bot.id}
                  className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{bot.name}</p>
                      <p className="text-sm text-cyan-200">{bot.namespace}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        ID: {bot.id}
                      </p>
                      <p className="mt-2 text-sm text-slate-400">
                        {bot.description || "No description"}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Channel: {bot.channel || "-"}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200">
                        {bot.status || "Active"}
                      </span>

                      <button
                        onClick={() => editBot(bot)}
                        className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
                      >
                        Edit
                      </button>

                      <button
                        onClick={() => handleDelete(bot)}
                        disabled={deletingId === bot.id}
                        className="rounded-xl p-2 text-rose-300 hover:bg-rose-400/10 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {deletingId === bot.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </PageMotion>
  );
}

function UserManagementPage() {
  const { addLog, userProfile } = useAppContext();

  const [users, setUsers] = useState([]);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const isAdmin = userProfile?.role === "Admin";

  const loadUsers = async () => {
    setError(null);

    try {
      setLoading(true);
      const data = await fetchUserProfiles();
      setUsers(data);
    } catch (err) {
      setError(err?.message || "Gagal mengambil daftar user.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    const keyword = query.toLowerCase().trim();

    return users.filter((user) => {
      const searchable = [
        user.email,
        user.full_name,
        user.role,
        user.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesQuery = !keyword || searchable.includes(keyword);
      const matchesRole = roleFilter === "All" || user.role === roleFilter;
      const matchesStatus = statusFilter === "All" || user.status === statusFilter;

      return matchesQuery && matchesRole && matchesStatus;
    });
  }, [users, query, roleFilter, statusFilter]);

  const updateLocalUser = (userId, field, value) => {
    setUsers((current) =>
      current.map((user) =>
        user.id === userId ? { ...user, [field]: value } : user
      )
    );
  };

  const saveUser = async (user) => {
    setError(null);
    setSuccess(null);

    if (!isAdmin) {
      setError("Hanya Admin yang dapat mengubah role dan status user.");
      return;
    }

    try {
      setSavingId(user.id);

      const updated = await updateUserProfile(user.id, {
        full_name: user.full_name,
        role: user.role,
        status: user.status,
      });

      setUsers((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );

      setSuccess(`User berhasil diperbarui: ${updated.email}`);

      addLog?.("user-update", `User profile updated: ${updated.email}`, {
        userId: updated.id,
        email: updated.email,
        role: updated.role,
        status: updated.status,
      });
    } catch (err) {
      setError(err?.message || "Gagal update user profile.");
    } finally {
      setSavingId(null);
    }
  };

  if (!isAdmin) {
    return (
      <PageMotion>
        <Card
          title="Access Denied"
          description="Halaman ini hanya tersedia untuk Admin."
        >
          <ErrorBox message="Role kamu tidak memiliki akses ke User Management." />
        </Card>
      </PageMotion>
    );
  }

  return (
    <PageMotion>
      <Card
        title="User Management"
        description="Kelola role dan status user portal. Create user tetap dilakukan dari Supabase Auth dashboard."
      >
        <div className="mb-5 grid gap-3 md:grid-cols-[1.5fr_0.7fr_0.7fr_140px]">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="input"
            placeholder="Search by email, name, role..."
          />

          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            className="input"
          >
            <option value="All">All Roles</option>
            <option value="Admin">Admin</option>
            <option value="Uploader">Uploader</option>
            <option value="Viewer">Viewer</option>
          </select>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="input"
          >
            <option value="All">All Status</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>

          <button
            onClick={loadUsers}
            disabled={loading}
            className="rounded-2xl border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>

        {error && <div className="mb-4"><ErrorBox message={error} /></div>}

        {success && (
          <div className="mb-4 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
            {success}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-8 text-center text-slate-400">
            Loading user profiles...
          </div>
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            title="No users found"
            description="User belum tersedia atau filter terlalu spesifik."
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-white/10">
            <div className="grid grid-cols-[1.4fr_1fr_0.7fr_0.7fr_120px] bg-white/[0.04] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
              <span>User</span>
              <span>Full Name</span>
              <span>Role</span>
              <span>Status</span>
              <span>Action</span>
            </div>

            <div className="divide-y divide-white/10">
              {filteredUsers.map((user) => (
                <div
                  key={user.id}
                  className="grid grid-cols-[1.4fr_1fr_0.7fr_0.7fr_120px] items-center gap-3 px-4 py-4 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{user.email}</p>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      ID: {user.id}
                    </p>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      Created: {formatDate(user.created_at)}
                    </p>
                  </div>

                  <input
                    value={user.full_name || ""}
                    onChange={(event) =>
                      updateLocalUser(user.id, "full_name", event.target.value)
                    }
                    className="input"
                    placeholder="Full name"
                  />

                  <select
                    value={user.role || "Viewer"}
                    onChange={(event) =>
                      updateLocalUser(user.id, "role", event.target.value)
                    }
                    className="input"
                  >
                    <option value="Admin">Admin</option>
                    <option value="Uploader">Uploader</option>
                    <option value="Viewer">Viewer</option>
                  </select>

                  <select
                    value={user.status || "Active"}
                    onChange={(event) =>
                      updateLocalUser(user.id, "status", event.target.value)
                    }
                    className="input"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>

                  <button
                    onClick={() => saveUser(user)}
                    disabled={savingId === user.id}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-3 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingId === user.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </PageMotion>
  );
}

function ActivityLogsPage() {
  const { logs } = useAppContext();
  return (
    <PageMotion>
      <Card title="Activity Logs" description="Audit trail aktivitas portal lengkap dengan user, role, waktu, dan tipe action.">
        {logs.length === 0 ? (
          <EmptyState title="No logs yet" description="Aktivitas akan muncul setelah upload, re-index, delete, settings, bot, atau user management." />
        ) : (
          <div className="space-y-3">
            {logs.map((log) => <ActivityRow key={log.id} log={log} />)}
          </div>
        )}
      </Card>
    </PageMotion>
  );
}

function SettingsPage() {
  const { settings, updateSettings, addLog, permissions } = useAppContext();
  const [form, setForm] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSaved(false);
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);

    try {
      await updateSettings(form);
      await addLog("settings-update", "Portal settings updated in Supabase.");
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (err) {
      setError(err?.message || "Gagal menyimpan settings ke Supabase.");
    } finally {
      setSaving(false);
    }
  };

  if (!permissions?.canManageSettings) {
    return (
      <AccessDeniedPage
        title="Settings access denied"
        description="Hanya Admin yang bisa mengubah integration settings."
      />
    );
  }

  return (
    <PageMotion>
      <div className="grid gap-6">
        <Card title="Integration Settings" description="Konfigurasi endpoint n8n dan default metadata. Settings sekarang disimpan ke Supabase.">
          <div className="space-y-4">
            <Field label="n8n Upload Webhook URL">
              <input
                value={form.uploadWebhookUrl || ""}
                onChange={(event) => updateField("uploadWebhookUrl", event.target.value)}
                className="input"
              />
            </Field>

            <Field label="n8n Retrieval Webhook URL">
              <input
                value={form.retrievalWebhookUrl || ""}
                onChange={(event) => updateField("retrievalWebhookUrl", event.target.value)}
                className="input"
              />
            </Field>

            <Field label="n8n Delete Webhook URL">
              <input
                value={form.deleteWebhookUrl || ""}
                onChange={(event) => updateField("deleteWebhookUrl", event.target.value)}
                className="input"
                placeholder="https://domain-n8n.com/webhook/delete-knowledge"
              />
            </Field>

            <Field label="Default Bot Name">
              <input
                value={form.defaultBotName || ""}
                onChange={(event) => updateField("defaultBotName", event.target.value)}
                className="input"
              />
            </Field>

            <Field label="Default Namespace">
              <input
                value={form.defaultNamespace || ""}
                onChange={(event) => updateField("defaultNamespace", event.target.value)}
                className="input"
              />
            </Field>

            <Field label="Default Category">
              <CategorySelect
                value={form.defaultCategory || "FAQ"}
                onChange={(value) => updateField("defaultCategory", value)}
              />
            </Field>

            <Field label="Max File Size MB">
              <input
                type="number"
                value={form.maxFileSizeMb || 10}
                onChange={(event) => updateField("maxFileSizeMb", event.target.value)}
                className="input"
              />
            </Field>

            <button
              onClick={save}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving && <Loader2 className="h-5 w-5 animate-spin" />}
              {saving ? "Saving..." : "Save Settings"}
            </button>

            {saved && (
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
                Settings saved to Supabase.
              </div>
            )}

            {error && <ErrorBox message={error} />}
          </div>
        </Card>
      </div>
    </PageMotion>
  );
}

function CategorySelect({ value, onChange }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className="input">
      <option value="FAQ">FAQ</option>
      <option value="Product">Product</option>
      <option value="SOP">SOP</option>
      <option value="Policy">Policy</option>
      <option value="Price List">Price List</option>
      <option value="Technical Guide">Technical Guide</option>
      <option value="Other">Other</option>
    </select>
  );
}

function Card({ title, description, children }) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl">
      <div className="mb-5">
        <h2 className="text-xl font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm leading-6 text-slate-400">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-slate-300">{label}</span>
      {children}
    </label>
  );
}

function StatPanel({ icon, label, value, hint }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-200">
        {React.cloneElement(icon, { className: "h-6 w-6" })}
      </div>
      <p className="text-sm text-slate-400">{label}</p>
      <p className="mt-2 truncate text-2xl font-bold">{value}</p>
      <p className="mt-1 truncate text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function MiniResult({ label, value }) {
  return (
    <div className="rounded-xl bg-black/20 p-2">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 truncate font-semibold text-slate-100">{value}</p>
    </div>
  );
}

function SuccessBox({ result }) {
  return (
    <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-emerald-100">
      <div className="mb-2 flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5" />Upload berhasil</div>
      <p className="text-sm leading-6">{result.message}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-emerald-50/90">
        <MiniResult label="Namespace" value={result.namespace || "-"} />
        <MiniResult label="File" value={result.fileName || "-"} />
        <MiniResult label="Category" value={result.category || "-"} />
        <MiniResult label="Chunks" value={result.chunks ?? "-"} />
        <MiniResult label="Text Length" value={result.textLength ?? "-"} />
        <MiniResult label="Document ID" value={result.documentId || "-"} />
      </div>
    </div>
  );
}

function ErrorBox({ message }) {
  return (
    <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 p-4 text-rose-100">
      <div className="mb-2 flex items-center gap-2 font-semibold"><AlertCircle className="h-5 w-5" />Terjadi error</div>
      <p className="text-sm leading-6">{message}</p>
    </div>
  );
}

function EmptyState({ title, description }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
      <p className="font-semibold text-slate-200">{title}</p>
      <p className="mt-2 text-sm text-slate-400">{description}</p>
    </div>
  );
}

function ActivityRow({ log }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
      <div className="mt-0.5 rounded-2xl bg-white/10 p-2 text-cyan-200"><Activity className="h-4 w-4" /></div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{log.message}</p>
          <span className="text-xs text-slate-500">{formatDate(log.createdAt)}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2.5 py-1 text-cyan-100">
            {log.type || "activity"}
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-slate-300">
            {log.userEmail || log.detail?.userEmail || "Unknown user"}
          </span>
          <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2.5 py-1 text-emerald-100">
            {log.userRole || log.detail?.userRole || "-"}
          </span>
        </div>
      </div>
    </div>
  );
}


function RetrievalResultPanel({ result }) {
  const matches = normalizeRetrievalMatches(result);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-emerald-100">
        <div className="mb-2 flex items-center gap-2 font-semibold">
          <CheckCircle2 className="h-5 w-5" />
          Retrieval Success
        </div>

        <p className="text-sm leading-6 text-emerald-50">
          {result.answer || "No answer returned."}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <MiniResult label="Namespace" value={result.namespace || "-"} />
          <MiniResult label="Top K" value={result.topK || "-"} />
          <MiniResult label="Matches" value={matches.length} />
          <MiniResult label="Status" value={result.status || "-"} />
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">
          Matched Context
        </h3>

        {matches.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-6 text-sm text-slate-400">
            Tidak ada matched context yang dikembalikan. Jika answer tetap muncul,
            berarti AI Agent membaca context tetapi belum mengembalikan detail matches.
          </div>
        ) : (
          <div className="space-y-3">
            {matches.map((match, index) => (
              <div
                key={`${match.rank || index}-${match.fileName || index}`}
                className="rounded-2xl border border-white/10 bg-slate-900/70 p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      Rank {match.rank || index + 1}
                    </p>
                    <p className="text-xs text-slate-400">
                      {match.sourceName || match.fileName || "Unknown source"}
                    </p>
                  </div>

                  <span className="rounded-full bg-cyan-400/10 px-3 py-1 text-xs text-cyan-200">
                    {match.category || "Uncategorized"}
                  </span>
                </div>

                <p className="whitespace-pre-wrap text-sm leading-6 text-slate-300">
                  {match.content || "No content returned."}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <details className="rounded-2xl border border-white/10 bg-black/20 p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-300">
          Raw JSON Response
        </summary>

        <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-xs text-slate-300">
          {JSON.stringify(result, null, 2)}
        </pre>
      </details>
    </div>
  );
}

function ReadinessItem({ icon, title, description }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
      <div className="rounded-2xl bg-cyan-400/10 p-3 text-cyan-200">{React.cloneElement(icon, { className: "h-5 w-5" })}</div>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-sm leading-6 text-slate-400">{description}</p>
      </div>
    </div>
  );
}
