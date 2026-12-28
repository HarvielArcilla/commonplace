# Install commonplace

commonplace runs on macOS, Windows and Linux. There is no account to create.

## Download

Download the app for your system:

| | |
|---|---|
| macOS, Apple Silicon (M1 and later) | [commonplace-mac-arm64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-arm64.dmg) |
| macOS, Intel | [commonplace-mac-x64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-x64.dmg) |
| Windows 10 and 11 (x64 and ARM) | [commonplace-windows-setup.exe](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-windows-setup.exe) |
| Linux | [commonplace-linux-x86_64.AppImage](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-linux-x86_64.AppImage) |

All versions are on the [releases page](https://github.com/HarvielArcilla/commonplace/releases). The builds aren't signed with a paid developer certificate, so your system asks for confirmation the first time:

- **macOS:** open the `.dmg` and drag commonplace to Applications. Open it; when macOS says it can't check the developer, open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** run the installer; if SmartScreen appears, choose **More info**, then **Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x`) and run it.

If your system asks whether commonplace may use the network, allow it, including on private networks. Otherwise other computers can’t reach yours.

## Updates

Updates download in the background, are verified against the project’s signature (see [Signed releases](../../README.md#signed-releases)), and are installed when you quit, or immediately with **Restart now**. You can turn this off under Settings → Updates. On a Mac, commonplace must be in a folder you can write to, such as Applications. If it can’t replace itself, it opens the new installer instead.

## Install from source

Install from source to follow the latest work on `main`. One command installs everything needed (including Git and Node.js, if missing) into `commonplace` in your home folder and adds a launcher. **Update and restart** in the app then updates it in place.

macOS or Linux (Terminal):

```sh
curl -fsSL https://raw.githubusercontent.com/HarvielArcilla/commonplace/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/HarvielArcilla/commonplace/main/scripts/install.ps1 | iex"
```

The scripts are short and commented, so you can review [install.sh](../../scripts/install.sh) or [install.ps1](../../scripts/install.ps1) before running them. Options: `COMMONPLACE_DIR` (install location), `COMMONPLACE_NO_SHORTCUT=1`.

The update check queries only GitHub’s public API for this project’s releases or commits, and sends no information about you or your files. Closing the window quits commonplace, and files stop syncing until you open it again.

To build it yourself, see [Manual setup](../../README.md#manual-setup).
