# Classic Klondike Solitaire

[English](README.md) | **日本語**

クラシックなクロンダイク・ソリティア（Klondike Solitaire）の Web アプリ兼 Windows デスクトップラッパーです。

## 遊び方

### ブラウザで遊ぶ（GitHub Pages / ローカル）
ビルド不要で、[index.html](index.html) をそのままブラウザで開くだけでプレイできます。

### スタンドアロン Windows アプリとしてビルド・起動する
Windows 10 / 11（.NET Framework 4.x と Microsoft Edge WebView2 ランタイム環境）では、付属のビルドスクリプトで**単一ファイルで動作するスタンドアロン実行ファイル（`Solitaire.exe`・約 1 MB）**をビルドできます。

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File .\build-app.ps1
```

初回ビルド時に Microsoft Edge WebView2 SDK（NuGet パッケージ）から必要な DLL を自動取得し、DLL・HTML/CSS/JS・アイコンをすべて `Solitaire.exe` 内部に埋め込みます。ビルド後は `Solitaire.exe` 単体だけをデスクトップなど好きな場所へコピーしてそのまま起動できます。

- `Game` → `Exit` でウィンドウを終了できます。
- 設定・途中盤面・勝率統計・ウィンドウサイズは `%LOCALAPPDATA%\ClassicSolitaire\`（ブラウザ版では `localStorage`）に自動保存されます。

## 主な機能・オプション

- **Game メニュー**:
  - `Deal` (`F2`): 新しいゲームを配り直す
  - `Undo` (`Ctrl+Z`): 直前の操作を元に戻す
  - `Deck...`: 12 種類のカード裏面デザインを選択（デフォルトは **Beach**）
  - `Options...`:
    - **Draw**: `Draw one`（1枚めくる） / `Draw three`（3枚めくる・デフォルト）
    - **Scoring**: `Standard`（標準） / `Vegas`（ベガス） / `None`（なし）
    - **Timed game**: タイマー計測（Standard では 10 秒ごとに -2 点、30 秒以上クリアで `floor(700000 / 秒)` のタイムボーナス）
    - **Status bar**: 下部ステータスバーの表示切替
    - **Outline dragging**: ドラッグ時にカード本体ではなく点線枠（輪郭）のみ移動
    - **Keep score**: Vegas モード時のみ有効、複数ゲーム間でスコアを累計保持
    - **Save game on exit**: ウィンドウを閉じてもゲーム途中の盤面を自動保存・次回復元
    - **Show win rate** / **Reset**: 勝率・勝敗数の表示切替とリセット（途中放棄したゲームは勝率に含めず、クリアまたは完全な手詰まり＋山札 1 周確認後のみ集計）
- **操作・演出**:
  - ドラッグ＆ドロップ、ダブルクリックで組札へ移動、右クリックで移動可能なカードを組札へ一括移動、伏せ札クリックで表向きにする
  - 全 52 枚のカード表面をベクター SVG 描画（高 DPI 環境でもくっきり表示）
  - 手詰まり自動検出（有界 BFS による組札引き戻し・複数手連鎖対応）と通知ダイアログ
  - クリア時のカード跳ねカスケード演出
