import { app, BrowserWindow, ipcMain, shell, screen, dialog, session, nativeImage, powerSaveBlocker, safeStorage, globalShortcut, type NativeImage, type ThumbarButton } from "electron";
import { autoUpdater } from "electron-updater";
import path from "node:path";
import fs from "node:fs";
import dns from "node:dns";
import net from "node:net";
import tls from "node:tls";
import https from "node:https";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  signCoverUrl,
  signRequest,
  signMonitorRequest,
  signRawPayload,
  setDevSigningSecret,
  syncServerTime,
  getServerTimeOffset,
  type SignRequestInput,
} from "./crypto.js";
import {
  DEEP_LINK_SCHEME,
  findDeeplinkArg,
  parseDeeplink,
  type DeeplinkTarget,
} from "./deeplink.js";
import {
  MAIN_NET_HOST_RE,
  MAIN_NET_MAX_HOSTS,
  MAIN_NET_TRACE_MAX_HOPS,
  maskIp,
  parseTraceOutput,
  type MainNetResult,
} from "./netdiag.js";
import { TouchBarManager } from "./touchbar.js";
import { OverlayManager } from "./overlay.js";
import { BundleManager } from "./bundle-manager.js";
import { createSleepBlocker } from "./sleep-blocker.js";
import { DiscordPresence } from "./discord-presence.js";
import { createGlobalShortcutRegistry } from "./global-shortcuts.js";
import { applyBrandingIcon, stopBrandingWorker, warmBrandingShortcuts } from "./branding-icon.js";
import { TASKBAR_ICONS } from "./taskbarIcons.js";
import { DEFAULT_SHORTCUTS, getShortcutActivationScope, type ShortcutsSettings, type ShortcutRegistrationResult } from "../src/features/shortcuts/types";

// root error handling for main process
process.on("uncaughtException", (error) => {
  console.error("\x1b[41;37m main error \x1b[0m uncaught exception:", error);
});

process.on("unhandledRejection", (reason) => {
  console.error("\x1b[41;37m main error \x1b[0m unhandled rejection:", reason);
});

// gpu & performance switches (keeps cpu low inside vms / budget laptops)
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-native-gpu-memory-buffers");
// forces resilient http/1.1 to prevent chromium err_http2_ping_failed on dropped network frames
app.commandLine.appendSwitch("disable-http2");

const __dirname = path.dirname(fileURLToPath(import.meta.url));

process.env.APP_ROOT = path.join(__dirname, "..");

export const MAIN_DIST = path.join(process.env.APP_ROOT, "dist-electron");
export const RENDERER_DIST = path.join(process.env.APP_ROOT, "dist");

process.env.VITE_PUBLIC = process.env.VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, "public")
  : RENDERER_DIST;

let mainWindow: BrowserWindow | null = null;
const discordPresence = new DiscordPresence();
let touchBarManager: TouchBarManager | null = null;
let overlayManager: OverlayManager | null = null;
let bundleManager: BundleManager | null = null;
let shortcutRegistry: ReturnType<typeof createGlobalShortcutRegistry> | null = null;
const postUpdateInfoPath = () => path.join(app.getPath("userData"), "post-update.json");

function releaseNotesText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const notes = value.map((entry) => entry && typeof entry === "object" && "note" in entry ? entry.note : "")
      .filter((note): note is string => typeof note === "string" && note.trim().length > 0);
    return notes.join("\n\n") || undefined;
  }
  return undefined;
}

// wavo:// deep link support for local sharing.

// cold-start url arrives before the window exists, stash it until renderer is ready
let pendingDeeplink: DeeplinkTarget | null = findDeeplinkArg(process.argv)
  ? parseDeeplink(findDeeplinkArg(process.argv)!)
  : null;

function deliverDeeplink(target: DeeplinkTarget | null) {
  if (!target) return;
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("deeplink:open", target);
  } else {
    pendingDeeplink = target;
  }
}

function flushPendingDeeplink() {
  if (pendingDeeplink && mainWindow) {
    mainWindow.webContents.send("deeplink:open", pendingDeeplink);
    pendingDeeplink = null;
  }
}

const DEFAULT_WINDOW_WIDTH = 1200;
const DEFAULT_WINDOW_HEIGHT = 780;
const MIN_WINDOW_WIDTH = 760;
const MIN_WINDOW_HEIGHT = 520;

// Windows taskbar thumbnail toolbar: the small media controls that appear when
// hovering the app's taskbar entry. Keep the payload tiny — it only changes when
// the track, playback state or like state changes, never on every tick.
type TaskbarActionType = "prev" | "toggle" | "next" | "like";

interface TaskbarPlayback {
  hasTrack?: boolean;
  isPlaying?: boolean;
  isLiked?: boolean;
  labels?: Partial<Record<"prev" | "play" | "pause" | "next" | "like" | "unlike", string>>;
}

const DEFAULT_TASKBAR_LABELS = {
  prev: "Previous track",
  play: "Play",
  pause: "Pause",
  next: "Next track",
  like: "Add to favorites",
  unlike: "Remove from favorites",
};

const taskbarState: Required<Omit<TaskbarPlayback, "labels">> & {
  labels: typeof DEFAULT_TASKBAR_LABELS;
} = {
  hasTrack: false,
  isPlaying: false,
  isLiked: false,
  labels: DEFAULT_TASKBAR_LABELS,
};

const taskbarIconCache = new Map<string, NativeImage>();

function taskbarIcon(name: keyof typeof TASKBAR_ICONS): NativeImage {
  const cached = taskbarIconCache.get(name);
  if (cached) return cached;
  const image = nativeImage.createFromBuffer(
    Buffer.from(TASKBAR_ICONS[name], "base64"),
  );
  taskbarIconCache.set(name, image);
  return image;
}

