# NeliPlay Desktop — Release & Auto-Update Publishing Guide

NeliPlay Desktop ships in two synchronized update layers:

1. **Live Website Content & UI Updates (Instant, Zero Reinstall):**
   - NeliPlay Desktop connects to `https://neliplay.ai.studio/` and clears stale Service Worker / HTTP caches cleanly on launch and after idle focus.
   - Whenever you publish updates to the NeliPlay website (new movies, posters, metadata, UI improvements, bug fixes), all desktop users automatically receive those changes the next time they open or refresh NeliPlay Desktop.

2. **Desktop Binary Auto-Updates (`electron-updater` + HTTPS `latest.yml`):**
   - Used when updating Electron/Chromium itself, native Windows menus, icons, deep-link handlers, or security settings.
   - Checks automatically over HTTPS on startup and every 4 hours, downloads in the background, verifies SHA-512 blockmap integrity, and never interrupts an active movie playback session.

---

## How to Publish a New Desktop Version on Windows

1. **Bump the desktop version** in BOTH `package.json` and `desktop/package.json` (for example, `"version": "1.0.1"`).
2. **Build the Windows release artifacts** on a Windows 10/11 machine with Node.js LTS:
   ```cmd
   build-windows.bat
   ```
   This compiles the web bundle (`dist/`) and runs `electron-builder` to output inside `release/`:
   - `release/NeliPlay-Setup.exe` (Windows Installer)
   - `release/NeliPlay-Setup.exe.blockmap` (Delta update blockmap)
   - `release/latest.yml` (SHA-512 & version manifest read by `electron-updater`)
   - `release/NeliPlay-Portable.exe` (Standalone Portable executable)

3. **Upload release files to HTTPS hosting (no credentials stored in source code):**
   Upload these 3 files together to your HTTPS static release directory:
   `https://neliplay.ai.studio/releases/win/`
   - `NeliPlay-Setup.exe`
   - `NeliPlay-Setup.exe.blockmap`
   - `latest.yml`
   *(Recommended hosting: Cloudflare R2 / AWS S3 behind HTTPS CDN, or GitHub Releases / static web server folder `/releases/win/` with MIME types `application/x-msdownload` and `text/yaml`).*

4. **Custom Update Feed URL Override (Optional):**
   You can test or point to another HTTPS release bucket without editing code by setting the environment variable:
   ```cmd
   set NELIPLAY_DESKTOP_UPDATE_URL=https://your-cdn.example.com/neliplay/win/
   ```

5. **Code Signing (Recommended for Production):**
   Before broad public Windows distribution, configure an Authenticode certificate (EV or Standard Code Signing) via standard `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` environment variables during CI/Windows builds to eliminate Microsoft Defender SmartScreen prompts and enable signature verification.
