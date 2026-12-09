"""
NEXA Windows 10/11 Local Automation Agent (127.0.0.1:8765)
Strictly allowlisted offline Windows desktop actions for Python 3.12+.
Zero shell=True arbitrary execution. Zero UAC bypasses.
Honest OS detection: returns 501 requiresWindowsAgent when not executed on Windows.
"""

from __future__ import annotations

import ctypes
import datetime
import os
import platform
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import psutil
from fastapi import FastAPI, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

app = FastAPI(title="NEXA Windows Automation Agent", version="2.0.0")

# Ephemeral local token injected by Electron main process or Node bridge when configured
AGENT_AUTH_TOKEN = os.environ.get("NEXA_AGENT_TOKEN", "").strip()

# Emergency stop latch controlled via /stop and /resume
_stop_lock = threading.Lock()
_automation_stopped = False


def is_automation_stopped() -> bool:
    with _stop_lock:
        return _automation_stopped


def set_automation_stopped(value: bool) -> None:
    global _automation_stopped
    with _stop_lock:
        _automation_stopped = value


class ExecuteRequest(BaseModel):
    requestId: Optional[str] = None
    action: str
    args: Dict[str, Any] = Field(default_factory=dict)
    permissions: Dict[str, bool] = Field(default_factory=dict)


ALLOWLISTED_APPS: Dict[str, List[str]] = {
    "notepad": ["notepad.exe"],
    "calculator": ["calc.exe"],
    "calc": ["calc.exe"],
    "task manager": ["taskmgr.exe"],
    "paint": ["mspaint.exe"],
    "settings": ["explorer.exe", "ms-settings:"],
    "cmd": ["cmd.exe"],
    "terminal": ["wt.exe"],
    "snipping tool": ["snippingtool.exe"],
    "wordpad": ["write.exe"],
}

ALLOWLISTED_PROCESS_NAMES: Dict[str, List[str]] = {
    "notepad": ["notepad.exe"],
    "calculator": ["CalculatorApp.exe", "calc.exe", "ApplicationFrameHost.exe"],
    "calc": ["CalculatorApp.exe", "calc.exe"],
    "paint": ["mspaint.exe"],
    "snipping tool": ["SnippingTool.exe", "ScreenSketch.exe"],
    "cmd": ["cmd.exe"],
    "terminal": ["WindowsTerminal.exe", "wt.exe"],
}

ALLOWLISTED_DOCUMENT_EXTS = {
    ".txt",
    ".md",
    ".json",
    ".csv",
    ".log",
    ".pdf",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".docx",
    ".xlsx",
    ".pptx",
}

ALLOWLISTED_FOLDERS = ("downloads", "documents", "desktop", "pictures", "music", "workspace")

# Map actions -> permission bucket
ACTION_PERMISSION_MAP: Dict[str, str] = {
    "open_explorer": "appsControl",
    "open_downloads": "fileReadSearch",
    "open_documents": "fileReadSearch",
    "open_desktop": "fileReadSearch",
    "open_folder": "fileReadSearch",
    "launch_app": "appsControl",
    "close_app": "appsControl",
    "list_files": "fileReadSearch",
    "search_files": "fileReadSearch",
    "file_metadata": "fileReadSearch",
    "open_document": "fileReadSearch",
    "create_folder": "fileModify",
    "create_file": "fileModify",
    "rename_file": "fileModify",
    "copy_file": "fileModify",
    "move_file": "fileModify",
    "delete_file": "fileDelete",
    "volume_up": "mediaVolume",
    "volume_down": "mediaVolume",
    "mute_audio": "mediaVolume",
    "unmute_audio": "mediaVolume",
    "media_play_pause": "mediaVolume",
    "media_next": "mediaVolume",
    "media_prev": "mediaVolume",
    "battery_status": "systemInfoLock",
    "system_info": "systemInfoLock",
    "lock_pc": "systemInfoLock",
    "take_screenshot": "screenshots",
    "active_window": "windowAutomation",
    "manage_window": "windowAutomation",
    "input_automation": "inputAutomation",
    "run_workflow": "windowAutomation",
}

# Windows virtual key codes
VK_VOLUME_MUTE = 0xAD
VK_VOLUME_DOWN = 0xAE
VK_VOLUME_UP = 0xAF
VK_MEDIA_NEXT_TRACK = 0xB0
VK_MEDIA_PREV_TRACK = 0xB1
VK_MEDIA_PLAY_PAUSE = 0xB3

