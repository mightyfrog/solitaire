# Classic Klondike Solitaire

**English** | [日本語](README.ja.md)

A lightweight, classic Klondike Solitaire game built with vanilla HTML, CSS, and JavaScript, paired with an optional native Windows desktop wrapper (Edge WebView2).

## Getting Started

### Play in a Browser (GitHub Pages / Local)
No build step is required. Open [index.html](index.html) directly in any modern browser to play.

### Build & Run as a Standalone Windows Desktop App
On Windows 10 / 11 (with .NET Framework 4.x and Microsoft Edge WebView2 Runtime), you can compile a **standalone single-file executable (`Solitaire.exe`, ~1 MB)** with the included build script:

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\build-app.ps1
```

On the first build, the script automatically downloads the Microsoft Edge WebView2 SDK DLLs from NuGet and embeds all DLLs, HTML/CSS/JS assets, and the icon directly into `Solitaire.exe`. Once built, `Solitaire.exe` can be copied anywhere and run on its own with no companion files.

- Use **Game → Exit** to close the desktop window.
- Preferences, mid-game board state, win-rate statistics, and window size are automatically saved to `%LOCALAPPDATA%\ClassicSolitaire\` (or `localStorage` in browser mode).

## Features & Options

- **Game Menu**
  - **Deal** (`F2`): Start a new deal.
  - **Undo** (`Ctrl+Z`): Step back through previous moves.
  - **Deck...**: Choose from 12 procedural card back designs (default: **Beach**).
  - **Options...**:
    - **Draw**: `Draw one` or `Draw three` (default).
    - **Scoring**: `Standard`, `Vegas`, or `None`.
    - **Timed game**: Track elapsed time (in Standard mode: `-2` points every 10 seconds, plus a time bonus of `floor(700000 / seconds)` when solved in 30+ seconds).
    - **Status bar**: Toggle the bottom status bar.
    - **Outline dragging**: Classic dotted wireframe drag mode.
    - **Keep score**: Available in Vegas mode to carry cumulative winnings across deals.
    - **Save game on exit**: Persist and resume an in-progress deal across window restarts.
    - **Show win rate** / **Reset**: Display and reset win-rate statistics (abandoned deals are excluded; only wins and confirmed deadlocks after cycling the remaining stock are counted).
- **Controls & Visuals**
  - Drag and drop cards or face-up stacks, double-click to send a playable card to its foundation, right-click the table to sweep eligible cards to foundations, and click exposed face-down tableau cards to flip them.
  - All 52 card faces are rendered as crisp vector SVGs for sharp typography and suit pips at any DPI or window size.
  - Bounded BFS deadlock detection (accounting for multi-step tableau splits and foundation pullbacks) with a **No More Moves** notification dialog after checking one full pass of the remaining stock.
  - Classic bouncing card cascade animation on victory.
