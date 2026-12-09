# NEXA Native Windows Desktop Shell & Supervised Python Agent

To run NEXA as a full transparent always-on-top Windows 10/11 desktop companion with supervised OS automation, multi-monitor anchoring, and global OS hotkeys:

## 1. Install the Local Windows Python Automation Agent
On Windows 10/11:
```powershell
cd python-agent
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```
When Electron starts on Windows, it automatically launches and supervises `python-agent/windows_agent.py` on `127.0.0.1:8765` with an ephemeral `NEXA_AGENT_TOKEN` Bearer secret and reconnect backoff. You can also run it manually:
```powershell
uvicorn windows_agent:app --host 127.0.0.1 --port 8765
```

## 2. Start the NEXA Backend + UI Server
From the project root:
```powershell
npm install
npm run dev
```

## 3. Launch the Electron Desktop Wrapper
Compile `electron/` and launch with Electron on Windows:
```powershell
npm run electron:compile
npx electron dist-electron/main.js
```

Once running on Windows:
- **Multi-Monitor Floating Companion**: Frameless transparent HWND stays above Windows applications, clamps to your selected monitor/offset, and respects **Lock Position**.
- **Emergency Stop & Granular Permissions**: Pause or stop all OS automation at any time from the tray menu or Settings -> Desktop Access.
- **Global Shortcuts**:
  - `Alt+Shift+O` wakes **Offline Desktop Companion** from any Windows app.
  - `Alt+Shift+A` wakes **Online AI Assistant** from any Windows app.
- **Configurable Close & Startup Behavior**: Choose between running in background tray vs. exiting completely, plus opt-in Windows Login Startup.
