/* Classic Klondike Solitaire Card Art Generator
 * - All 52 card faces & stock markers are pure vector SVGs (razor-sharp at any DPI/size)
 * - All 12 classic card backs are rendered at 4x HiDPI (284x384)
 */
(function (global) {
  'use strict';

  const BASE_W = 71;
  const BASE_H = 96;
  const BACK_SCALE = 4;
  const CANVAS_W = BASE_W * BACK_SCALE;
  const CANVAS_H = BASE_H * BACK_SCALE;

  const SUITS = ['spades', 'hearts', 'clubs', 'diamonds'];
  const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const RANK_LABELS = {
    1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
    8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K'
  };

  const CARD_BACKS = [
    { id: 'dolphin', name: 'Dolphin' },
    { id: 'beach', name: 'Beach' },
    { id: 'castle', name: 'Castle' },
    { id: 'shell', name: 'Shell' },
    { id: 'coffee', name: 'Coffee' },
    { id: 'shortcake', name: 'Shortcake' },
    { id: 'roses', name: 'Roses' },
    { id: 'robot', name: 'Robot' },
    { id: 'fish_cyan', name: 'Reef Fish' },
    { id: 'fish_dark', name: 'Deep Fish' },
    { id: 'crosshatch', name: 'Crosshatch' },
    { id: 'weave_red', name: 'Red Plaid' },
    { id: 'weave_blue', name: 'Blue Weave' },
    { id: 'vine_black', name: 'Black Vine' },
    { id: 'vine_blue', name: 'Blue Vine' }
  ];

  const faceCache = new Map();
  const backCache = new Map();
  const markerCache = new Map();

  function suitColor(suit) {
    return (suit === 'hearts' || suit === 'diamonds') ? '#e00000' : '#000000';
  }

  function svgToDataUrl(svgString) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString);
  }

  /* ==================== Crisp Vector Suit Paths (normalized around 0,0, unit radius ~10) ==================== */
  function svgSuitPath(suit, cx, cy, size, inverted) {
    const color = suitColor(suit);
    const s = size / 10;
    const rot = inverted ? ' rotate(180)' : '';
    const transform = `translate(${cx.toFixed(2)},${cy.toFixed(2)})${rot} scale(${s.toFixed(4)})`;

    if (suit === 'spades') {
      return `<path transform="${transform}" fill="${color}" d="M0,-9.6 C3.8,-4.6 9.2,-1.0 9.0,2.8 C8.8,6.2 4.5,7.0 1.5,4.0 L3.7,9.4 L-3.7,9.4 L-1.5,4.0 C-4.5,7.0 -8.8,6.2 -9.0,2.8 C-9.2,-1.0 -3.8,-4.6 0,-9.6 Z"/>`;
    }
    if (suit === 'hearts') {
      return `<path transform="${transform}" fill="${color}" d="M0,9.4 C-5.8,4.6 -9.6,0.2 -9.4,-3.4 C-9.2,-7.6 -4.6,-9.2 -1.2,-5.8 L0,-4.0 L1.2,-5.8 C4.6,-9.2 9.2,-7.6 9.4,-3.4 C9.6,0.2 5.8,4.6 0,9.4 Z"/>`;
    }
    if (suit === 'diamonds') {
      return `<path transform="${transform}" fill="${color}" d="M0,-9.8 L8.0,0 L0,9.8 L-8.0,0 Z"/>`;
    }
    // clubs
    return `<g transform="${transform}" fill="${color}">
      <circle cx="0" cy="-4.3" r="4.1"/>
      <circle cx="-4.4" cy="1.3" r="4.1"/>
      <circle cx="4.4" cy="1.3" r="4.1"/>
      <path d="M0,-1.0 L3.5,9.4 L-3.5,9.4 Z"/>
    </g>`;
  }

  /* Crisp, bold corner rank & suit pip (top-left and inverted bottom-right) */
  function svgCornerIndex(rank, suit, inverted) {
    const color = suitColor(suit);
    const label = RANK_LABELS[rank];
    const groupTransform = inverted ? ` transform="translate(${BASE_W},${BASE_H}) rotate(180)"` : '';

    let textMarkup;
    if (rank === 10) {
      // Classic bold narrow "10" that fits cleanly in the left margin without crowding center pips
      textMarkup = `<text x="7.6" y="13.8" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, Tahoma, sans-serif" font-weight="900" font-size="13.2" transform="translate(7.6,0) scale(0.76,1) translate(-7.6,0)" letter-spacing="-0.8">10</text>`;
    } else {
      textMarkup = `<text x="7.6" y="13.8" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, Tahoma, sans-serif" font-weight="900" font-size="13.2">${label}</text>`;
    }

    const pipMarkup = svgSuitPath(suit, 7.6, 20.6, 4.5, false);
    return `<g${groupTransform}>${textMarkup}${pipMarkup}</g>`;
  }

  /* Classic pip coordinates: top row sits high (~15.5-16.5) so big suit tops peek cleanly at 15px stack offset */
  const PIP_LAYOUTS = {
    1: [[35.5, 48, false]],
    2: [[35.5, 16.5, false], [35.5, 79.5, true]],
    3: [[35.5, 16.5, false], [35.5, 48, false], [35.5, 79.5, true]],
    4: [[24.5, 16.5, false], [46.5, 16.5, false], [24.5, 79.5, true], [46.5, 79.5, true]],
    5: [[24.5, 16.5, false], [46.5, 16.5, false], [35.5, 48, false], [24.5, 79.5, true], [46.5, 79.5, true]],
    6: [[24.5, 16.5, false], [46.5, 16.5, false], [24.5, 48, false], [46.5, 48, false], [24.5, 79.5, true], [46.5, 79.5, true]],
    7: [[24.5, 16.5, false], [46.5, 16.5, false], [35.5, 32.2, false], [24.5, 48, false], [46.5, 48, false], [24.5, 79.5, true], [46.5, 79.5, true]],
    8: [[24.5, 16.5, false], [46.5, 16.5, false], [35.5, 32.2, false], [24.5, 48, false], [46.5, 48, false], [35.5, 63.8, true], [24.5, 79.5, true], [46.5, 79.5, true]],
    9: [[24.5, 15.5, false], [46.5, 15.5, false], [24.5, 37.2, false], [46.5, 37.2, false], [35.5, 48, false], [24.5, 58.8, true], [46.5, 58.8, true], [24.5, 80.5, true], [46.5, 80.5, true]],
    10: [[24.5, 15.5, false], [46.5, 15.5, false], [35.5, 26.5, false], [24.5, 37.2, false], [46.5, 37.2, false], [24.5, 58.8, true], [46.5, 58.8, true], [35.5, 69.5, true], [24.5, 80.5, true], [46.5, 80.5, true]]
  };

  function svgAceOfSpades() {
    return `
      ${svgSuitPath('spades', 35.5, 48, 18.5, false)}
      <path d="M35.5,36 L35.5,53 M29,47 Q35.5,41 42,47" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>
      <circle cx="35.5" cy="46.5" r="2.4" fill="#ffffff"/>
    `;
  }

  /* Crisp Vector Double-Headed Royal Court Cards (J, Q, K) */
  function svgCourtCard(rank, suit) {
    const fx = 14.5;
    const fy = 8.5;
    const fw = 42;
    const fh = 79;
    const isRed = (suit === 'hearts' || suit === 'diamonds');
    const primary = isRed ? '#d81010' : '#0038b8';
    const secondary = isRed ? '#0038b8' : '#d81010';
    const gold = '#f8c400';
    const hair = rank === 12 ? '#e6a800' : (rank === 13 ? '#d4d4d4' : '#4a2800');
    const clipId = `cf_${suit}_${rank}`;

    let headPiece = '';
    if (rank === 13) {
      // King's crown + beard
      headPiece = `
        <path d="M30,28.5 Q35.5,35.5 41,28.5 Z" fill="#dcdcdc" stroke="#555555" stroke-width="0.6"/>
        <path d="M27.5,19.5 L26.5,13 L31,16.5 L35.5,12 L40,16.5 L44.5,13 L43.5,19.5 Z" fill="${gold}" stroke="#000000" stroke-width="0.8"/>
        <rect x="34.5" y="16" width="2" height="2" fill="#e00000"/>
        <rect x="29.5" y="16.8" width="1.7" height="1.7" fill="#0055ff"/>
        <rect x="39.8" y="16.8" width="1.7" height="1.7" fill="#0055ff"/>
      `;
    } else if (rank === 12) {
      // Queen's tiara + flower
      headPiece = `
        <path d="M28,19.5 L29.5,14 L33,17 L35.5,13 L38,17 L41.5,14 L43,19.5 Z" fill="${gold}" stroke="#000000" stroke-width="0.8"/>
        <line x1="49" y1="29.5" x2="48" y2="37.5" stroke="#008800" stroke-width="1.3"/>
        <circle cx="49" cy="26" r="3.5" fill="#ff2858"/>
        <circle cx="49" cy="26" r="1.4" fill="${gold}"/>
      `;
    } else {
      // Jack's plumed cap
      headPiece = `
        <ellipse cx="35.5" cy="17.5" rx="9" ry="4" fill="${secondary}" stroke="#000000" stroke-width="0.8"/>
        <rect x="28" y="18.5" width="15" height="2" fill="${gold}"/>
        <path d="M41,16 Q47,11 50,15" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
      `;
    }

    let weapon = '';
    if (rank === 13 || rank === 11) {
      weapon = `
        <line x1="19" y1="13" x2="19" y2="39" stroke="#607080" stroke-width="1.7"/>
        <rect x="16" y="31" width="6" height="2.2" fill="${gold}"/>
        ${rank === 11 ? '<path d="M19,13 L24.5,17 L19,22 Z" fill="#98a8b8" stroke="#000000" stroke-width="0.5"/>' : ''}
      `;
    }

    const halfMarkup = `
      <path d="M16,48 L24,34 L47,34 L55,48 Z" fill="${primary}"/>
      <path d="M26,35 L34,35 L46,48 L37,48 Z" fill="${gold}"/>
      <rect x="21" y="40" width="7" height="7" fill="${secondary}"/>
      <rect x="23" y="42" width="3" height="3" fill="#ffffff"/>
      <rect x="29" y="32" width="13" height="3.5" fill="#ffffff"/>
      <circle cx="29" cy="25" r="3.1" fill="${hair}"/>
      <circle cx="42" cy="25" r="3.1" fill="${hair}"/>
      <ellipse cx="35.5" cy="25.5" rx="6.4" ry="7.1" fill="#ffd9b3" stroke="#000000" stroke-width="0.8"/>
      <rect x="32.4" y="24" width="1.6" height="1.6" fill="#000000"/>
      <rect x="37" y="24" width="1.6" height="1.6" fill="#000000"/>
      <rect x="34" y="28.5" width="3" height="1.1" fill="#b03020"/>
      ${headPiece}
      ${weapon}
      ${svgSuitPath(suit, 50.5, 16.5, 4.4, false)}
    `;

    return `
      <defs>
        <clipPath id="${clipId}">
          <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}"/>
        </clipPath>
      </defs>
      <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="#fffdf4"/>
      <g clip-path="url(#${clipId})">
        <g>${halfMarkup}</g>
        <g transform="translate(${BASE_W},${BASE_H}) rotate(180)">${halfMarkup}</g>
        <line x1="${fx}" y1="48" x2="${fx + fw}" y2="48" stroke="#000000" stroke-width="0.9"/>
      </g>
      <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="none" stroke="#000000" stroke-width="1"/>
    `;
  }

  function renderCardFace(suit, rank) {
    const key = `${suit}_${rank}`;
    if (faceCache.has(key)) return faceCache.get(key);

    let bodyMarkup = '';
    if (rank === 1 && suit === 'spades') {
      bodyMarkup = svgAceOfSpades();
    } else if (rank <= 10) {
      const pips = PIP_LAYOUTS[rank];
      const pipSize = rank === 1 ? 13.5 : 8.2;
      bodyMarkup = pips.map(([x, y, inv]) => svgSuitPath(suit, x, y, pipSize, inv)).join('');
    } else {
      bodyMarkup = svgCourtCard(rank, suit);
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${BASE_W * 4}" height="${BASE_H * 4}" viewBox="0 0 ${BASE_W} ${BASE_H}" shape-rendering="geometricPrecision">
      <rect x="0.6" y="0.6" width="${BASE_W - 1.2}" height="${BASE_H - 1.2}" rx="3.6" ry="3.6" fill="#ffffff" stroke="#000000" stroke-width="1.1"/>
      ${svgCornerIndex(rank, suit, false)}
      ${svgCornerIndex(rank, suit, true)}
      ${bodyMarkup}
    </svg>`;

    const dataUrl = svgToDataUrl(svg);
    const img = new Image();
    img.src = dataUrl;

    const entry = { img, canvas: img, dataUrl };
    faceCache.set(key, entry);
    return entry;
  }

  /* ==================== 12 Classic Card Backs (4x HiDPI Canvas) ==================== */
  function createBackCanvas() {
    const c = document.createElement('canvas');
    c.width = CANVAS_W;
    c.height = CANVAS_H;
    const ctx = c.getContext('2d');
    ctx.scale(BACK_SCALE, BACK_SCALE);
    return { canvas: c, ctx };
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawCardBase(ctx, fill = '#ffffff') {
    ctx.clearRect(0, 0, BASE_W, BASE_H);
    roundedRectPath(ctx, 0.5, 0.5, BASE_W - 1, BASE_H - 1, 3.5);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
  }

  function clipBackInterior(ctx) {
    roundedRectPath(ctx, 2.5, 2.5, BASE_W - 5, BASE_H - 5, 2);
    ctx.clip();
  }

  function drawBackBeach(ctx) {
    ctx.save();
    clipBackInterior(ctx);

    const sky = ctx.createLinearGradient(0, 2, 0, 62);
    sky.addColorStop(0, '#1e78e8');
    sky.addColorStop(0.55, '#6cb8ff');
    sky.addColorStop(1, '#c8ecff');
    ctx.fillStyle = sky;
    ctx.fillRect(2, 2, BASE_W - 4, 60);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    const clouds = [
      [14, 14, 11, 5], [24, 12, 10, 5], [52, 15, 12, 5],
      [42, 18, 9, 4], [18, 30, 14, 5], [54, 29, 11, 4], [35, 24, 12, 4]
    ];
    for (const [cx, cy, rx, ry] of clouds) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const sea = ctx.createLinearGradient(0, 58, 0, 94);
    sea.addColorStop(0, '#00b4e6');
    sea.addColorStop(0.45, '#00d8ff');
    sea.addColorStop(1, '#0088cc');
    ctx.fillStyle = sea;
    ctx.fillRect(2, 58, BASE_W - 4, 36);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1;
    for (let y = 66; y <= 90; y += 5) {
      ctx.beginPath();
      ctx.moveTo(6 + (y % 7), y);
      ctx.lineTo(28 + (y % 11), y);
      ctx.moveTo(40 - (y % 5), y + 2);
      ctx.lineTo(64, y + 2);
      ctx.stroke();
    }

    ctx.fillStyle = '#fff2c2';
    ctx.beginPath();
    ctx.ellipse(35.5, 61.5, 34, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8c474';
    ctx.fillRect(3, 61, BASE_W - 6, 2);

    function palm(bx, by, tx, ty, ctrlX, ctrlY, scale) {
      ctx.strokeStyle = '#7a481e';
      ctx.lineWidth = 3 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tx, ty);
      ctx.stroke();
      ctx.strokeStyle = '#a86b32';
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();

      const angles = [-2.7, -2.1, -1.4, -0.7, -0.15, 0.45];
      for (const a of angles) {
        const len = 14 * scale;
        const ex = tx + Math.cos(a) * len;
        const ey = ty + Math.sin(a) * len + 4 * scale;
        const mx = tx + Math.cos(a) * len * 0.55;
        const my = ty + Math.sin(a) * len * 0.55 - 2.5 * scale;
        ctx.strokeStyle = '#1b6e1b';
        ctx.lineWidth = 2.4 * scale;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
        ctx.strokeStyle = '#48a828';
        ctx.lineWidth = 1 * scale;
        ctx.stroke();
      }
    }

    palm(22, 60, 12, 34, 21, 46, 0.95);
    palm(40, 60, 49, 36, 42, 48, 0.85);
    palm(53, 60, 61, 31, 55, 45, 0.92);

    ctx.restore();
  }

  function drawBackCastle(ctx) {
    ctx.save();
    clipBackInterior(ctx);
    const sky = ctx.createLinearGradient(0, 2, 0, 94);
    sky.addColorStop(0, '#1a0a3c');
    sky.addColorStop(0.55, '#522488');
    sky.addColorStop(1, '#26143a');
    ctx.fillStyle = sky;
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.fillStyle = '#fff098';
    ctx.beginPath();
    ctx.arc(51, 20, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#383448';
    ctx.fillRect(10, 52, 51, 42);
    ctx.fillRect(14, 34, 13, 24);
    ctx.fillRect(44, 36, 13, 22);
    ctx.fillRect(28, 26, 15, 32);

    ctx.fillStyle = '#181428';
    const roofs = [[12, 34, 20.5, 19, 29, 34], [26, 26, 35.5, 10, 45, 26], [42, 36, 50.5, 22, 59, 36]];
    for (const [x1, y1, x2, y2, x3, y3] of roofs) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = '#ffd040';
    ctx.fillRect(33.5, 34, 4, 7);
    ctx.fillRect(19, 42, 3.5, 6);
    ctx.fillRect(49, 44, 3.5, 6);
    ctx.fillRect(31, 66, 9, 14);
    ctx.fillStyle = '#181428';
    ctx.fillRect(34.5, 66, 2, 14);

    ctx.strokeStyle = '#080610';
    ctx.lineWidth = 1.4;
    for (const [bx, by] of [[15, 16], [23, 22], [44, 12]]) {
      ctx.beginPath();
      ctx.moveTo(bx - 5, by + 1);
      ctx.quadraticCurveTo(bx - 2, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 2, by - 3, bx + 5, by + 1);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBackShell(ctx) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = '#007a7a';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = 'rgba(130, 240, 230, 0.25)';
    ctx.lineWidth = 2;
    for (let i = -90; i < 140; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 2);
      ctx.lineTo(i + 50, 94);
      ctx.stroke();
    }

    ctx.fillStyle = '#005660';
    ctx.beginPath();
    ctx.ellipse(35.5, 48, 25, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffdca8';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#f8c8a0';
    ctx.strokeStyle = '#703820';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(35.5, 72);
    ctx.bezierCurveTo(15, 64, 14, 30, 35.5, 24);
    ctx.bezierCurveTo(57, 30, 56, 64, 35.5, 72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (let a = -0.8; a <= 0.81; a += 0.27) {
      ctx.beginPath();
      ctx.moveTo(35.5, 70);
      ctx.lineTo(35.5 + Math.sin(a) * 23, 28 + Math.abs(a) * 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBackRoses(ctx) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = '#185438';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = '#e8c460';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(5.5, 5.5, BASE_W - 11, BASE_H - 11);

    ctx.strokeStyle = '#38a850';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(35.5, 16);
    ctx.bezierCurveTo(22, 34, 48, 62, 35.5, 80);
    ctx.stroke();

    const leaves = [[26, 36, -0.5], [45, 42, 0.5], [25, 58, -0.5], [46, 64, 0.5]];
    ctx.fillStyle = '#3cb854';
    for (const [lx, ly, rot] of leaves) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const roses = [[35.5, 26, 9], [28, 48, 8], [43, 52, 8], [35.5, 71, 9]];
    for (const [rx, ry, r] of roses) {
      ctx.fillStyle = '#b00020';
      ctx.beginPath();
      ctx.arc(rx, ry, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f02048';
      ctx.beginPath();
      ctx.arc(rx - 1.5, ry - 1.5, r * 0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd0dc';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(rx, ry, r * 0.38, 0, Math.PI * 1.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBackRobot(ctx) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = '#182438';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = '#2c4870';
    ctx.lineWidth = 0.7;
    for (let x = 6; x < BASE_W; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 2);
      ctx.lineTo(x, BASE_H - 2);
      ctx.stroke();
    }
    for (let y = 6; y < BASE_H; y += 8) {
      ctx.beginPath();
      ctx.moveTo(2, y);
      ctx.lineTo(BASE_W - 2, y);
      ctx.stroke();
    }

    ctx.strokeStyle = '#ff4040';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(35.5, 11);
    ctx.lineTo(35.5, 20);
    ctx.stroke();
    ctx.fillStyle = '#ff4040';
    ctx.beginPath();
    ctx.arc(35.5, 10, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#c8d4e0';
    ctx.strokeStyle = '#101820';
    ctx.lineWidth = 1;
    ctx.fillRect(23, 20, 25, 18);
    ctx.strokeRect(23, 20, 25, 18);
    ctx.fillStyle = '#00f0ff';
    ctx.fillRect(27, 25, 6, 4);
    ctx.fillRect(38, 25, 6, 4);
    ctx.fillStyle = '#304050';
    ctx.fillRect(29, 32, 13, 3);

    ctx.fillStyle = '#9aa8b8';
    ctx.fillRect(19, 41, 33, 28);
    ctx.strokeRect(19, 41, 33, 28);
    ctx.fillStyle = '#203040';
    ctx.fillRect(24, 46, 23, 14);
    ctx.fillStyle = '#40ff60';
    ctx.fillRect(27, 49, 5, 4);
    ctx.fillStyle = '#ffcc00';
    ctx.fillRect(34, 49, 5, 4);
    ctx.fillStyle = '#ff4040';
    ctx.fillRect(41, 49, 4, 4);

    ctx.fillStyle = '#b8c4d0';
    ctx.fillRect(10, 44, 8, 20);
    ctx.strokeRect(10, 44, 8, 20);
    ctx.fillRect(53, 44, 8, 20);
    ctx.strokeRect(53, 44, 8, 20);
    ctx.fillRect(23, 70, 9, 18);
    ctx.strokeRect(23, 70, 9, 18);
    ctx.fillRect(39, 70, 9, 18);
    ctx.strokeRect(39, 70, 9, 18);
    ctx.restore();
  }

  function drawBackFish(ctx, dark) {
    ctx.save();
    clipBackInterior(ctx);
    const bg = ctx.createLinearGradient(0, 2, 0, 94);
    if (dark) {
      bg.addColorStop(0, '#001a4d');
      bg.addColorStop(1, '#003c88');
    } else {
      bg.addColorStop(0, '#00a8c8');
      bg.addColorStop(1, '#006888');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = dark ? '#007850' : '#00c878';
    ctx.lineWidth = 2.5;
    for (const sx of [12, 20, 56, 62]) {
      ctx.beginPath();
      ctx.moveTo(sx, 94);
      ctx.quadraticCurveTo(sx - 5, 78, sx + 3, 62);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    for (const [bx, by, r] of [[18, 20, 3], [22, 30, 2], [52, 16, 3.5], [48, 27, 2]]) {
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    function fish(x, y, dir, bodyCol, stripeCol) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(dir, 1);
      ctx.fillStyle = bodyCol;
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(-19, -7);
      ctx.lineTo(-19, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = stripeCol;
      ctx.fillRect(-3, -6.5, 3.5, 13);
      ctx.fillRect(3, -5.5, 2.5, 11);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(7, -2, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(7.6, -2, 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (dark) {
      fish(37, 34, 1, '#58c0ff', '#e0f8ff');
      fish(34, 62, -1, '#ffd040', '#ff6020');
    } else {
      fish(38, 36, 1, '#ff7818', '#fff060');
      fish(32, 64, -1, '#ffdc30', '#ff4040');
    }
    ctx.restore();
  }

  function drawBackCrosshatch(ctx) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = '#0000a8';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    for (let i = -96; i < 160; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 2);
      ctx.lineTo(i + 96, 98);
      ctx.moveTo(i + 96, 2);
      ctx.lineTo(i, 98);
      ctx.stroke();
    }
    ctx.strokeStyle = '#0000a8';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, BASE_W - 8, BASE_H - 8);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(5.5, 5.5, BASE_W - 11, BASE_H - 11);
    ctx.restore();
  }

  function drawBackWeave(ctx, bg, c1, c2) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = bg;
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);
    for (let y = 4; y < BASE_H - 4; y += 8) {
      for (let x = 4; x < BASE_W - 4; x += 8) {
        const alt = ((x + y) / 8) % 2 === 0;
        ctx.fillStyle = alt ? c1 : c2;
        ctx.fillRect(x, y, 6, 3);
        ctx.fillRect(x + 2, y + 4, 6, 3);
      }
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(4.5, 4.5, BASE_W - 9, BASE_H - 9);
    ctx.restore();
  }

  function drawBackVine(ctx, bg, accent, trim) {
    ctx.save();
    clipBackInterior(ctx);
    ctx.fillStyle = bg;
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = trim;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(6, 6, BASE_W - 12, BASE_H - 12);
    ctx.strokeRect(9, 9, BASE_W - 18, BASE_H - 18);

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(35.5, 22);
    ctx.lineTo(52, 48);
    ctx.lineTo(35.5, 74);
    ctx.lineTo(19, 48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = trim;
    ctx.stroke();

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(35.5, 48, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.arc(35.5, 48, 4, 0, Math.PI * 2);
    ctx.fill();

    for (const [cx, cy] of [[15, 15], [56, 15], [15, 81], [56, 81]]) {
      ctx.fillStyle = trim;
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDolphinSilhouettePath(ctx) {
    ctx.beginPath();
    ctx.moveTo(8.5, 45.5);
    ctx.quadraticCurveTo(12, 43.8, 15.5, 42.4);
    ctx.bezierCurveTo(16.5, 35.5, 22, 31.4, 29.5, 31.0);
    ctx.lineTo(35.2, 31.3);
    ctx.quadraticCurveTo(42.2, 19.2, 47.0, 22.5);
    ctx.quadraticCurveTo(44.2, 27.6, 44.3, 33.8);
    ctx.bezierCurveTo(50.2, 37.2, 54.8, 43.2, 57.5, 51.0);
    ctx.lineTo(59.2, 57.8);
    ctx.quadraticCurveTo(64.8, 56.5, 66.2, 62.6);
    ctx.quadraticCurveTo(60.4, 62.2, 57.0, 60.2);
    ctx.quadraticCurveTo(53.4, 65.4, 48.6, 65.0);
    ctx.quadraticCurveTo(51.8, 59.5, 55.2, 58.2);
    ctx.bezierCurveTo(50.0, 48.8, 42.2, 44.5, 34.5, 44.8);
    ctx.quadraticCurveTo(36.2, 50.0, 38.2, 54.6);
    ctx.quadraticCurveTo(32.0, 52.8, 29.4, 45.8);
    ctx.quadraticCurveTo(21.2, 47.8, 14.8, 47.8);
    ctx.quadraticCurveTo(10.0, 47.8, 8.5, 46.5);
    ctx.closePath();
  }

  function drawBackDolphin(ctx) {
    ctx.save();
    clipBackInterior(ctx);

    // Classic playing-card teal striped backdrop
    ctx.fillStyle = '#0c527a';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);

    ctx.strokeStyle = 'rgba(130, 220, 248, 0.2)';
    ctx.lineWidth = 2;
    for (let i = -90; i < 140; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 2);
      ctx.lineTo(i + 50, 94);
      ctx.stroke();
    }

    // Ornamental gold frame
    ctx.strokeStyle = '#e8c878';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(5.5, 5.5, BASE_W - 11, BASE_H - 11);

    // Deep navy central medallion
    ctx.fillStyle = '#073454';
    ctx.beginPath();
    ctx.ellipse(35.5, 48, 25, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8c878';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Symmetrical twin stylized dolphins (top & 180-deg mirrored bottom)
    for (let half = 0; half < 2; half++) {
      ctx.save();
      if (half === 1) {
        ctx.translate(BASE_W, BASE_H);
        ctx.rotate(Math.PI);
      }
      ctx.translate(10, -2);
      ctx.scale(0.76, 0.76);
      ctx.fillStyle = '#7cd4f8';
      drawDolphinSilhouettePath(ctx);
      ctx.fill();

      // Subtle dark eye dot
      ctx.fillStyle = '#073454';
      ctx.beginPath();
      ctx.arc(20.2, 40.8, 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Center gold diamond accent
    ctx.fillStyle = '#f8df90';
    ctx.beginPath();
    ctx.moveTo(35.5, 44);
    ctx.lineTo(39, 48);
    ctx.lineTo(35.5, 52);
    ctx.lineTo(32, 48);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawBackCoffee(ctx) {
    ctx.save();
    clipBackInterior(ctx);

    // Warm cafe wall
    const wall = ctx.createLinearGradient(0, 2, 0, 68);
    wall.addColorStop(0, '#f4e3ce');
    wall.addColorStop(1, '#dfc09c');
    ctx.fillStyle = wall;
    ctx.fillRect(2, 2, BASE_W - 4, 66);

    // Warm wood table surface
    const table = ctx.createLinearGradient(0, 66, 0, 94);
    table.addColorStop(0, '#6e3f22');
    table.addColorStop(1, '#442412');
    ctx.fillStyle = table;
    ctx.fillRect(2, 66, BASE_W - 4, 28);
    ctx.strokeStyle = '#9c633a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(2, 66.5);
    ctx.lineTo(BASE_W - 2, 66.5);
    ctx.stroke();

    // Subtle decorative frame
    ctx.strokeStyle = 'rgba(110, 63, 34, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(5.5, 5.5, BASE_W - 11, BASE_H - 11);

    // Soft shadow under saucer
    ctx.fillStyle = 'rgba(30, 12, 4, 0.42)';
    ctx.beginPath();
    ctx.ellipse(35.5, 76.5, 23, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Saucer
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#6e4e3a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(35.5, 73.5, 22, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#d8c8b8';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(35.5, 73.5, 13.5, 3.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Cup handle (right side)
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(51, 56, 7.2, -Math.PI * 0.45, Math.PI * 0.48);
    ctx.stroke();
    ctx.strokeStyle = '#6e4e3a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(51, 56, 9.2, -Math.PI * 0.45, Math.PI * 0.48);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(51, 56, 5.2, -Math.PI * 0.45, Math.PI * 0.48);
    ctx.stroke();

    // Porcelain cup body
    const cupGrad = ctx.createLinearGradient(17, 45, 52, 72);
    cupGrad.addColorStop(0, '#ffffff');
    cupGrad.addColorStop(0.75, '#f6f1ea');
    cupGrad.addColorStop(1, '#dfd2c4');
    ctx.fillStyle = cupGrad;
    ctx.strokeStyle = '#6e4e3a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(17.5, 46);
    ctx.bezierCurveTo(17.5, 68, 24, 73.5, 34.5, 73.5);
    ctx.bezierCurveTo(45, 73.5, 51.5, 68, 51.5, 46);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cup rim & dark rich coffee surface
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(34.5, 46, 17, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#4a2511';
    ctx.beginPath();
    ctx.ellipse(34.5, 46.2, 14.5, 3.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Creamy latte art swirl/heart on coffee
    ctx.fillStyle = '#f2d9b8';
    ctx.beginPath();
    ctx.arc(32.5, 45.8, 2.2, 0, Math.PI * 2);
    ctx.arc(36.5, 45.8, 2.2, 0, Math.PI * 2);
    ctx.moveTo(30.6, 46.4);
    ctx.lineTo(34.5, 49.0);
    ctx.lineTo(38.4, 46.4);
    ctx.closePath();
    ctx.fill();

    // Rising warm steam curls
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const steams = [26, 35, 44];
    for (let i = 0; i < steams.length; i++) {
      const sx = steams[i];
      const topY = i === 1 ? 14 : 19;
      ctx.beginPath();
      ctx.moveTo(sx, 39);
      ctx.bezierCurveTo(sx - 4, 33, sx + 4, 27, sx - 1, topY);
      ctx.stroke();
    }

    // Two little roasted coffee beans on the table
    for (const [bx, by, rot] of [[15, 84, -0.35], [56, 85, 0.45]]) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      ctx.fillStyle = '#3b1c0a';
      ctx.strokeStyle = '#1f0d04';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.5, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#a06a44';
      ctx.beginPath();
      ctx.moveTo(-3.2, 0);
      ctx.quadraticCurveTo(0, 1.2, 3.2, 0);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawBackShortcake(ctx) {
    ctx.save();
    clipBackInterior(ctx);

    // Pastel patisserie strawberry-milk wallpaper
    ctx.fillStyle = '#ffe2ec';
    ctx.fillRect(2, 2, BASE_W - 4, BASE_H - 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    for (let x = 5; x < BASE_W - 4; x += 10) {
      ctx.fillRect(x, 2, 4, BASE_H - 4);
    }

    // Dainty lace border
    ctx.strokeStyle = '#f28cb0';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(5.5, 5.5, BASE_W - 11, BASE_H - 11);

    // Dessert plate shadow & plate
    ctx.fillStyle = 'rgba(180, 90, 120, 0.25)';
    ctx.beginPath();
    ctx.ellipse(36, 78, 25, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#d48aa4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(35.5, 75, 24.5, 7.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f3d080';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(35.5, 75, 19.5, 5.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Cake slice side face (triangle wedge facing left-front)
    // Bottom golden sponge layer
    ctx.fillStyle = '#f6cc70';
    ctx.beginPath();
    ctx.moveTo(15, 64);
    ctx.lineTo(48, 72);
    ctx.lineTo(48, 63);
    ctx.lineTo(15, 56);
    ctx.closePath();
    ctx.fill();

    // Middle whipped cream filling layer
    ctx.fillStyle = '#fffdf8';
    ctx.beginPath();
    ctx.moveTo(15, 56);
    ctx.lineTo(48, 63);
    ctx.lineTo(48, 55.5);
    ctx.lineTo(15, 49.5);
    ctx.closePath();
    ctx.fill();

    // Sliced strawberries inside the middle cream layer
    for (const [sx, sy] of [[22, 54.5], [32, 56.8], [42, 59]]) {
      ctx.fillStyle = '#e81834';
      ctx.beginPath();
      ctx.ellipse(sx, sy, 4.2, 2.5, 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff98a8';
      ctx.beginPath();
      ctx.ellipse(sx, sy, 2, 1.1, 0.18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Upper golden sponge layer
    ctx.fillStyle = '#f6cc70';
    ctx.beginPath();
    ctx.moveTo(15, 49.5);
    ctx.lineTo(48, 55.5);
    ctx.lineTo(48, 46.5);
    ctx.lineTo(15, 42);
    ctx.closePath();
    ctx.fill();

    // Back/right fluffy white frosted side
    ctx.fillStyle = '#fffaf2';
    ctx.beginPath();
    ctx.moveTo(48, 46.5);
    ctx.lineTo(56, 39.5);
    ctx.lineTo(56, 63.5);
    ctx.lineTo(48, 72);
    ctx.closePath();
    ctx.fill();

    // Top white whipped cream frosting wedge
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(15, 42);
    ctx.lineTo(48, 46.5);
    ctx.lineTo(56, 39.5);
    ctx.lineTo(25, 36);
    ctx.closePath();
    ctx.fill();

    // Clean cake outline
    ctx.strokeStyle = '#a86c58';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(15, 42);
    ctx.lineTo(15, 64);
    ctx.lineTo(48, 72);
    ctx.lineTo(56, 63.5);
    ctx.lineTo(56, 39.5);
    ctx.lineTo(25, 36);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(15, 42);
    ctx.lineTo(48, 46.5);
    ctx.lineTo(56, 39.5);
    ctx.moveTo(48, 46.5);
    ctx.lineTo(48, 72);
    ctx.stroke();

    // Piped whipped cream rosette under top strawberry
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#d4b4a8';
    ctx.lineWidth = 0.8;
    for (const [rx, ry, rr] of [[34, 38, 4.5], [40, 39, 4.5], [45, 37.5, 4.2], [38, 35.5, 5]]) {
      ctx.beginPath();
      ctx.arc(rx, ry, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Whole glossy red strawberry on top!
    ctx.fillStyle = '#e8102c';
    ctx.strokeStyle = '#880818';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(39, 17.5);
    ctx.bezierCurveTo(32, 22, 31, 33, 39, 36.5);
    ctx.bezierCurveTo(47, 33, 46, 22, 39, 17.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glossy highlight & strawberry seeds
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(36.2, 24.5, 1.5, 3.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe082';
    for (const [sx, sy] of [[36, 29], [40, 25], [42, 29.5], [38.5, 32], [41.5, 23]]) {
      ctx.beginPath();
      ctx.arc(sx, sy, 0.75, 0, Math.PI * 2);
      ctx.fill();
    }

    // Green leafy calyx on top of strawberry
    ctx.fillStyle = '#249434';
    ctx.strokeStyle = '#14581e';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(39, 18.5);
    ctx.lineTo(33.5, 15.5);
    ctx.lineTo(37, 19.5);
    ctx.lineTo(39, 14);
    ctx.lineTo(41, 19.5);
    ctx.lineTo(44.5, 15.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function renderCardBack(backId) {
    if (backCache.has(backId)) return backCache.get(backId);

    const { canvas, ctx } = createBackCanvas();
    drawCardBase(ctx, '#ffffff');

    switch (backId) {
      case 'beach': drawBackBeach(ctx); break;
      case 'castle': drawBackCastle(ctx); break;
      case 'shell': drawBackShell(ctx); break;
      case 'dolphin': drawBackDolphin(ctx); break;
      case 'coffee': drawBackCoffee(ctx); break;
      case 'shortcake': drawBackShortcake(ctx); break;
      case 'roses': drawBackRoses(ctx); break;
      case 'robot': drawBackRobot(ctx); break;
      case 'fish_cyan': drawBackFish(ctx, false); break;
      case 'fish_dark': drawBackFish(ctx, true); break;
      case 'crosshatch': drawBackCrosshatch(ctx); break;
      case 'weave_red': drawBackWeave(ctx, '#880000', '#d82020', '#ffb090'); break;
      case 'weave_blue': drawBackWeave(ctx, '#002868', '#1868c8', '#88d0ff'); break;
      case 'vine_black': drawBackVine(ctx, '#141818', '#006868', '#70e0c0'); break;
      case 'vine_blue': drawBackVine(ctx, '#002888', '#1058c8', '#f8d050'); break;
      default: drawBackDolphin(ctx); break;
    }

    roundedRectPath(ctx, 0.5, 0.5, BASE_W - 1, BASE_H - 1, 3.5);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    const entry = { canvas, dataUrl: canvas.toDataURL('image/png') };
    backCache.set(backId, entry);
    return entry;
  }

  /* Crisp SVG Stock Empty Markers: Green O (recycle allowed) or Red X (Vegas exhausted) */
  function renderStockMarker(type) {
    if (markerCache.has(type)) return markerCache.get(type);

    const inner = type === 'recycle'
      ? `<circle cx="35.5" cy="48" r="19" fill="none" stroke="#00c800" stroke-width="7"/>
         <circle cx="35.5" cy="48" r="22.5" fill="none" stroke="#004800" stroke-width="1"/>
         <circle cx="35.5" cy="48" r="15.5" fill="none" stroke="#004800" stroke-width="1"/>`
      : `<line x1="19" y1="31.5" x2="52" y2="64.5" stroke="#e00000" stroke-width="8" stroke-linecap="butt"/>
         <line x1="52" y1="31.5" x2="19" y2="64.5" stroke="#e00000" stroke-width="8" stroke-linecap="butt"/>`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${BASE_W * 4}" height="${BASE_H * 4}" viewBox="0 0 ${BASE_W} ${BASE_H}" shape-rendering="geometricPrecision">
      <rect x="1" y="1" width="${BASE_W - 2}" height="${BASE_H - 2}" rx="4" ry="4" fill="rgba(0,96,0,0.45)" stroke="#004800" stroke-width="1"/>
      ${inner}
    </svg>`;

    const dataUrl = svgToDataUrl(svg);
    const entry = { dataUrl };
    markerCache.set(type, entry);
    return entry;
  }

  global.SolitaireCardArt = {
    BASE_W,
    BASE_H,
    SUITS,
    RANKS,
    RANK_LABELS,
    CARD_BACKS,
    renderCardFace,
    renderCardBack,
    renderStockMarker
  };
})(window);