function applyTaskbarControls(): boolean {
  if (process.platform !== "win32") return false;
  if (!mainWindow || mainWindow.isDestroyed()) return false;

  const labels = taskbarState.labels;
  const definitions: Array<{
    icon: keyof typeof TASKBAR_ICONS;
    tooltip: string;
    action: TaskbarActionType;
  }> = [
    { icon: "prev", tooltip: labels.prev, action: "prev" },
    {
      icon: taskbarState.isPlaying ? "pause" : "play",
      tooltip: taskbarState.isPlaying ? labels.pause : labels.play,
      action: "toggle",
    },
    { icon: "next", tooltip: labels.next, action: "next" },
    {
      icon: taskbarState.isLiked ? "like-filled" : "like",
      tooltip: taskbarState.isLiked ? labels.unlike : labels.like,
      action: "like",
    },
  ];

  // Keep the buttons interactive even before a track exists. Windows caches the
  // disabled state of a thumbnail toolbar aggressively, which previously left
  // the controls permanently greyed out; the renderer ignores no-op actions.
  //
  // Note: do NOT pass `flags: ["enabled"]`. Electron only understands
  // "disabled", "dismissonclick", "nobackground", "hidden" and "noninteractive"
  // and rejects the whole toolbar for unknown flags. Enabled is the default.
  const buttons: ThumbarButton[] = definitions.map((definition) => ({
    icon: taskbarIcon(definition.icon),
    tooltip: definition.tooltip,
    click: () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send("taskbar:action", {
        type: definition.action,
      });
    },
  }));

  try {
    const applied = mainWindow.setThumbarButtons(buttons);
    if (!applied) {
      console.warn("taskbar controls were not applied (no taskbar button yet)");
    }
    return applied;
  } catch (error) {
    console.warn("taskbar controls unavailable:", error);
    return false;
  }
}

// The first `setThumbarButtons` call is only allowed once Windows has actually
// created the taskbar button for the window. Electron latches its internal
// "buttons were added" flag even when that very first add fails, and every
// later call then becomes an update for a toolbar that never existed — the
// controls stay invisible until the app restarts. So the first add is deferred
// until the window has been visible for a moment, and all other callers go
// through the same gate. (This is the reason the controls kept disappearing.)
let taskbarPrimed = false;
let taskbarPrimeTimer: ReturnType<typeof setTimeout> | null = null;

function primeTaskbarControls(delay = 1_200): void {
  if (taskbarPrimed || taskbarPrimeTimer) return;
  taskbarPrimeTimer = setTimeout(() => {
    taskbarPrimeTimer = null;
    if (taskbarPrimed || !mainWindow || mainWindow.isDestroyed()) return;
    taskbarPrimed = applyTaskbarControls();
    if (taskbarPrimed) {
      // Reflect the latest track/like state once more after the first add.
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) applyTaskbarControls();
      }, 300);
    }
  }, delay);
}

function refreshTaskbarControls(): void {
  if (!taskbarPrimed) {
    primeTaskbarControls();
    return;
  }
  applyTaskbarControls();
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) applyTaskbarControls();
  }, 250);
}

function updateTaskbarPlayback(playback: TaskbarPlayback | null): void {
  const next = playback ?? {};
  taskbarState.hasTrack = Boolean(next.hasTrack);
  taskbarState.isPlaying = Boolean(next.isPlaying);
  taskbarState.isLiked = Boolean(next.isLiked);
  taskbarState.labels = {
    ...DEFAULT_TASKBAR_LABELS,
    ...(next.labels ?? {}),
  };
  refreshTaskbarControls();
}