ALLOWED_VK_KEYS: Dict[str, int] = {
    "enter": 0x0D,
    "return": 0x0D,
    "escape": 0x1B,
    "esc": 0x1B,
    "space": 0x20,
    "tab": 0x09,
    "left": 0x25,
    "up": 0x26,
    "right": 0x27,
    "down": 0x28,
    "pageup": 0x21,
    "pagedown": 0x22,
}


def make_envelope(
    *,
    ok: bool,
    request_id: str,
    action: str,
    status: str,
    reply: str,
    data: Optional[Dict[str, Any]] = None,
    error: Optional[str] = None,
    requires_windows_agent: bool = False,
    started_at: Optional[float] = None,
) -> Dict[str, Any]:
    latency_ms = round((time.perf_counter() - started_at) * 1000, 2) if started_at else 0.0
    return {
        "ok": ok,
        "requestId": request_id,
        "action": action,
        "status": status,
        "reply": reply,
        "data": data or {},
        "error": error,
        "requiresWindowsAgent": requires_windows_agent,
        "latencyMs": latency_ms,
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }


def _verify_auth(authorization: Optional[str]) -> bool:
    if not AGENT_AUTH_TOKEN:
        return True
    if not authorization:
        return False
    scheme, _, token = authorization.partition(" ")
    return scheme.lower() == "bearer" and token.strip() == AGENT_AUTH_TOKEN


def _send_vk(vk_code: int) -> None:
    if platform.system() != "Windows":
        raise RuntimeError("Windows virtual key dispatch requires Windows OS.")
    user32 = ctypes.windll.user32
    user32.keybd_event(vk_code, 0, 0, 0)
    user32.keybd_event(vk_code, 0, 2, 0)


def _get_workspace_dir() -> Path:
    base = (Path.home() / "Documents" / "NEXA-Workspace").resolve()
    base.mkdir(parents=True, exist_ok=True)
    return base


def _resolve_permitted_root(scope: str) -> Optional[Path]:
    home = Path.home().resolve()
    clean = (scope or "workspace").strip().lower()
    mapping = {
        "workspace": _get_workspace_dir(),
        "documents": (home / "Documents").resolve(),
        "downloads": (home / "Downloads").resolve(),
        "desktop": (home / "Desktop").resolve(),
        "pictures": (home / "Pictures").resolve(),
        "music": (home / "Music").resolve(),
    }
    return mapping.get(clean)


def _safe_child_path(base_dir: Path, rel_path: str) -> Optional[Path]:
    clean = (rel_path or "").strip().lstrip("/\\")
    if not clean or ".." in clean or "\x00" in clean:
        return None
    if ":" in clean:
        return None
    candidate = (base_dir / clean).resolve()
    try:
        if not candidate.is_relative_to(base_dir):
            return None
    except AttributeError:
        if base_dir not in candidate.parents and candidate != base_dir:
            return None
    if candidate == base_dir:
        return None
    return candidate


def _collect_system_info() -> Dict[str, Any]:
    battery = psutil.sensors_battery()
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage(str(Path.home().anchor or "/"))
    cpu_pct = psutil.cpu_percent(interval=0.1)
    boot_ts = psutil.boot_time()
    uptime_min = max(0, int((time.time() - boot_ts) // 60))

    return {
        "os": platform.system(),
        "release": platform.release(),
        "version": platform.version(),
        "machine": platform.machine(),
        "cpuPercent": cpu_pct,
        "cpuCores": psutil.cpu_count(logical=True),
        "ramFreeMb": mem.available // (1024 * 1024),
        "ramTotalMb": mem.total // (1024 * 1024),
        "ramUsedPercent": mem.percent,
        "diskFreeGb": round(disk.free / (1024**3), 1),
        "diskTotalGb": round(disk.total / (1024**3), 1),
        "uptimeMinutes": uptime_min,
        "batteryPercent": round(battery.percent) if battery is not None else None,
        "powerPlugged": bool(battery.power_plugged) if battery is not None else None,
    }


def _check_permission(action: str, permissions: Dict[str, bool]) -> Optional[str]:
    if not permissions:
        return None
    bucket = ACTION_PERMISSION_MAP.get(action)
    if bucket and permissions.get(bucket) is False:
        return bucket
    return None


@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    if request.url.path == "/health":
        return await call_next(request)
    if not _verify_auth(request.headers.get("authorization")):
        req_id = f"auth-{uuid.uuid4().hex[:8]}"
        return JSONResponse(
            status_code=401,
            content=make_envelope(
                ok=False,
                request_id=req_id,
                action="auth",
                status="unauthorized",
                reply="Unauthorized request to NEXA Windows Agent (invalid or missing local token).",
                error="UNAUTHORIZED",
            ),
        )
    return await call_next(request)


@app.get("/health")
def health():
    has_uia = False
    has_win32 = False
    if platform.system() == "Windows":
        try:
            import win32gui  # type: ignore  # noqa: F401
            has_win32 = True
        except ImportError:
            has_win32 = False
        try:
            import uiautomation  # type: ignore  # noqa: F401
            has_uia = True
        except ImportError:
            has_uia = False

    return {
        "ok": True,
        "status": "stopped" if is_automation_stopped() else "connected",
        "automationStopped": is_automation_stopped(),
        "platform": platform.system(),
        "release": platform.release(),
        "pythonVersion": platform.python_version(),
        "authRequired": bool(AGENT_AUTH_TOKEN),
        "nativeModules": {
            "pywin32": has_win32,
            "uiAutomation": has_uia,
        },
        "capabilities": sorted(list(ACTION_PERMISSION_MAP.keys())),
    }


@app.post("/stop")
def emergency_stop():
    set_automation_stopped(True)
    req_id = f"stop-{uuid.uuid4().hex[:8]}"
    return make_envelope(
        ok=True,
        request_id=req_id,
        action="stop_automation",
        status="stopped",
        reply="Emergency Stop engaged. All pending Windows automation steps halted.",
        data={"automationStopped": True},
    )


@app.post("/resume")
def resume_automation():
    set_automation_stopped(False)
    req_id = f"resume-{uuid.uuid4().hex[:8]}"
    return make_envelope(
        ok=True,
        request_id=req_id,
        action="resume_automation",
        status="connected",
        reply="Automation resumed.",
        data={"automationStopped": False},
    )


def _execute_single_action(
    action: str,
    args: Dict[str, Any],
    permissions: Dict[str, bool],
    req_id: str,
    started_at: float,
) -> JSONResponse | Dict[str, Any]:
    if action == "stop_automation":
        set_automation_stopped(True)
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="stopped",
            reply="Automation emergency stop activated.",
            data={"automationStopped": True},
            started_at=started_at,
        )

    if action == "resume_automation":
        set_automation_stopped(False)
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="connected",
            reply="Automation resumed.",
            data={"automationStopped": False},
            started_at=started_at,
        )

    if is_automation_stopped():
        return JSONResponse(
            status_code=423,
            content=make_envelope(
                ok=False,
                request_id=req_id,
                action=action,
                status="stopped",
                reply="Automation is paused by Emergency Stop. Click Resume in Desktop Access Settings to continue.",
                error="AUTOMATION_STOPPED",
                started_at=started_at,
            ),
        )

    denied_bucket = _check_permission(action, permissions)
    if denied_bucket:
        return JSONResponse(
            status_code=403,
            content=make_envelope(
                ok=False,
                request_id=req_id,
                action=action,
                status="denied",
                reply=f"Capability '{denied_bucket}' is disabled in Desktop Access Permissions.",
                error=f"PERMISSION_DENIED:{denied_bucket}",
                started_at=started_at,
            ),
        )

    # Read-only hardware/system telemetry works cross-platform cleanly
    if action in ("battery_status", "system_info"):
        info = _collect_system_info()
        if action == "battery_status":
            if info["batteryPercent"] is None:
                reply = f"AC desktop power (no battery sensor). Free RAM: {info['ramFreeMb']} MB / {info['ramTotalMb']} MB."
            else:
                plugged = "plugged in" if info["powerPlugged"] else "on battery"
                reply = f"Battery is at {info['batteryPercent']}% ({plugged}). Free RAM: {info['ramFreeMb']} MB / {info['ramTotalMb']} MB."
        else:
            batt = f"{info['batteryPercent']}%" if info["batteryPercent"] is not None else "AC"
            reply = (
                f"{info['os']} {info['release']} · CPU {info['cpuPercent']}% ({info['cpuCores']} cores) · "
                f"RAM {info['ramFreeMb']}/{info['ramTotalMb']} MB free · Disk {info['diskFreeGb']}/{info['diskTotalGb']} GB free · Power {batt}"
            )
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="executed",
            reply=reply,
            data=info,
            started_at=started_at,
        )

    if platform.system() != "Windows":
        return JSONResponse(
            status_code=501,
            content=make_envelope(
                ok=False,
                request_id=req_id,
                action=action,
                status="requires_windows_agent",
                reply=f"Action '{action}' requires running windows_agent.py natively on Windows 10/11 (current OS: {platform.system()}).",
                error="REQUIRES_WINDOWS_OS",
                requires_windows_agent=True,
                started_at=started_at,
            ),
        )

    user_home = Path.home().resolve()

    if action == "open_explorer":
        subprocess.Popen(["explorer.exe"])
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Opened Windows File Explorer.", started_at=started_at)

    if action == "open_downloads":
        subprocess.Popen(["explorer.exe", str(user_home / "Downloads")])
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Opened Downloads folder.", started_at=started_at)

    if action == "open_documents":
        subprocess.Popen(["explorer.exe", str(user_home / "Documents")])
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Opened Documents folder.", started_at=started_at)

    if action == "open_desktop":
        subprocess.Popen(["explorer.exe", str(user_home / "Desktop")])
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Opened Desktop folder.", started_at=started_at)

    if action == "open_folder":
        key = str(args.get("folder", "")).strip().lower()
        target_dir = _resolve_permitted_root(key)
        if not target_dir or key not in ALLOWLISTED_FOLDERS:
            return JSONResponse(
                status_code=403,
                content=make_envelope(
                    ok=False,
                    request_id=req_id,
                    action=action,
                    status="denied",
                    reply="Only allowlisted user folders (Downloads, Documents, Desktop, Pictures, Music, Workspace) can be opened.",
                    error="FOLDER_NOT_ALLOWLISTED",
                    started_at=started_at,
                ),
            )
        subprocess.Popen(["explorer.exe", str(target_dir)])
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Opened {key.title()} folder.", started_at=started_at)

    if action == "launch_app":
        app_key = str(args.get("app", "")).strip().lower()
        cmd = ALLOWLISTED_APPS.get(app_key)
        if not cmd:
            return JSONResponse(
                status_code=403,
                content=make_envelope(
                    ok=False,
                    request_id=req_id,
                    action=action,
                    status="denied",
                    reply=f"Application '{app_key}' is not in the NEXA Windows allowlist.",
                    error="APP_NOT_ALLOWLISTED",
                    started_at=started_at,
                ),
            )
        try:
            subprocess.Popen(cmd)
        except FileNotFoundError:
            if app_key == "terminal":
                subprocess.Popen(["cmd.exe"])
            else:
                raise
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Launched {app_key}.", started_at=started_at)

    if action == "close_app":
        app_key = str(args.get("app", "")).strip().lower()
        proc_names = ALLOWLISTED_PROCESS_NAMES.get(app_key)
        if not proc_names:
            return JSONResponse(
                status_code=403,
                content=make_envelope(
                    ok=False,
                    request_id=req_id,
                    action=action,
                    status="denied",
                    reply=f"Closing '{app_key}' is not permitted; only allowlisted user applications can be closed.",
                    error="APP_NOT_ALLOWLISTED",
                    started_at=started_at,
                ),
            )
        lower_targets = {p.lower() for p in proc_names}
        closed_count = 0
        for proc in psutil.process_iter(["pid", "name"]):
            try:
                pname = (proc.info.get("name") or "").lower()
                if pname in lower_targets:
                    proc.terminate()
                    closed_count += 1
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="executed",
            reply=f"Sent graceful close to {closed_count} '{app_key}' process(es)." if closed_count else f"No running '{app_key}' process found.",
            data={"closedCount": closed_count},
            started_at=started_at,
        )

    if action == "volume_up":
        _send_vk(VK_VOLUME_UP)
        _send_vk(VK_VOLUME_UP)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Increased Windows volume.", started_at=started_at)

    if action == "volume_down":
        _send_vk(VK_VOLUME_DOWN)
        _send_vk(VK_VOLUME_DOWN)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Decreased Windows volume.", started_at=started_at)

    if action in ("mute_audio", "unmute_audio"):
        _send_vk(VK_VOLUME_MUTE)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Toggled Windows audio mute.", started_at=started_at)

    if action == "media_play_pause":
        _send_vk(VK_MEDIA_PLAY_PAUSE)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Toggled Windows media playback.", started_at=started_at)

    if action == "media_next":
        _send_vk(VK_MEDIA_NEXT_TRACK)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Skipped to next media track.", started_at=started_at)

    if action == "media_prev":
        _send_vk(VK_MEDIA_PREV_TRACK)
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Returned to previous media track.", started_at=started_at)

    if action == "lock_pc":
        ctypes.windll.user32.LockWorkStation()
        return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply="Locked Windows workstation.", started_at=started_at)

    if action == "take_screenshot":
        workspace_dir = _get_workspace_dir()
        shots_dir = (workspace_dir / "screenshots").resolve()
        shots_dir.mkdir(parents=True, exist_ok=True)
        fname = f"nexa-shot-{datetime.datetime.now().strftime('%Y%m%d-%H%M%S')}.png"
        out_path = shots_dir / fname
        try:
            import mss  # type: ignore

            with mss.mss() as sct:
                sct.shot(mon=1, output=str(out_path))
        except ImportError:
            from PIL import ImageGrab  # type: ignore

            img = ImageGrab.grab()
            img.save(str(out_path))
        size_kb = round(out_path.stat().st_size / 1024, 1)
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="executed",
            reply=f"Captured desktop screenshot to Documents/NEXA-Workspace/screenshots/{fname} ({size_kb} KB).",
            data={"fileName": fname, "path": str(out_path), "sizeKb": size_kb},
            started_at=started_at,
        )

    if action == "active_window":
        try:
            import win32gui  # type: ignore
            import win32process  # type: ignore

            hwnd = win32gui.GetForegroundWindow()
            title = win32gui.GetWindowText(hwnd) if hwnd else ""
            _, pid = win32process.GetWindowThreadProcessId(hwnd) if hwnd else (0, 0)
            proc_name = ""
            if pid:
                try:
                    proc_name = psutil.Process(pid).name()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    proc_name = ""
            return make_envelope(
                ok=True,
                request_id=req_id,
                action=action,
                status="executed",
                reply=f"Active window: \"{title or 'Untitled'}\" ({proc_name or 'unknown'}, PID {pid}).",
                data={"hwnd": hwnd, "title": title, "processName": proc_name, "pid": pid},
                started_at=started_at,
            )
        except ImportError as exc:
            return JSONResponse(
                status_code=500,
                content=make_envelope(
                    ok=False,
                    request_id=req_id,
                    action=action,
                    status="error",
                    reply=f"pywin32 is required for active window inspection: {exc}",
                    error="MISSING_PYWIN32",
                    started_at=started_at,
                ),
            )

    if action == "manage_window":
        operation = str(args.get("operation", "focus")).strip().lower()
        target_hint = str(args.get("target", "")).strip().lower()
        if operation not in ("focus", "minimize", "maximize", "restore", "close"):
            return JSONResponse(status_code=400, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Unsupported window operation.", error="INVALID_OPERATION", started_at=started_at))
        try:
            import win32con  # type: ignore
            import win32gui  # type: ignore
            import win32process  # type: ignore

            allowed_names = {n.lower() for names in ALLOWLISTED_PROCESS_NAMES.values() for n in names}
            matched_hwnd = 0
            matched_title = ""

            def _enum_cb(hwnd, _extra):
                nonlocal matched_hwnd, matched_title
                if matched_hwnd or not win32gui.IsWindowVisible(hwnd):
                    return
                title = win32gui.GetWindowText(hwnd) or ""
                if not title:
                    return
                _, pid = win32process.GetWindowThreadProcessId(hwnd)
                try:
                    pname = psutil.Process(pid).name().lower()
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pname = ""
                if pname not in allowed_names:
                    return
                if not target_hint or target_hint in title.lower() or target_hint in pname:
                    matched_hwnd = hwnd
                    matched_title = title

            win32gui.EnumWindows(_enum_cb, None)
            if not matched_hwnd:
                return JSONResponse(
                    status_code=404,
                    content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply=f"No open allowlisted window matching '{target_hint}' was found.", error="WINDOW_NOT_FOUND", started_at=started_at),
                )

            if operation == "minimize":
                win32gui.ShowWindow(matched_hwnd, win32con.SW_MINIMIZE)
            elif operation == "maximize":
                win32gui.ShowWindow(matched_hwnd, win32con.SW_MAXIMIZE)
            elif operation == "restore":
                win32gui.ShowWindow(matched_hwnd, win32con.SW_RESTORE)
            elif operation == "focus":
                win32gui.ShowWindow(matched_hwnd, win32con.SW_RESTORE)
                win32gui.SetForegroundWindow(matched_hwnd)
            elif operation == "close":
                win32gui.PostMessage(matched_hwnd, win32con.WM_CLOSE, 0, 0)

            return make_envelope(
                ok=True,
                request_id=req_id,
                action=action,
                status="executed",
                reply=f"Applied '{operation}' to \"{matched_title}\".",
                data={"hwnd": matched_hwnd, "title": matched_title, "operation": operation},
                started_at=started_at,
            )
        except ImportError as exc:
            return JSONResponse(status_code=500, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply=f"pywin32 unavailable: {exc}", error="MISSING_PYWIN32", started_at=started_at))

    if action == "input_automation":
        kind = str(args.get("kind", "")).strip().lower()
        if kind == "press_key":
            key_name = str(args.get("key", "")).strip().lower()
            vk = ALLOWED_VK_KEYS.get(key_name)
            if not vk:
                return JSONResponse(status_code=403, content=make_envelope(ok=False, request_id=req_id, action=action, status="denied", reply=f"Key '{key_name}' is not in the safe key allowlist.", error="KEY_NOT_ALLOWED", started_at=started_at))
            _send_vk(vk)
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Dispatched key '{key_name}'.", started_at=started_at)

        if kind == "mouse_move":
            x = int(args.get("x", 0))
            y = int(args.get("y", 0))
            ctypes.windll.user32.SetCursorPos(max(0, x), max(0, y))
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Moved cursor to ({x}, {y}).", started_at=started_at)

        return JSONResponse(status_code=400, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Specify kind='press_key' or 'mouse_move'.", error="INVALID_INPUT_KIND", started_at=started_at))

    if action in (
        "create_folder",
        "create_file",
        "list_files",
        "search_files",
        "rename_file",
        "copy_file",
        "move_file",
        "delete_file",
        "open_document",
        "file_metadata",
    ):
        scope = str(args.get("scope", "workspace")).strip().lower()
        base_dir = _resolve_permitted_root(scope) or _get_workspace_dir()

        if action == "create_folder":
            target = _safe_child_path(_get_workspace_dir(), str(args.get("name", "")))
            if not target:
                return JSONResponse(status_code=400, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Invalid folder name inside NEXA-Workspace.", error="INVALID_PATH", started_at=started_at))
            target.mkdir(parents=True, exist_ok=True)
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Created folder '{args.get('name')}' in Documents/NEXA-Workspace.", started_at=started_at)

        if action == "create_file":
            target = _safe_child_path(_get_workspace_dir(), str(args.get("name", "")))
            if not target or target.suffix.lower() not in (".txt", ".md", ".json", ".csv", ".log"):
                return JSONResponse(status_code=400, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Specify a valid text/markdown/json filename inside NEXA-Workspace.", error="INVALID_FILE_NAME", started_at=started_at))
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(str(args.get("content", "")), encoding="utf-8")
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Created file '{target.name}' in Documents/NEXA-Workspace.", started_at=started_at)

        if action in ("rename_file", "copy_file", "move_file"):
            ws = _get_workspace_dir()
            src = _safe_child_path(ws, str(args.get("source", "")))
            dst = _safe_child_path(ws, str(args.get("target", "")))
            if not src or not dst or not src.exists():
                return JSONResponse(status_code=404, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Source or target invalid inside NEXA-Workspace.", error="FILE_NOT_FOUND", started_at=started_at))
            dst.parent.mkdir(parents=True, exist_ok=True)
            if action == "copy_file":
                if src.is_dir():
                    shutil.copytree(src, dst, dirs_exist_ok=True)
                else:
                    shutil.copy2(src, dst)
                return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Copied '{args.get('source')}' to '{args.get('target')}'.", started_at=started_at)
            shutil.move(str(src), str(dst))
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Updated '{args.get('source')}' -> '{args.get('target')}'.", started_at=started_at)

        if action == "delete_file":
            ws = _get_workspace_dir()
            target = _safe_child_path(ws, str(args.get("name", "")))
            if not target or not target.exists():
                return JSONResponse(status_code=404, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="File or folder not found inside NEXA-Workspace.", error="FILE_NOT_FOUND", started_at=started_at))
            if target.is_dir():
                shutil.rmtree(target)
            else:
                target.unlink()
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Deleted '{target.name}' from Documents/NEXA-Workspace.", started_at=started_at)

        if action == "open_document":
            target = _safe_child_path(base_dir, str(args.get("name", "")))
            if not target or not target.is_file() or target.suffix.lower() not in ALLOWLISTED_DOCUMENT_EXTS:
                return JSONResponse(status_code=403, content=make_envelope(ok=False, request_id=req_id, action=action, status="denied", reply="Document missing or unsupported extension (only standard safe document/image formats are permitted).", error="UNSUPPORTED_DOCUMENT", started_at=started_at))
            os.startfile(str(target))  # type: ignore[attr-defined]
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"Opened document '{target.name}'.", started_at=started_at)

        if action == "file_metadata":
            target = _safe_child_path(base_dir, str(args.get("name", "")))
            if not target or not target.exists():
                return JSONResponse(status_code=404, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Requested file not found in permitted folder.", error="FILE_NOT_FOUND", started_at=started_at))
            st = target.stat()
            meta = {
                "name": target.name,
                "isDir": target.is_dir(),
                "sizeBytes": st.st_size,
                "modifiedAt": datetime.datetime.fromtimestamp(st.st_mtime, datetime.timezone.utc).isoformat(),
            }
            return make_envelope(ok=True, request_id=req_id, action=action, status="executed", reply=f"{target.name}: {st.st_size} bytes, modified {meta['modifiedAt'][:16]}.", data=meta, started_at=started_at)

        # list_files / search_files
        query = str(args.get("query", "")).lower().strip()
        matches: List[str] = []
        if base_dir.exists():
            for p in base_dir.rglob("*") if query else base_dir.iterdir():
                if len(matches) >= 24:
                    break
                if not query or query in p.name.lower():
                    rel = p.relative_to(base_dir)
                    matches.append(f"[{'DIR' if p.is_dir() else 'FILE'}] {rel}")
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="executed",
            reply=f"{scope.title()} ({len(matches)}): {', '.join(matches[:14])}" if matches else f"No matching files in {scope.title()}.",
            data={"entries": matches},
            started_at=started_at,
        )

    if action == "run_workflow":
        steps = args.get("steps")
        if not isinstance(steps, list) or len(steps) == 0 or len(steps) > 8:
            return JSONResponse(status_code=400, content=make_envelope(ok=False, request_id=req_id, action=action, status="error", reply="Workflow requires 1 to 8 allowlisted steps.", error="INVALID_WORKFLOW", started_at=started_at))
        results = []
        for idx, step in enumerate(steps):
            if is_automation_stopped():
                return JSONResponse(status_code=423, content=make_envelope(ok=False, request_id=req_id, action=action, status="stopped", reply=f"Workflow aborted at step {idx + 1} by Emergency Stop.", data={"steps": results}, error="AUTOMATION_STOPPED", started_at=started_at))
            if not isinstance(step, dict) or not isinstance(step.get("action"), str):
                continue
            step_action = step["action"]
            if step_action == "run_workflow":
                continue
            res = _execute_single_action(step_action, step.get("args") or {}, permissions, f"{req_id}-s{idx}", time.perf_counter())
            if isinstance(res, JSONResponse):
                return res
            results.append(res.get("reply"))
        return make_envelope(
            ok=True,
            request_id=req_id,
            action=action,
            status="executed",
            reply=f"Completed {len(results)}-step workflow: {' -> '.join(str(r) for r in results)}",
            data={"steps": results},
            started_at=started_at,
        )

    return JSONResponse(
        status_code=400,
        content=make_envelope(
            ok=False,
            request_id=req_id,
            action=action,
            status="error",
            reply=f"Unknown Windows action: {action}",
            error="UNKNOWN_ACTION",
            started_at=started_at,
        ),
    )


@app.post("/execute")
def execute_command(req: ExecuteRequest):
    req_id = req.requestId or f"req-{uuid.uuid4().hex[:10]}"
    started_at = time.perf_counter()
    return _execute_single_action(
        req.action,
        req.args or {},
        req.permissions or {},
        req_id,
        started_at,
    )