function createWindow() {
  // A recreated window needs its own taskbar button, so reset the prime gate.
  taskbarPrimed = false;
  if (taskbarPrimeTimer) {
    clearTimeout(taskbarPrimeTimer);
    taskbarPrimeTimer = null;
  }

  mainWindow = new BrowserWindow({
    title: "Wavo",
    icon: path.join(process.env.VITE_PUBLIC!, "icon.png"),
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    frame: false,
    // Layered transparent windows bypass native maximize/restore behavior on Windows.
    transparent: process.platform !== "win32",
    backgroundColor: process.platform === "win32" ? "#e4e4e7" : "#00000000",
    hasShadow: process.platform === "win32",
    fullscreenable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      devTools: true,
      backgroundThrottling: false, // keeps audio timer and playback ticks running when app is in background or another workspace
      webSecurity: false,
    },
  });

  // Windows taskbar thumbnail toolbar (prev / play-pause / next / like). The
  // first add is deferred until the taskbar button exists — see
  // primeTaskbarControls().
  primeTaskbarControls();

  // sync window state changes to renderer
  const broadcastWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("window:state-changed", {
      isMaximized: mainWindow.isMaximized(),
      isFullScreen: mainWindow.isFullScreen(),
      isVisible: mainWindow.isVisible() && !mainWindow.isMinimized(),
    });
  };

  // Windows re-creates the taskbar button on several transitions (maximize,
  // fullscreen, restore, display change) and silently drops the thumbnail
  // toolbar when it does. Re-apply on every transition, plus once more shortly
  // after it, because the new taskbar button may only exist a moment later.
  mainWindow.on("maximize", () => {
    broadcastWindowState();
    refreshTaskbarControls();
  });
  mainWindow.on("unmaximize", () => {
    broadcastWindowState();
    refreshTaskbarControls();
  });
  mainWindow.on("enter-full-screen", () => {
    broadcastWindowState();
    refreshTaskbarControls();
  });
  mainWindow.on("leave-full-screen", () => {
    broadcastWindowState();
    refreshTaskbarControls();
  });
  mainWindow.on("minimize", () => {
    broadcastWindowState();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("window:minimized");
  });
  mainWindow.on("restore", () => {
    broadcastWindowState();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send("window:restored");
    refreshTaskbarControls();
  });
  mainWindow.on("hide", broadcastWindowState);
  mainWindow.on("show", () => {
    broadcastWindowState();
    refreshTaskbarControls();
  });
  mainWindow.on("focus", refreshTaskbarControls);
  mainWindow.on("ready-to-show", refreshTaskbarControls);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https:") || url.startsWith("http:")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    discordPresence.update(null);
    console.error(
      `\x1b[41;37m crash \x1b[0m renderer process gone (reason: ${details.reason}, exitCode: ${details.exitCode})`,
    );
  });

  mainWindow.webContents.on("unresponsive", () => {
    console.warn("\x1b[43;30m window \x1b[0m window is temporarily unresponsive");
  });

  mainWindow.webContents.on("responsive", () => {
    console.log("\x1b[42;30m window \x1b[0m window became responsive");
  });

  mainWindow.webContents.on("console-message", (_event, level, message) => {
    // clean devtools format directives for terminal readability
    const cleanMsg = message.replace(/%c/g, "").trim();
    try {
      fs.appendFileSync(path.join(process.cwd(), "renderer.log"), `[${level}] ${cleanMsg}\n`);
    } catch {}
    if (level >= 3) {
      console.error(`\x1b[41;37m renderer error \x1b[0m ${cleanMsg}`);
    } else if (level === 2) {
      console.warn(`\x1b[43;30m renderer warn \x1b[0m ${cleanMsg}`);
    } else if (process.env.VITE_DEV_SERVER_URL) {
      console.log(`\x1b[44;37m renderer \x1b[0m ${cleanMsg}`);
    }
  });

  mainWindow.webContents.on("before-input-event", (_event, input) => {
    if (input.type === "keyDown") {
      if (
        input.key === "F12" ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === "i")
      ) {
        mainWindow?.webContents.toggleDevTools();
      }
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    if (process.env.WAVO_UPDATER_URL && process.env.WAVO_UPDATER_PUBLIC_KEY) {
      bundleManager = new BundleManager({ defaultRendererDist: RENDERER_DIST });
      bundleManager.setMainWindow(mainWindow);
      mainWindow.loadFile(bundleManager.getEffectiveIndexPath());
    } else {
      mainWindow.loadFile(path.join(RENDERER_DIST, "index.html"));
    }
  }

  mainWindow.webContents.on("did-start-loading", () => discordPresence.update(null));

  // renderer ready, deliver any cold-start deeplink waiting in the queue
  mainWindow.webContents.on("did-finish-load", () => {
    flushPendingDeeplink();
    // The taskbar button may not exist during window construction, so this
    // only applies the toolbar once the deferred prime has succeeded.
    refreshTaskbarControls();
  });

  // (Taskbar re-application is wired up with the other window lifecycle
  // handlers above, so maximize/fullscreen/restore also refresh it.)

  mainWindow.on("closed", () => {
    discordPresence.update(null);
    mainWindow = null;
    overlayManager?.destroy();
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  touchBarManager?.setMainWindow(mainWindow);
  overlayManager?.setMainWindow(mainWindow);
}

// Windows taskbar integration (thumbnail toolbar, jump lists) needs a stable
// AppUserModelID. electron-builder uses this same id for the packaged app.
if (process.platform === "win32") {
  app.setAppUserModelId("com.wavo.desktop");
}

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.warn(
    "\n\x1b[33m[Wavo]\x1b[0m Another instance of Wavo is already running in the background. Exiting development instance.\nTo run in development mode, please close the running Wavo application first.\n"
  );
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    // running instance gets here when xdg-open / os launches wavo:// again
    const raw = findDeeplinkArg(argv);
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    if (raw) deliverDeeplink(parseDeeplink(raw));
  });

  // macos cold-start / running deeplink delivery
  app.on("open-url", (event, url) => {
    event.preventDefault();
    deliverDeeplink(parseDeeplink(url));
  });

  app.whenReady().then(() => {
    warmBrandingShortcuts();
    ipcMain.on("discord:update-playback", (event, playback: unknown) => {
      if (event.sender === mainWindow?.webContents) discordPresence.update(playback);
    });
    ipcMain.on("taskbar:update-playback", (event, playback: unknown) => {
      if (event.sender === mainWindow?.webContents) {
        updateTaskbarPlayback(playback as TaskbarPlayback | null);
      }
    });
    if (!app.isPackaged && process.env.WAVO_DEV_SIGNING_SECRET) {
      setDevSigningSecret(process.env.WAVO_DEV_SIGNING_SECRET);
      console.log("\x1b[43;30m signer \x1b[0m dev signing secret active (unpackaged build only)");
    }

    // register wavo:// so browsers / xdg-open route share links to us
    // (on linux the packaged .desktop carries the mime handler too)
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [path.resolve(process.argv[1]!)]);
    } else {
      app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
    }
    touchBarManager = new TouchBarManager(
      path.join(__dirname, "preload.cjs"),
      RENDERER_DIST,
    );
    touchBarManager.registerShortcut();

    const updateSleepBlocker = createSleepBlocker(powerSaveBlocker);
    ipcMain.on("touchbar:update-state", (_event, state: { status: string }) => {
      updateSleepBlocker(state.status);
    });

    overlayManager = new OverlayManager(
      path.join(__dirname, "preload.cjs"),
      RENDERER_DIST,
    );
    overlayManager.setMainWindow(mainWindow);
    overlayManager.registerShortcut();

    let shortcutSettings: ShortcutsSettings | null = null;
    let shortcutRegistration: ShortcutRegistrationResult = { registered: [], failed: {} };
    const publishShortcutRegistration = (result: ShortcutRegistrationResult) => {
      const overlayIds = overlayManager?.getRegisteredShortcutIds() ?? [];
      const failed = { ...result.failed };
      if (shortcutSettings) {
        for (const action of Object.keys(DEFAULT_SHORTCUTS.global)) {
          const id = `global-${action}`;
          if (getShortcutActivationScope(shortcutSettings, "global", action) === "global" && !overlayIds.includes(id)) failed[id] = "unavailable";
        }
      }
      shortcutRegistration = { registered: [...result.registered, ...overlayIds], failed };
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send("shortcuts:registration", shortcutRegistration);
      return shortcutRegistration;
    };
    shortcutRegistry = createGlobalShortcutRegistry(globalShortcut, (id) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (["mainApp-search", "mainApp-toggleQueue", "mainApp-toggleLyrics", "mainApp-toggleFullscreen", "miniplayer-focusMainWindow"].includes(id)) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      if (id !== "miniplayer-focusMainWindow") mainWindow.webContents.send("shortcuts:trigger", id);
    });
    ipcMain.handle("shortcuts:configure", (event, input: ShortcutsSettings) => {
      if (event.sender !== mainWindow?.webContents || !input || typeof input !== "object") throw new Error("Invalid shortcut configuration sender");
      const next: ShortcutsSettings = { ...DEFAULT_SHORTCUTS };
      for (const scope of ["global", "mainApp", "miniplayer"] as const) {
        Object.assign(next, { [scope]: Object.fromEntries(Object.entries(DEFAULT_SHORTCUTS[scope]).map(([action, fallback]) => {
          const value: unknown = Reflect.get(input[scope] ?? {}, action);
          return [action, typeof value === "string" && value.length <= 80 ? value : fallback];
        })) });
      }
      next.activationScopes = Object.fromEntries(Object.entries(input.activationScopes ?? {}).filter(([, value]) => value === "app" || value === "global"));
      shortcutSettings = next;
      overlayManager?.configureShortcutScopes(next.global.toggleOverlay, next.global.quickLikeSong,
        getShortcutActivationScope(next, "global", "toggleOverlay") === "global",
        getShortcutActivationScope(next, "global", "quickLikeSong") === "global");
      const result = publishShortcutRegistration(shortcutRegistry!.configure(next));
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.webContents !== event.sender) win.webContents.send("shortcuts:settings-changed", next);
      }
      return result;
    });
    ipcMain.handle("shortcuts:get-settings", () => ({ settings: shortcutSettings, registration: shortcutRegistration }));
    ipcMain.on("shortcuts:clear", (event) => {
      if (event.sender !== mainWindow?.webContents) return;
      shortcutSettings = null;
      shortcutRegistry?.destroy();
      overlayManager?.unregisterShortcut();
      overlayManager?.unregisterLikeShortcut();
      publishShortcutRegistration({ registered: [], failed: {} });
    });
    ipcMain.on("overlay:pause-shortcuts", (event, paused: boolean) => {
      if (event.sender !== mainWindow?.webContents) return;
      if (shortcutRegistry) publishShortcutRegistration(shortcutRegistry.pause(Boolean(paused)));
    });

    const isHyprland = Boolean(
      process.env.HYPRLAND_INSTANCE_SIGNATURE ||
      process.env.XDG_CURRENT_DESKTOP?.toLowerCase().includes("hyprland") ||
      process.env.XDG_SESSION_DESKTOP?.toLowerCase().includes("hyprland"),
    );

    // window controls
    ipcMain.handle("window:minimize", () => {
      // cannot minimize a native fullscreen window or under hyprland tiling wm
      if (!mainWindow || mainWindow.isFullScreen() || isHyprland) return;
      mainWindow.minimize();
    });

    ipcMain.handle("window:toggle-maximize", () => {
      if (!mainWindow) return;
      // on macos, frameless windows enter native fullscreen mode
      if (process.platform === "darwin") {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      } else {
        if (mainWindow.isFullScreen()) {
          mainWindow.setFullScreen(false);
        } else if (mainWindow.isMaximized()) {
          mainWindow.unmaximize();
        } else {
          mainWindow.maximize();
        }
      }
    });

    ipcMain.handle("window:toggle-fullscreen", () => {
      if (!mainWindow) return;
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    });

    ipcMain.handle("window:close", () => {
      mainWindow?.close();
    });

    ipcMain.handle("window:is-maximized", () => {
      return mainWindow?.isMaximized() ?? false;
    });

    ipcMain.handle("window:is-fullscreen", () => {
      return mainWindow?.isFullScreen() ?? false;
    });

    ipcMain.handle("app:get-version", () => {
      return app.getVersion();
    });

    const authFile = path.join(app.getPath("userData"), "wavo-auth.bin");
    let authStorageTask: Promise<unknown> = Promise.resolve();
    const authorizedAuthSender = (event: Electron.IpcMainInvokeEvent) => event.sender === mainWindow?.webContents;
    const protectedStorageAvailable = () => safeStorage.isEncryptionAvailable() &&
      (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
    ipcMain.handle("auth-storage:read", async (event) => {
      if (!authorizedAuthSender(event) || !protectedStorageAvailable()) return null;
      try { return safeStorage.decryptString(await fs.promises.readFile(authFile)); }
      catch { return null; }
    });
    ipcMain.handle("auth-storage:write", async (event, value: unknown) => {
      if (!authorizedAuthSender(event) || !protectedStorageAvailable() || typeof value !== "string" || value.length > 100000) return false;
      const task = authStorageTask.catch(() => {}).then(async () => {
        const tempFile = `${authFile}.tmp`;
        try {
          await fs.promises.writeFile(tempFile, safeStorage.encryptString(value), { mode: 0o600 });
          await fs.promises.rename(tempFile, authFile);
          return true;
        } catch { return false; }
      });
      authStorageTask = task;
      return task;
    });
    ipcMain.handle("auth-storage:remove", async (event) => {
      if (!authorizedAuthSender(event)) return false;
      const task = authStorageTask.catch(() => {}).then(async () => {
        try { await fs.promises.rm(authFile, { force: true }); return true; }
        catch { return false; }
      });
      authStorageTask = task;
      return task;
    });

    ipcMain.handle("app:set-icon", async (_event, dataUrl: string) => {
      if (!mainWindow || !dataUrl) return;
      try {
        const icon = nativeImage.createFromDataURL(dataUrl);
        if (!icon.isEmpty()) {
          mainWindow.setIcon(icon);
          if (process.platform === "darwin" && app.dock) {
            app.dock.setIcon(icon);
          }
          if (process.platform === "win32") {
            // The renderer already sends a 256px PNG; reuse those bytes instead
            // of re-encoding the image, so shortcut updates stay immediate.
            const png = dataUrl.startsWith("data:image/png;base64,")
              ? Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64")
              : icon.toPNG();
            void applyBrandingIcon(png).catch((err) => {
              console.error("\x1b[41;37m icon \x1b[0m shortcut sync error:", err);
            });
          }
        }
      } catch (err) {
        console.error("\x1b[41;37m icon \x1b[0m set-icon error:", err);
      }
    });

    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: ["*://*.youtube.com/*", "*://*.googlevideo.com/*", "*://api.music.apple.com/*", "*://amp-api.music.apple.com/*"] },
      (details, callback) => {
        const requestHeaders: Record<string, string> = {};
        let userAgentOverride: string | undefined;
        for (const [name, value] of Object.entries(details.requestHeaders)) {
          const lower = name.toLowerCase();
          if (lower === "x-wavo-user-agent") {
            userAgentOverride = value;
          } else if (lower !== "origin" && lower !== "referer") {
            requestHeaders[name] = value;
          }
        }
        const origin = details.url.includes("music.apple.com/")
          ? "https://music.apple.com"
          : details.url.includes("://www.youtube.com/")
            ? "https://www.youtube.com"
            : "https://music.youtube.com";
        requestHeaders["Origin"] = origin;
        requestHeaders["Referer"] = `${origin}/`;
        if (userAgentOverride) {
          for (const name of Object.keys(requestHeaders)) {
            if (name.toLowerCase() === "user-agent") delete requestHeaders[name];
          }
          requestHeaders["User-Agent"] = userAgentOverride;
        }
        callback({ requestHeaders });
      },
    );

    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = { ...(details.responseHeaders || {}) };
      responseHeaders["access-control-allow-origin"] = ["*"];
      responseHeaders["access-control-allow-headers"] = ["*"];
      responseHeaders["access-control-allow-methods"] = ["GET, HEAD, OPTIONS"];
      callback({ responseHeaders });
    });

    let lastSavedExportPath: string | null = null;

    session.defaultSession.on("will-download", (_event, item) => {
      item.once("done", (_e, state) => {
        if (state === "completed") {
          lastSavedExportPath = item.getSavePath();
        }
      });
    });

    ipcMain.handle("dialog:save-dump", async (_event, { filename, content }: { filename: string; content: string }) => {
      if (!mainWindow) return { success: false, canceled: true };
      try {
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
          defaultPath: path.join(app.getPath("downloads"), filename),
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (canceled || !filePath) {
          return { success: false, canceled: true };
        }
        await fs.promises.writeFile(filePath, content, "utf-8");
        lastSavedExportPath = filePath;
        return { success: true, filePath };
      } catch (err) {
        console.error("\x1b[41;37m dialog \x1b[0m save-dump error:", err);
        return { success: false, error: String(err) };
      }
    });

    const openFolderOrItem = async (customPath?: string) => {
      try {
        const targetPath = customPath || lastSavedExportPath;
        if (targetPath && fs.existsSync(targetPath)) {
          // opens explorer/finder highlighting the exported file
          shell.showItemInFolder(targetPath);
          return true;
        }
        if (targetPath) {
          const dir = path.dirname(targetPath);
          if (fs.existsSync(dir)) {
            await shell.openPath(dir);
            return true;
          }
        }
        const downloadsPath = app.getPath("downloads");
        await shell.openPath(downloadsPath);
        return true;
      } catch (err) {
        console.error("\x1b[41;37m shell \x1b[0m open-export-folder error:", err);
        return false;
      }
    };

    ipcMain.handle("shell:open-downloads", async (_event, customPath?: string) => {
      return openFolderOrItem(customPath);
    });

    ipcMain.handle("shell:open-export-folder", async (_event, customPath?: string) => {
      return openFolderOrItem(customPath);
    });

    // locates provider path where cache is collected
    const getCacheDirectory = () => {
      const userData = app.getPath("userData");
      const subCache = path.join(userData, "Cache");
      if (fs.existsSync(subCache)) return subCache;
      return userData;
    };

    // recursively sums folder size in bytes safely
    const getDirectorySizeSafe = async (dirPath: string): Promise<number> => {
      let total = 0;
      try {
        if (!fs.existsSync(dirPath)) return 0;
        const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dirPath, entry.name);
          if (entry.isDirectory()) {
            total += await getDirectorySizeSafe(full);
          } else if (entry.isFile()) {
            const s = await fs.promises.stat(full);
            total += s.size;
          }
        }
      } catch {}
      return total;
    };

    // recursively deletes all files and subdirectories inside dirPath safely
    const clearDirectoryContentsSafe = async (dirPath: string): Promise<void> => {
      try {
        if (!fs.existsSync(dirPath)) return;
        const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dirPath, entry.name);
          try {
            await fs.promises.rm(full, { recursive: true, force: true });
          } catch {}
        }
      } catch {}
    };

    // recursively clears all *.indexeddb.blob directories within IndexedDB folder
    const clearIndexedDbBlobsSafe = async (idbDir: string): Promise<void> => {
      try {
        if (!fs.existsSync(idbDir)) return;
        const entries = await fs.promises.readdir(idbDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory() && entry.name.endsWith(".indexeddb.blob")) {
            await clearDirectoryContentsSafe(path.join(idbDir, entry.name));
            try {
              await fs.promises.rm(path.join(idbDir, entry.name), { recursive: true, force: true });
            } catch {}
          }
        }
      } catch {}
    };

    ipcMain.handle("storage:get-cache-stats", async () => {
      try {
        const userData = app.getPath("userData");
        const cachePath = getCacheDirectory();

        const [sessionCache, diskHttpCache, diskCodeCache, swCache, idbCache, lsCache, blobCache] = await Promise.all([
          session.defaultSession.getCacheSize().catch(() => 0),
          getDirectorySizeSafe(path.join(userData, "Cache")),
          getDirectorySizeSafe(path.join(userData, "Code Cache")),
          getDirectorySizeSafe(path.join(userData, "Service Worker")),
          getDirectorySizeSafe(path.join(userData, "IndexedDB")),
          getDirectorySizeSafe(path.join(userData, "Local Storage")),
          getDirectorySizeSafe(path.join(userData, "blob_storage")),
        ]);

        const httpCacheSize = Math.max(sessionCache, diskHttpCache);

        return {
          cacheSize: httpCacheSize + diskCodeCache,
          httpCacheSize,
          codeCacheSize: diskCodeCache,
          serviceWorkerSize: swCache,
          indexedDbSize: idbCache,
          localStorageSize: lsCache,
          blobStorageSize: blobCache,
          cachePath,
        };
      } catch (err) {
        console.error("\x1b[41;37m storage \x1b[0m get-cache-stats error:", err);
        return {
          cacheSize: 0,
          httpCacheSize: 0,
          codeCacheSize: 0,
          serviceWorkerSize: 0,
          indexedDbSize: 0,
          localStorageSize: 0,
          blobStorageSize: 0,
          cachePath: app.getPath("userData"),
        };
      }
    });

    ipcMain.handle("shell:open-cache-folder", async () => {
      try {
        const cachePath = getCacheDirectory();
        await shell.openPath(cachePath);
        return true;
      } catch (err) {
        console.error("\x1b[41;37m shell \x1b[0m open-cache-folder error:", err);
        return false;
      }
    });

    ipcMain.handle("storage:clear-covers-cache", async () => {
      try {
        await session.defaultSession.clearStorageData({
          storages: ["serviceworkers", "cachestorage"],
        });
        const userData = app.getPath("userData");
        await clearDirectoryContentsSafe(path.join(userData, "Service Worker"));
        return true;
      } catch (err) {
        console.error("\x1b[41;37m storage \x1b[0m clear-covers-cache error:", err);
        return false;
      }
    });

    ipcMain.handle("storage:clear-audio-cache", async (_event, clearEntireDb?: boolean) => {
      try {
        const userData = app.getPath("userData");
        if (clearEntireDb) {
          await session.defaultSession.clearStorageData({
            storages: ["indexdb"],
          }).catch(() => {});
        }
        await clearIndexedDbBlobsSafe(path.join(userData, "IndexedDB"));
        await clearDirectoryContentsSafe(path.join(userData, "blob_storage"));
        await session.defaultSession.clearCache().catch(() => {});
        return true;
      } catch (err) {
        console.error("\x1b[41;37m storage \x1b[0m clear-audio-cache error:", err);
        return false;
      }
    });

    // clears chromium http and v8 code cache
    ipcMain.handle("storage:clear-http-cache", async () => {
      try {
        await session.defaultSession.clearCache();
        await session.defaultSession.clearCodeCaches({});
        const userData = app.getPath("userData");
        await clearDirectoryContentsSafe(path.join(userData, "Cache"));
        await clearDirectoryContentsSafe(path.join(userData, "Code Cache"));
        return true;
      } catch (err) {
        console.error("\x1b[41;37m storage \x1b[0m clear-http-cache error:", err);
        return false;
      }
    });

    // Manual window move for macOS, anchored on the system cursor.
    // Windows/Linux use native CSS app-region dragging (see useWindowDrag).
    let dragStartCursor: { x: number; y: number } | null = null;
    let dragStartWinPos: { x: number; y: number } | null = null;

    ipcMain.on("window:drag-start", () => {
      if (!mainWindow || mainWindow.isFullScreen()) return;
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      }
      const [wx, wy] = mainWindow.getPosition();
      dragStartCursor = screen.getCursorScreenPoint();
      dragStartWinPos = { x: wx, y: wy };
    });

    ipcMain.on("window:drag-end", () => {
      dragStartCursor = null;
      dragStartWinPos = null;
    });

    ipcMain.on("window:drag-move", (_event, { deltaX, deltaY }: { deltaX: number; deltaY: number }) => {
      if (!mainWindow || mainWindow.isFullScreen()) return;
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
        const [wx, wy] = mainWindow.getPosition();
        dragStartCursor = screen.getCursorScreenPoint();
        dragStartWinPos = { x: wx, y: wy };
      }

      if (!dragStartCursor || !dragStartWinPos) {
        const [wx, wy] = mainWindow.getPosition();
        dragStartCursor = screen.getCursorScreenPoint();
        dragStartWinPos = { x: wx, y: wy };
      }

      const currentCursor = screen.getCursorScreenPoint();
      const dx = currentCursor.x - dragStartCursor.x;
      const dy = currentCursor.y - dragStartCursor.y;

      if ((dx !== 0 || dy !== 0) && dragStartWinPos) {
        mainWindow.setPosition(Math.round(dragStartWinPos.x + dx), Math.round(dragStartWinPos.y + dy));
      } else {
        const [x, y] = mainWindow.getPosition();
        mainWindow.setPosition(Math.round(x + deltaX), Math.round(y + deltaY));
      }
    });

    // signing ipc handlers
    ipcMain.handle("signer:sign-cover-url", (_event, payload: string) => {
      try {
        return signCoverUrl(payload);
      } catch (err: any) {
        console.error("\x1b[41;37m signer \x1b[0m signCoverUrl error:", err);
        return payload;
      }
    });

    ipcMain.handle(
      "signer:sign-request",
      (_event, request: SignRequestInput) => {
        try {
          return signRequest(request);
        } catch (err: any) {
          console.error("\x1b[41;37m signer \x1b[0m signRequest error:", err);
          return { error: String(err?.message || err) };
        }
      },
    );

    ipcMain.handle(
      "signer:sign-monitor-request",
      (_event, request: SignRequestInput) => {
        try {
          return signMonitorRequest(request);
        } catch (err: any) {
          console.error("\x1b[41;37m signer \x1b[0m signMonitorRequest error:", err);
          return { error: String(err?.message || err) };
        }
      },
    );

    ipcMain.handle(
      "signer:sign-raw-payload",
      (_event, payload: number[] | Uint8Array) => {
        try {
          const buf = Buffer.from(payload);
          return signRawPayload(buf);
        } catch (err) {
          console.error("\x1b[41;37m signer \x1b[0m signRawPayload error:", err);
          return "";
        }
      },
    );

    ipcMain.handle(
      "signer:sync-time",
      (_event, dateHeaderOrMs: string | number) => {
        try {
          return syncServerTime(dateHeaderOrMs);
        } catch (err) {
          console.error("\x1b[41;37m signer \x1b[0m syncServerTime error:", err);
          return 0;
        }
      },
    );

    ipcMain.handle("signer:get-time-offset", () => {
      return getServerTimeOffset();
    });

    createWindow();

    // offline-dump diagnostics: real dns + tcp from the user machine.
    // hosts come from the renderer but are re-validated here.
    ipcMain.handle("net:diagnose", async (_event, hosts: unknown): Promise<MainNetResult> => {
      const list = (
        Array.isArray(hosts)
          ? hosts.filter(
              (h): h is string => typeof h === "string" && MAIN_NET_HOST_RE.test(h),
            )
          : []
      ).slice(0, MAIN_NET_MAX_HOSTS);

      const timed = async <T>(
        fn: () => Promise<T>,
      ): Promise<{ ok: boolean; ms: number; value?: T; error?: string }> => {
        const start = Date.now();
        try {
          return { ok: true, ms: Date.now() - start, value: await fn() };
        } catch (err: any) {
          return {
            ok: false,
            ms: Date.now() - start,
            error: String(err?.code || err?.message || err).slice(0, 120),
          };
        }
      };

      const dnsChecks = await Promise.all(
        list.map(async (host) => {
          const r = await timed(() => dns.promises.lookup(host));
          return {
            host,
            ok: r.ok,
            ...(r.value ? { addresses: [r.value.address] } : {}),
            ms: r.ms,
            ...(!r.ok ? { error: r.error } : {}),
          };
        }),
      );

      const tcpChecks = await Promise.all(
        list.map(
          (host) =>
            new Promise<{ host: string; port: number; ok: boolean; ms: number; error?: string }>(
              (resolve) => {
                const start = Date.now();
                const done = (ok: boolean, error?: string) =>
                  resolve({ host, port: 443, ok, ms: Date.now() - start, ...(error ? { error } : {}) });
                const sock = new net.Socket();
                sock.setTimeout(5000);
                sock.once("connect", () => {
                  sock.destroy();
                  done(true);
                });
                sock.once("timeout", () => {
                  sock.destroy();
                  done(false, "timed out");
                });
                sock.once("error", (err) => {
                  sock.destroy();
                  done(false, String((err as any)?.code || err.message).slice(0, 120));
                });
                sock.connect(443, host);
              },
            ),
        ),
      );

      // tls handshake with verification off on purpose: a portal or proxy
      // still answers, and its (untrusted) cert + failed authorized flag
      // is exactly the evidence support needs.
      const tlsChecks = await Promise.all(
        list.map(
          (host) =>
            new Promise<{
              host: string;
              ok: boolean;
              protocol?: string;
              authorized?: boolean;
              subject?: string;
              issuer?: string;
              ms: number;
              error?: string;
            }>((resolve) => {
              const start = Date.now();
              const done = (patch: Record<string, unknown>) =>
                resolve({ host, ms: Date.now() - start, ...patch } as any);
              let sock: tls.TLSSocket;
              try {
                sock = tls.connect(
                  { host, port: 443, servername: host, rejectUnauthorized: false, timeout: 5000 },
                  () => {
                    const cert = sock.getPeerCertificate() as any;
                    const subject =
                      cert?.subject?.CN || JSON.stringify(cert?.subject || {}).slice(0, 120) || undefined;
                    const issuer =
                      cert?.issuer?.O || cert?.issuer?.CN || JSON.stringify(cert?.issuer || {}).slice(0, 120) || undefined;
                    const protocol = sock.getProtocol() || undefined;
                    const authorized = sock.authorized;
                    sock.destroy();
                    done({ ok: true, protocol, authorized, ...(subject ? { subject } : {}), ...(issuer ? { issuer } : {}) });
                  },
                );
              } catch (err: any) {
                done({ ok: false, error: String(err?.message || err).slice(0, 120) });
                return;
              }
              sock!.once("error", (err) => {
                sock.destroy();
                done({ ok: false, error: String((err as any)?.code || err.message).slice(0, 120) });
              });
              sock!.once("timeout", () => {
                sock.destroy();
                done({ ok: false, error: "timed out" });
              });
            }),
        ),
      );

      // control endpoints outside our infra: if these pass but ours fail,
      // the break is past the user's lan, not on their machine.
      const fetchControl = (
        name: string,
        url: string,
        pick?: (body: string) => string | undefined,
      ): Promise<{ name: string; ok: boolean; status?: number; detail?: string; ms: number; error?: string }> =>
        new Promise((resolve) => {
          const start = Date.now();
          const done = (patch: Record<string, unknown>) =>
            resolve({ name, ms: Date.now() - start, ...patch } as any);
          let req: ReturnType<typeof https.get>;
          try {
            req = https.get(
              url,
              { timeout: 6000, headers: { "user-agent": "wavo-connectivity/1.0" } },
              (res) => {
                let body = "";
                res.on("data", (chunk) => {
                  if (body.length < 2048) body += chunk.toString().slice(0, 2048 - body.length);
                });
                res.on("end", () => {
                  const detail = pick?.(body);
                  done({
                    ok: (res.statusCode ?? 0) < 400,
                    status: res.statusCode,
                    ...(detail ? { detail } : {}),
                  });
                });
              },
            );
          } catch (err: any) {
            done({ ok: false, error: String(err?.message || err).slice(0, 120) });
            return;
          }
          req!.once("timeout", () => {
            req.destroy(new Error("timed out"));
          });
          req!.once("error", (err) => {
            done({ ok: false, error: String((err as any)?.code || err.message).slice(0, 120) });
          });
        });

      const controls = await Promise.all([
        fetchControl("google", "https://www.google.com/generate_204"),
        fetchControl("cloudflare", "https://cloudflare.com/cdn-cgi/trace", (body) => {
          // egress fingerprint for support: masked exit ip + colo, nothing else
          const ip = /^ip=(.+)$/m.exec(body)?.[1]?.trim();
          const loc = /^loc=(.+)$/m.exec(body)?.[1]?.trim();
          return ip ? `ip ${maskIp(ip)}${loc ? ` · ${loc}` : ""}` : loc ? loc : undefined;
        }),
      ]);

      // best-effort system traceroute to the api host, shows the dying hop.
      // unprivileged udp mode, skipped quietly when the tool is missing.
      const traceHost = list[0];
      let trace: MainNetResult["trace"] = null;
      if (traceHost) {
        const start = Date.now();
        const isWin = process.platform === "win32";
        const cmd = isWin ? "tracert" : "traceroute";
        const args = isWin
          ? ["-d", "-w", "1000", "-h", String(MAIN_NET_TRACE_MAX_HOPS), traceHost]
          : ["-n", "-w", "1", "-q", "1", "-m", String(MAIN_NET_TRACE_MAX_HOPS), traceHost];
        trace = await new Promise((resolve) => {
          execFile(cmd, args, { timeout: 30000, maxBuffer: 16 * 1024 }, (err, stdout) => {
            const hops = parseTraceOutput(String(stdout || ""));
            if (err && (err as any)?.code === "ENOENT") {
              resolve({ host: traceHost, ok: false, hops: [], ms: Date.now() - start, error: "traceroute not installed" });
            } else {
              resolve({
                host: traceHost,
                ok: hops.length > 0,
                hops,
                ms: Date.now() - start,
                ...(!err ? {} : { error: String((err as any)?.code || err.message).slice(0, 120) }),
              });
            }
          });
        });
      }

      let resolvers: string[] | undefined;
      try {
        resolvers = dns.getServers();
      } catch {
        resolvers = undefined;
      }

      return {
        dns: dnsChecks.map((d) => ({ ...d, ...(resolvers ? { resolvers } : {}) })),
        tcp: tcpChecks,
        tls: tlsChecks,
        controls,
        trace,
        platform: `${process.platform} ${process.arch}`,
      };
    });

    // electron-builder writes app-update.yml when a release feed is configured.
    const hasAppUpdateFeed = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, "app-update.yml"));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    let manualUpdateCheck = false;
    let activeUpdateDownload = false;
    let pendingReleaseNotes: string | undefined;

    autoUpdater.on("update-available", (info) => {
      activeUpdateDownload = true;
      pendingReleaseNotes = releaseNotesText(info.releaseNotes);
      mainWindow?.webContents.send("updater:update-available", {
        version: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: pendingReleaseNotes,
      });
    });

    autoUpdater.on("download-progress", (progressObj) => {
      mainWindow?.webContents.send("updater:download-progress", {
        percent: Math.round(progressObj.percent * 10) / 10,
        transferred: progressObj.transferred,
        total: progressObj.total,
        bytesPerSecond: progressObj.bytesPerSecond,
      });
    });

    autoUpdater.on("update-downloaded", (info) => {
      activeUpdateDownload = false;
      try {
        fs.writeFileSync(postUpdateInfoPath(), JSON.stringify({
          version: info.version,
          releaseNotes: releaseNotesText(info.releaseNotes) ?? pendingReleaseNotes,
        }), "utf8");
      } catch (error) {
        console.warn("Could not save post-update notes:", error);
      }
      mainWindow?.webContents.send("updater:update-downloaded", {
        version: info.version,
      });
    });

    autoUpdater.on("error", (err) => {
      console.error("\x1b[31m updater \x1b[0m autoUpdater error:", err?.message || err);
      if (manualUpdateCheck || activeUpdateDownload) {
        mainWindow?.webContents.send("updater:error", {
          message: err?.message || "Update check failed",
        });
      }
      activeUpdateDownload = false;
    });

    ipcMain.handle("updater:check-for-updates", async () => {
      if (!app.isPackaged || !hasAppUpdateFeed) {
        return { available: false, error: "Updates sind nur in der installierten Wavo-App verfügbar." };
      }
      manualUpdateCheck = true;
      try {
        const result = await autoUpdater.checkForUpdates();
        return {
          available: Boolean(result?.updateInfo?.version && result.updateInfo.version !== app.getVersion()),
          version: result?.updateInfo?.version,
          releaseNotes: releaseNotesText(result?.updateInfo?.releaseNotes),
        };
      } catch (err: any) {
        const message = String(err?.message || "Failed to check for updates");
        return { available: false, error: /404|latest\.yml|No published versions/i.test(message)
          ? "Es gibt noch kein veröffentlichtes Wavo-Release mit latest.yml auf GitHub."
          : message };
      } finally {
        manualUpdateCheck = false;
      }
    });

    ipcMain.handle("updater:download-update", async () => {
      if (!app.isPackaged || !hasAppUpdateFeed) {
        return { success: false, error: "Wavo updates are not configured" };
      }
      try {
        await autoUpdater.downloadUpdate();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || "Failed to download update" };
      }
    });

    ipcMain.handle("updater:get-post-update", () => {
      if (!app.isPackaged) return null;
      try {
        const info = JSON.parse(fs.readFileSync(postUpdateInfoPath(), "utf8")) as { version?: string; releaseNotes?: string };
        return info.version === app.getVersion() ? info : null;
      } catch { return null; }
    });

    ipcMain.handle("updater:quit-and-install", () => {
      setImmediate(() => {
        autoUpdater.quitAndInstall(true, true);
      });
      return true;
    });

    // OTA bundle updater IPC handlers
    ipcMain.handle("bundle:check", async () => {
      if (!bundleManager) {
        return { available: false, error: "Bundle updater inactive (dev mode)" };
      }
      return await bundleManager.checkForUpdates();
    });

    ipcMain.handle("bundle:download-and-install", async (_event, manifest) => {
      if (!bundleManager) {
        return { success: false, error: "Bundle updater inactive (dev mode)" };
      }
      return await bundleManager.downloadAndInstall(manifest);
    });

    ipcMain.handle("bundle:hot-swap", () => {
      if (!bundleManager) return false;
      return bundleManager.hotSwap();
    });

    ipcMain.handle("bundle:rollback", () => {
      if (!bundleManager) return false;
      return bundleManager.rollback();
    });

    ipcMain.handle("bundle:get-status", () => {
      const activeState = bundleManager?.getActiveState?.() || null;
      return {
        appVersion: app.getVersion(),
        bundleVersion: activeState?.bundleVersion || app.getVersion(),
        isOta: Boolean(activeState),
        sha256: activeState?.sha256 || null,
        effectivePath: bundleManager ? bundleManager.getEffectiveIndexPath() : RENDERER_DIST,
      };
    });

    // automatic update check after window initialization (packaged app only)
    if (app.isPackaged && (hasAppUpdateFeed || bundleManager)) {
      setTimeout(() => {
        if (hasAppUpdateFeed) {
          autoUpdater.checkForUpdates().catch((err) => {
            console.error("\x1b[31m updater \x1b[0m background check error:", err?.message || err);
          });
        }
        bundleManager?.checkForUpdates().catch((err) => {
          console.error("\x1b[31m bundle updater \x1b[0m check error:", err?.message || err);
        });
      }, 4000);

      // Keep checking for native releases while the app stays open.
      setInterval(() => {
        if (hasAppUpdateFeed) autoUpdater.checkForUpdates().catch(() => {});
        bundleManager?.checkForUpdates().catch(() => {});
      }, 4 * 60 * 60 * 1000);
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("will-quit", () => {
  stopBrandingWorker();
  discordPresence.destroy();
  shortcutRegistry?.destroy();
  touchBarManager?.unregisterShortcut();
  overlayManager?.unregisterShortcut();
  overlayManager?.destroy();
});
