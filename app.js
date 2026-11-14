/* Photo booth
 * Vanilla JS, no build step. One state machine drives the kiosk:
 * attract -> layout -> ready -> countdown -> flash -> pose -> ... -> review -> strip -> attract
 */
(() => {
    'use strict';

    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* ------------------------------------------------------------------
     * Constants
     * ------------------------------------------------------------------ */
    const STORE_KEY = 'maisonflash.settings.v1';
    const MAX_UPLOAD_EDGE = 2400;
    const CAPTURE_QUALITY = 0.92;
    const EXPORT_QUALITY = 0.95;
    const POSE_PAUSE_MS = 1700;
    const AFTER_EXPORT_IDLE_S = 20;
    const IDLE_HINT_S = 10;
    const IDLE_STATES = new Set(['layout', 'ready', 'review', 'strip']);
    const CAMERA_STATES = new Set(['layout', 'ready', 'countdown', 'flash', 'pose', 'review', 'strip']);
    const COUNTDOWN_OPTIONS = [3, 5, 10];
    const IDLE_OPTIONS = [30, 60, 120, 300];

    const DEFAULTS = Object.freeze({
        title: '',
        showDate: false,
        date: '',
        countdown: 3,
        mirror: true,
        sound: true,
        deviceId: '',
        idle: 60,
    });
    const DEFAULT_SESSION = Object.freeze({ template: 'classic-3', theme: 'noir', filter: 'natural' });

    /* ------------------------------------------------------------------
     * Fonts used on canvas (all are loaded before drawing or exporting)
     * ------------------------------------------------------------------ */
    const FONT = {
        display: '"Archivo", "Helvetica Neue", Helvetica, Arial, sans-serif',
        serif: '"Instrument Serif", "Iowan Old Style", Georgia, serif',
        ui: '"Hanken Grotesk", ui-sans-serif, system-ui, sans-serif',
        mono: '"DM Mono", ui-monospace, Menlo, monospace',
        script: '"Caveat", "Bradley Hand", cursive',
    };
    const CANVAS_FONTS = [
        `800 80px ${FONT.display}`,
        `400 60px ${FONT.serif}`,
        `italic 400 60px ${FONT.serif}`,
        `700 40px ${FONT.display}`,
        `500 24px ${FONT.ui}`,
        `600 24px ${FONT.ui}`,
        `700 100px ${FONT.script}`,
        `400 22px ${FONT.mono}`,
        `500 22px ${FONT.mono}`,
    ];
    const fontsReady = (() => {
        if (!document.fonts || typeof document.fonts.load !== 'function') return Promise.resolve();
        const loads = Promise.allSettled(CANVAS_FONTS.map((f) => document.fonts.load(f, 'Aa1')));
        const timeout = new Promise((resolve) => setTimeout(resolve, 4000));
        return Promise.race([loads, timeout]);
    })();

    /* ------------------------------------------------------------------
     * Theme system: the single source for preview CSS variables,
     * picker swatches and every canvas drawing call.
     * ------------------------------------------------------------------ */
    const THEMES = {
        noir: {
            name: 'Midnight',
            dark: true,
            paper: '#09090E',
            ink: '#F4F2EC',
            muted: '#8C8A96',
            meta: '#B9AEFF',
            accent: '#B9AEFF',
            accent2: '#6FA8FF',
            empty: '#15151E',
            mat: null,
            cardInk: '#15151E',
            edge: '#F2A541',
            hole: '#22222C',
            border: 'glass',
            radius: 22,
            background: 'aurora',
            ornament: 'dots',
            tag: { bg: 'rgba(9, 9, 14, 0.6)', fg: '#F4F2EC', line: 'rgba(255, 255, 255, 0.4)', pos: 'bl' },
            title: { family: FONT.serif, style: 'italic', weight: 400, scale: 1, upper: false, tracking: 0 },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.22 },
        },
        mono: {
            name: 'Editorial',
            dark: false,
            paper: '#F4F3EE',
            ink: '#0E0E0E',
            muted: '#6F6D66',
            meta: '#0E0E0E',
            accent: '#0E0E0E',
            accent2: '#D8232A',
            empty: '#E2E0D9',
            mat: null,
            cardInk: '#0E0E0E',
            edge: '#F2A541',
            hole: '#F4F3EE',
            border: 'offset',
            radius: 2,
            background: 'dots',
            ornament: 'bar',
            crop: true,
            tag: { bg: '#0E0E0E', fg: '#F4F3EE', pos: 'tl' },
            title: { family: FONT.display, style: 'normal', weight: 700, scale: 0.6, upper: true, tracking: 0.2 },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.2 },
        },
        cherry: {
            name: 'Cherry',
            dark: true,
            paper: '#D8232A',
            ink: '#FFFFFF',
            muted: '#FFC9CC',
            meta: '#FFFFFF',
            accent: '#FFFFFF',
            accent2: '#FFB3B8',
            empty: '#B81D24',
            mat: { color: '#FFFFFF', size: 14 },
            matShadow: 'rgba(90, 0, 8, 0.4)',
            cardInk: '#D8232A',
            edge: '#F2A541',
            hole: '#B81D24',
            border: 'none',
            radius: 6,
            background: 'halftone',
            ornament: 'sparkle',
            tape: true,
            tag: { bg: '#FFFFFF', fg: '#D8232A', pos: 'bl' },
            title: { family: FONT.serif, style: 'italic', weight: 400, scale: 1, upper: false, tracking: 0 },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.22 },
        },
        y2k: {
            name: 'Y2K Gloss',
            dark: false,
            paper: '#F2E4FF',
            ink: '#2B2350',
            muted: '#6E6590',
            meta: '#2B2350',
            accent: '#8FD3FF',
            accent2: '#FFB8E1',
            empty: '#FFF4FA',
            mat: { color: '#FFFFFF', size: 14 },
            matShadow: 'rgba(80, 60, 140, 0.28)',
            cardInk: '#2B2350',
            edge: '#F2A541',
            hole: '#F2E4FF',
            border: 'sticker',
            radius: 30,
            background: 'iridescent',
            ornament: 'sparkle',
            stars: true,
            tag: { bg: '#FFFFFF', fg: '#2B2350', line: '#2B2350', pos: 'tr' },
            title: { family: FONT.script, style: 'normal', weight: 700, scale: 1.05, upper: false, tracking: 0 },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.2 },
        },
        neon: {
            name: 'Neon Grid',
            dark: true,
            paper: '#07050F',
            ink: '#FFF1F8',
            muted: '#B3A6C8',
            meta: '#00E5FF',
            accent: '#FF2E9A',
            accent2: '#00E5FF',
            empty: '#120A20',
            mat: null,
            cardInk: '#241536',
            edge: '#F2A541',
            hole: '#22163A',
            border: 'neon',
            radius: 12,
            background: 'retro',
            ornament: 'split',
            tag: { bg: '#07050F', fg: '#00E5FF', line: '#00E5FF', pos: 'br' },
            title: { family: FONT.display, style: 'normal', weight: 700, scale: 0.58, upper: true, tracking: 0.2, glow: true },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.26 },
        },
        lime: {
            name: 'Acid',
            dark: false,
            paper: '#D9FF3F',
            ink: '#0C0C0C',
            muted: '#3C4A00',
            meta: '#0C0C0C',
            accent: '#0C0C0C',
            accent2: '#FF4FA3',
            empty: '#C2E82E',
            mat: null,
            cardInk: '#0C0C0C',
            edge: '#F2A541',
            hole: '#D9FF3F',
            border: 'hard',
            radius: 0,
            background: 'crosses',
            ornament: 'blocks',
            tag: { bg: '#0C0C0C', fg: '#D9FF3F', pos: 'tl' },
            title: { family: FONT.display, style: 'normal', weight: 800, scale: 0.6, upper: true, tracking: 0.14 },
            metaFont: { family: FONT.mono, weight: 500, tracking: 0.2 },
        },
        negative: {
            name: 'Film',
            dark: true,
            paper: '#161412',
            ink: '#F2E6D8',
            muted: '#A39482',
            meta: '#A39482',
            accent: '#FF9A3C',
            accent2: '#FFC58A',
            empty: '#211D19',
            mat: null,
            cardInk: '#2A2420',
            edge: '#FF9A3C',
            hole: '#2B2520',
            border: 'amber',
            radius: 0,
            background: 'base',
            ornament: 'perf',
            tag: { bg: '#161412', fg: '#FF9A3C', line: '#FF9A3C', pos: 'br' },
            title: { family: FONT.mono, style: 'normal', weight: 500, scale: 0.5, upper: true, tracking: 0.12, color: 'accent' },
            metaFont: { family: FONT.mono, weight: 400, tracking: 0.16 },
        },
    };
    const THEME_ORDER = ['noir', 'mono', 'cherry', 'y2k', 'neon', 'lime', 'negative'];

    /* ------------------------------------------------------------------
     * Filters: one definition produces the live CSS filter, the canvas
     * ctx.filter string and the pixel-pass colour matrix fallback.
     * ------------------------------------------------------------------ */
    const FILTERS = {
        natural: { name: 'Natural', ops: [], grain: 0, vignette: 0 },
        bw: { name: 'B&W', ops: [['grayscale', 1], ['contrast', 1.12], ['brightness', 1.03]], grain: 0, vignette: 0 },
        warm: { name: 'Warm', ops: [['sepia', 0.22], ['saturate', 1.2], ['hue-rotate', -6], ['brightness', 1.04]], grain: 0, vignette: 0 },
        film: { name: 'Film grain', ops: [['contrast', 1.08], ['saturate', 0.84], ['sepia', 0.14]], grain: 0.16, vignette: 0.22 },
        vignette: { name: 'Vignette', ops: [['contrast', 1.06], ['saturate', 1.04]], grain: 0, vignette: 0.5 },
    };
    const FILTER_ORDER = ['natural', 'bw', 'warm', 'film', 'vignette'];

    function filterCss(ops) {
        if (!ops.length) return 'none';
        return ops.map(([fn, v]) => (fn === 'hue-rotate' ? `hue-rotate(${v}deg)` : `${fn}(${v})`)).join(' ');
    }

    // 3x4 colour matrices from the Filter Effects spec, values in 0..1 space.
    function opMatrix(fn, v) {
        const id = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
        switch (fn) {
            case 'grayscale': {
                const a = 1 - Math.min(1, v);
                return [
                    [0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a, 0],
                    [0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a, 0],
                    [0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a, 0],
                ];
            }
            case 'sepia': {
                const a = 1 - Math.min(1, v);
                return [
                    [0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a, 0],
                    [0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a, 0],
                    [0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a, 0],
                ];
            }
            case 'saturate':
                return [
                    [0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v, 0],
                    [0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v, 0],
                    [0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v, 0],
                ];
            case 'hue-rotate': {
                const r = (v * Math.PI) / 180;
                const c = Math.cos(r);
                const s = Math.sin(r);
                return [
                    [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0],
                    [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0],
                    [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0],
                ];
            }
            case 'brightness':
                return [[v, 0, 0, 0], [0, v, 0, 0], [0, 0, v, 0]];
            case 'contrast': {
                const o = 0.5 - 0.5 * v;
                return [[v, 0, 0, o], [0, v, 0, o], [0, 0, v, o]];
            }
            default:
                return id;
        }
    }

    function composeMatrix(ops) {
        let m = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
        for (const [fn, v] of ops) {
            const o = opMatrix(fn, v);
            const next = [];
            for (let i = 0; i < 3; i++) {
                next[i] = [];
                for (let j = 0; j < 4; j++) {
                    let sum = 0;
                    for (let k = 0; k < 3; k++) sum += o[i][k] * m[k][j];
                    next[i][j] = sum + (j === 3 ? o[i][3] : 0);
                }
            }
            m = next;
        }
        return m;
    }

    for (const f of Object.values(FILTERS)) {
        f.css = filterCss(f.ops);
        f.matrix = composeMatrix(f.ops);
    }

    // Safari does not reliably honour ctx.filter, so test it on real pixels.
    const CANVAS_FILTER = (() => {
        try {
            const c = document.createElement('canvas');
            c.width = c.height = 2;
            const x = c.getContext('2d');
            if (!('filter' in x)) return false;
            x.filter = 'grayscale(1)';
            if (x.filter !== 'grayscale(1)') return false;
            x.fillStyle = '#ff0000';
            x.fillRect(0, 0, 2, 2);
            const d = x.getImageData(0, 0, 1, 1).data;
            return Math.abs(d[0] - d[1]) < 12 && d[0] < 200;
        } catch {
            return false;
        }
    })();

    const HAS_LETTER_SPACING = (() => {
        try {
            return 'letterSpacing' in document.createElement('canvas').getContext('2d');
        } catch {
            return false;
        }
    })();

    /* ------------------------------------------------------------------
     * Templates (300 DPI canvases, 48px safe margin)
     * ------------------------------------------------------------------ */
    const SIZES = {
        strip: { w: 600, h: 1800, m: 48, g: 30, fh: 132, format: '2x6' },
        sheet: { w: 1200, h: 1800, m: 60, g: 36, fh: 132, format: '4x6' },
        land: { w: 1800, h: 1200, m: 60, g: 36, fh: 104, format: '6x4', compact: true },
    };

    // Lays out an evenly spaced cols x rows grid. The footer band only exists
    // when there is a caption or date to print; otherwise the frames fill the page.
    function layoutGrid(tpl, withFooter) {
        const { size, cols, rows, gap } = tpl.spec;
        const s = SIZES[size];
        const g = gap || s.g;
        const fh = withFooter ? s.fh : 0;
        const aw = s.w - s.m * 2;
        const footerY = s.h - s.m - fh;
        const ah = withFooter ? footerY - g - s.m : s.h - s.m * 2;
        const cw = (aw - (cols - 1) * g) / cols;
        const ch = (ah - (rows - 1) * g) / rows;
        tpl.frames.length = 0;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                tpl.frames.push({
                    x: Math.round(s.m + c * (cw + g)),
                    y: Math.round(s.m + r * (ch + g)),
                    w: Math.round(cw),
                    h: Math.round(ch),
                });
            }
        }
        tpl.footer = { x: s.m, y: footerY, w: aw, h: fh, compact: Boolean(s.compact) };
    }

    function gridTemplate({ name, detail, size, cols, rows, gap }) {
        const s = SIZES[size];
        const tpl = {
            name,
            detail,
            grid: `${cols}×${rows}`,
            format: s.format,
            w: s.w,
            h: s.h,
            frames: [],
            footer: null,
            spec: { size, cols, rows, gap },
            draw: drawLayout,
        };
        layoutGrid(tpl, false);
        return tpl;
    }

    const footerWanted = () => Boolean(settings.title || settings.showDate);
    function applyFooterMode() {
        const on = footerWanted();
        for (const tpl of Object.values(TEMPLATES)) if (tpl.spec) layoutGrid(tpl, on);
    }

    const TEMPLATES = {
        'strip-2': gridTemplate({ name: 'Tall Two', detail: '2×6 strip, two tall frames', size: 'strip', cols: 1, rows: 2 }),
        'classic-3': gridTemplate({ name: 'The Classic', detail: '2×6 strip, three frames', size: 'strip', cols: 1, rows: 3 }),
        'classic-4': gridTemplate({ name: 'Four Frame', detail: '2×6 strip, four frames', size: 'strip', cols: 1, rows: 4 }),
        duo: {
            name: 'The Pair',
            detail: '4×6, two strips to share',
            grid: '2 × 1×3',
            format: '4x6',
            w: 1200,
            h: 1800,
            base: 'classic-3',
            copies: [0, 600],
        },
        'land-2': gridTemplate({ name: 'Side by Side', detail: '6×4 wide, two frames', size: 'land', cols: 2, rows: 1 }),
        'land-3': gridTemplate({ name: 'Triptych', detail: '6×4 wide, three frames', size: 'land', cols: 3, rows: 1 }),
        grid: gridTemplate({ name: 'Grid', detail: '4×6, four frames', size: 'sheet', cols: 2, rows: 2 }),
        'grid-6': gridTemplate({ name: 'Contact Six', detail: '4×6, six frames', size: 'sheet', cols: 2, rows: 3 }),
        'grid-9': gridTemplate({ name: 'Nine Up', detail: '4×6, nine frames', size: 'sheet', cols: 3, rows: 3, gap: 28 }),
        polaroid: {
            name: 'Instant',
            detail: '4×6, one frame and a caption',
            grid: '1×1',
            format: '4x6',
            w: 1200,
            h: 1800,
            card: { x: 100, y: 120, w: 1000, h: 1400 },
            frames: [{ x: 150, y: 170, w: 900, h: 900 }],
            draw: drawPolaroid,
        },
        film: {
            name: 'Film Roll',
            detail: '2×6 film strip, four frames',
            grid: '1×4',
            format: '2x6',
            w: 600,
            h: 1800,
            frames: [
                { x: 80, y: 160, w: 440, h: 340 },
                { x: 80, y: 540, w: 440, h: 340 },
                { x: 80, y: 920, w: 440, h: 340 },
                { x: 80, y: 1300, w: 440, h: 340 },
            ],
            draw: drawFilm,
        },
    };
    const TEMPLATE_ORDER = ['strip-2', 'classic-3', 'classic-4', 'duo', 'land-2', 'land-3', 'grid', 'grid-6', 'grid-9', 'polaroid', 'film'];

    // Resolve derived templates (duo reuses classic-3 art twice).
    for (const tpl of Object.values(TEMPLATES)) {
        if (tpl.base) {
            const base = TEMPLATES[tpl.base];
            tpl.frames = base.frames;
            tpl.shots = base.frames.length;
            tpl.hitFrames = base.frames;
        } else {
            tpl.shots = tpl.frames.length;
            tpl.hitFrames = tpl.frames;
        }
    }

    /* ------------------------------------------------------------------
     * Canvas drawing helpers
     * ------------------------------------------------------------------ */
    function roundRectPath(ctx, x, y, w, h, r) {
        const rr = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
        if (!rr) {
            ctx.rect(x, y, w, h);
            return;
        }
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + w, y, x + w, y + h, rr);
        ctx.arcTo(x + w, y + h, x, y + h, rr);
        ctx.arcTo(x, y + h, x, y, rr);
        ctx.arcTo(x, y, x + w, y, rr);
        ctx.closePath();
    }

    const inset = (r, d) => ({ x: r.x + d, y: r.y + d, w: r.w - d * 2, h: r.h - d * 2 });

    function fontString(st, size) {
        return `${st.style === 'italic' ? 'italic ' : ''}${st.weight} ${Math.round(size)}px ${st.family}`;
    }

    function trackingPx(px) {
        // Without native letterSpacing, tiny negative tracking is skipped to keep kerning.
        if (HAS_LETTER_SPACING) return px;
        return Math.abs(px) < 1.5 ? 0 : px;
    }

    function measureTracked(ctx, text, px) {
        const t = trackingPx(px);
        if (!t) return ctx.measureText(text).width;
        if (HAS_LETTER_SPACING) {
            ctx.letterSpacing = `${t}px`;
            const w = ctx.measureText(text).width - t;
            ctx.letterSpacing = '0px';
            return w;
        }
        const chars = Array.from(text);
        return chars.reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + t * (chars.length - 1);
    }

    function fillTracked(ctx, text, x, y, px, align = 'center') {
        const t = trackingPx(px);
        const width = measureTracked(ctx, text, px);
        let start = x;
        if (align === 'center') start = x - width / 2;
        else if (align === 'right') start = x - width;
        ctx.textAlign = 'left';
        if (!t) {
            ctx.fillText(text, start, y);
        } else if (HAS_LETTER_SPACING) {
            ctx.letterSpacing = `${t}px`;
            ctx.fillText(text, start, y);
            ctx.letterSpacing = '0px';
        } else {
            for (const ch of text) {
                ctx.fillText(ch, start, y);
                start += ctx.measureText(ch).width + t;
            }
        }
        return width;
    }

    function fitSize(ctx, text, st, maxW, size, min) {
        let s = size;
        while (s > min) {
            ctx.font = fontString(st, s);
            if (measureTracked(ctx, text, st.tracking * s) <= maxW) return s;
            s -= 2;
        }
        return min;
    }

    function drawBackground(ctx, t, w, h) {
        ctx.fillStyle = t.paper;
        ctx.fillRect(0, 0, w, h);
        let g;
        switch (t.background) {
            case 'aurora':
                g = ctx.createRadialGradient(w * 0.1, h * 0.05, 0, w * 0.1, h * 0.05, h * 0.7);
                g.addColorStop(0, 'rgba(124, 92, 255, 0.4)');
                g.addColorStop(1, 'rgba(124, 92, 255, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                g = ctx.createRadialGradient(w * 0.95, h * 0.95, 0, w * 0.95, h * 0.95, h * 0.65);
                g.addColorStop(0, 'rgba(56, 140, 255, 0.34)');
                g.addColorStop(1, 'rgba(56, 140, 255, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                break;
            case 'dots':
                ctx.fillStyle = 'rgba(14, 14, 14, 0.16)';
                for (let y = 24; y < h; y += 36) {
                    for (let x = 24; x < w; x += 36) {
                        ctx.beginPath();
                        ctx.arc(x, y, 2, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                break;
            case 'halftone': {
                ctx.fillStyle = '#B31B22';
                const step = 30;
                for (let row = 0, y = 0; y < h + step; y += step * 0.866, row++) {
                    for (let x = (row % 2) * (step / 2); x < w + step; x += step) {
                        const r = 0.8 + 8.2 * Math.pow(y / h, 1.4);
                        ctx.beginPath();
                        ctx.arc(x, y, r, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                break;
            }
            case 'iridescent':
                g = ctx.createLinearGradient(0, 0, w, h);
                g.addColorStop(0, '#DCCBFF');
                g.addColorStop(0.35, '#FFD3EE');
                g.addColorStop(0.7, '#C9ECFF');
                g.addColorStop(1, '#FFF3B8');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                g = ctx.createLinearGradient(0, h * 0.1, w, h * 0.5);
                g.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
                g.addColorStop(0.5, 'rgba(255, 255, 255, 0.55)');
                g.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                break;
            case 'retro': {
                g = ctx.createRadialGradient(0, h * 0.08, 0, 0, h * 0.08, Math.max(w, h) * 0.9);
                g.addColorStop(0, 'rgba(255, 46, 154, 0.28)');
                g.addColorStop(1, 'rgba(255, 46, 154, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                g = ctx.createRadialGradient(w, h * 0.94, 0, w, h * 0.94, Math.max(w, h) * 0.9);
                g.addColorStop(0, 'rgba(0, 229, 255, 0.22)');
                g.addColorStop(1, 'rgba(0, 229, 255, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                ctx.strokeStyle = 'rgba(0, 229, 255, 0.14)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                for (let x = 0; x <= w; x += 60) {
                    ctx.moveTo(x, 0);
                    ctx.lineTo(x, h);
                }
                for (let y = 0; y <= h; y += 60) {
                    ctx.moveTo(0, y);
                    ctx.lineTo(w, y);
                }
                ctx.stroke();
                break;
            }
            case 'crosses':
                ctx.strokeStyle = 'rgba(12, 12, 12, 0.34)';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                for (let y = 45; y < h * 0.8; y += 90) {
                    for (let x = 45; x < w; x += 90) {
                        ctx.moveTo(x - 8, y);
                        ctx.lineTo(x + 8, y);
                        ctx.moveTo(x, y - 8);
                        ctx.lineTo(x, y + 8);
                    }
                }
                ctx.stroke();
                break;
            case 'base':
                g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h * 0.7);
                g.addColorStop(0, 'rgba(255, 154, 60, 0.08)');
                g.addColorStop(1, 'rgba(255, 154, 60, 0)');
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                break;
            default:
                break;
        }
        if (t.crop) drawCropMarks(ctx, t, w, h);
    }

    function drawCropMarks(ctx, t, w, h) {
        const o = 22;
        const len = 20;
        ctx.save();
        ctx.strokeStyle = t.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [x, y, dx, dy] of [[o, o, 1, 1], [w - o, o, -1, 1], [o, h - o, 1, -1], [w - o, h - o, -1, -1]]) {
            ctx.moveTo(x, y + dy * len);
            ctx.lineTo(x, y);
            ctx.lineTo(x + dx * len, y);
        }
        ctx.stroke();
        ctx.restore();
    }

    function sparklePath(ctx, x, y, s) {
        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.quadraticCurveTo(x, y, x + s, y);
        ctx.quadraticCurveTo(x, y, x, y + s);
        ctx.quadraticCurveTo(x, y, x - s, y);
        ctx.quadraticCurveTo(x, y, x, y - s);
        ctx.closePath();
    }

    function drawOrnament(ctx, env, cx, y) {
        const t = env.theme;
        ctx.save();
        switch (t.ornament) {
            case 'dots':
                for (const [dx, r, c] of [[-26, 4, t.accent2], [0, 6, t.accent], [26, 4, t.accent2]]) {
                    ctx.fillStyle = c;
                    ctx.beginPath();
                    ctx.arc(cx + dx, y, r, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            case 'bar':
                ctx.strokeStyle = t.ink;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(cx - 100, y);
                ctx.lineTo(cx - 16, y);
                ctx.moveTo(cx + 16, y);
                ctx.lineTo(cx + 100, y);
                ctx.stroke();
                ctx.fillStyle = t.accent2;
                ctx.beginPath();
                ctx.arc(cx, y, 7, 0, Math.PI * 2);
                ctx.fill();
                break;
            case 'blocks':
                for (let i = -1; i <= 1; i++) {
                    ctx.fillStyle = i === 0 ? t.accent2 : t.ink;
                    ctx.fillRect(cx + i * 34 - 11, y - 11, 22, 22);
                }
                break;
            case 'split':
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.shadowBlur = 14 * env.scale;
                ctx.shadowColor = t.accent;
                ctx.strokeStyle = t.accent;
                ctx.beginPath();
                ctx.moveTo(cx - 92, y);
                ctx.lineTo(cx - 12, y);
                ctx.stroke();
                ctx.shadowColor = t.accent2;
                ctx.strokeStyle = t.accent2;
                ctx.beginPath();
                ctx.moveTo(cx + 12, y);
                ctx.lineTo(cx + 92, y);
                ctx.stroke();
                break;
            case 'sparkle': {
                const stars = [[-62, 13, t.accent], [0, 22, t.accent2], [62, 13, '#FFFFFF']];
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = t.ink;
                ctx.lineJoin = 'round';
                for (const [dx, s, fill] of stars) {
                    sparklePath(ctx, cx + dx, y, s);
                    ctx.fillStyle = fill;
                    ctx.fill();
                    ctx.stroke();
                }
                break;
            }
            case 'perf':
                ctx.fillStyle = t.accent;
                for (let i = -2; i <= 2; i++) {
                    roundRectPath(ctx, cx + i * 26 - 7, y - 10, 14, 20, 3);
                    ctx.fill();
                }
                break;
            default:
                break;
        }
        ctx.restore();
    }

    function drawTitle(ctx, env, text, cx, y, size, colorOverride) {
        const t = env.theme;
        const st = t.title;
        const color = colorOverride || (st.color === 'accent' ? t.accent : t.ink);
        ctx.font = fontString(st, size);
        ctx.textBaseline = 'alphabetic';
        const px = st.tracking * size;
        ctx.save();
        if (st.glow) {
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = t.accent2;
            const off = Math.max(1, size * 0.035);
            fillTracked(ctx, text, cx - off, y + off, px);
            ctx.fillStyle = t.accent;
            fillTracked(ctx, text, cx + off, y - off, px);
            ctx.globalAlpha = 1;
            ctx.shadowColor = t.accent;
            ctx.shadowBlur = Math.max(6, size * 0.4) * env.scale;
        }
        ctx.fillStyle = color;
        fillTracked(ctx, text, cx, y, px);
        ctx.restore();
    }

    function drawMeta(ctx, env, text, cx, y, size, color, align = 'center') {
        const mf = env.theme.metaFont;
        ctx.font = `${mf.weight} ${size}px ${mf.family}`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = color;
        fillTracked(ctx, text.toUpperCase(), cx, y, mf.tracking * size, align);
    }

    // Optional caption and date, kept small and quiet under the frames.
    function drawFooter(ctx, env, f) {
        const t = env.theme;
        const caption = env.text.title;
        const date = env.text.date;
        if ((!caption && !date) || !f.h) return;
        const cx = f.x + f.w / 2;
        const mid = f.y + f.h / 2;
        const dateSize = f.compact ? 17 : 19;
        let capSize = 0;
        let capText = '';
        if (caption) {
            capText = t.title.upper ? caption.toUpperCase() : caption;
            capSize = fitSize(ctx, capText, t.title, f.w - 24, (f.compact ? 40 : 52) * t.title.scale, 16);
        }
        const gap = caption && date ? 14 : 0;
        const total = (caption ? capSize * 0.7 : 0) + gap + (date ? dateSize * 0.72 : 0);
        let y = mid - total / 2;
        if (caption) {
            y += capSize * 0.7;
            drawTitle(ctx, env, capText, cx, y, capSize);
            y += gap;
        }
        if (date) {
            y += dateSize * 0.72;
            let ds = dateSize;
            ctx.font = `${t.metaFont.weight} ${ds}px ${t.metaFont.family}`;
            while (ds > 12 && measureTracked(ctx, date.toUpperCase(), t.metaFont.tracking * ds) > f.w - 24) {
                ds -= 1;
                ctx.font = `${t.metaFont.weight} ${ds}px ${t.metaFont.family}`;
            }
            drawMeta(ctx, env, date, cx, y, ds, t.meta);
        }
    }

    function drawVignette(ctx, w, h, amount) {
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
        g.addColorStop(0, 'rgba(10, 8, 6, 0)');
        g.addColorStop(1, `rgba(10, 8, 6, ${amount})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
    }

    let noisePattern = null;
    function getNoiseTile() {
        if (noisePattern) return noisePattern;
        const c = document.createElement('canvas');
        c.width = c.height = 160;
        const x = c.getContext('2d');
        const img = x.createImageData(160, 160);
        let seed = 1337;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        for (let i = 0; i < img.data.length; i += 4) {
            const v = 128 + (rand() - 0.5) * 190;
            img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
            img.data[i + 3] = 255;
        }
        x.putImageData(img, 0, 0);
        noisePattern = c;
        return c;
    }

    function drawGrain(ctx, w, h, amount, scale) {
        const pattern = ctx.createPattern(getNoiseTile(), 'repeat');
        if (!pattern) return;
        const k = Math.max(1, 2 * scale);
        if (typeof pattern.setTransform === 'function' && typeof DOMMatrix === 'function') {
            pattern.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
        }
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = amount;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
    }

    function applyMatrix(ctx, w, h, m) {
        const img = ctx.getImageData(0, 0, w, h);
        const d = img.data;
        const o0 = m[0][3] * 255;
        const o1 = m[1][3] * 255;
        const o2 = m[2][3] * 255;
        for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            d[i] = m[0][0] * r + m[0][1] * g + m[0][2] * b + o0;
            d[i + 1] = m[1][0] * r + m[1][1] * g + m[1][2] * b + o1;
            d[i + 2] = m[2][0] * r + m[2][1] * g + m[2][2] * b + o2;
        }
        ctx.putImageData(img, 0, 0);
    }

    // One scratch canvas is reused for every photo so only one extra buffer exists.
    const scratch = document.createElement('canvas');

    function drawPhoto(ctx, env, shot, rect, radius) {
        const k = env.scale;
        const sw = Math.max(1, Math.round(rect.w * k));
        const sh = Math.max(1, Math.round(rect.h * k));
        if (scratch.width !== sw) scratch.width = sw;
        if (scratch.height !== sh) scratch.height = sh;
        const s = scratch.getContext('2d');
        s.setTransform(1, 0, 0, 1, 0, 0);
        s.globalAlpha = 1;
        s.globalCompositeOperation = 'source-over';
        s.clearRect(0, 0, sw, sh);

        // Centre-cover crop of the source into the frame aspect.
        const target = rect.w / rect.h;
        let cw = shot.w;
        let ch = shot.w / target;
        if (ch > shot.h) {
            ch = shot.h;
            cw = shot.h * target;
        }
        const cx = (shot.w - cw) / 2;
        const cy = (shot.h - ch) / 2;
        const f = FILTERS[env.filter] || FILTERS.natural;

        // Photo is drawn mirrored here; all text is drawn later on the main ctx.
        if (shot.mirror) {
            s.translate(sw, 0);
            s.scale(-1, 1);
        }
        if (f.ops.length && CANVAS_FILTER) s.filter = f.css;
        s.imageSmoothingEnabled = true;
        s.imageSmoothingQuality = 'high';
        s.drawImage(shot.source, cx, cy, cw, ch, 0, 0, sw, sh);
        if (CANVAS_FILTER) s.filter = 'none';
        s.setTransform(1, 0, 0, 1, 0, 0);
        if (f.ops.length && !CANVAS_FILTER) applyMatrix(s, sw, sh, f.matrix);
        if (f.vignette) drawVignette(s, sw, sh, f.vignette);
        if (f.grain) drawGrain(s, sw, sh, f.grain, k);

        ctx.save();
        roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
        ctx.clip();
        ctx.drawImage(scratch, rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
    }

    function drawEmptySlot(ctx, env, rect, radius, index, numeralColor, fill) {
        const t = env.theme;
        ctx.save();
        roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
        ctx.fillStyle = fill || t.empty;
        ctx.fill();
        if (env.preview) {
            const size = Math.min(rect.w, rect.h) * 0.32;
            ctx.font = `800 ${Math.round(size)}px ${FONT.display}`;
            ctx.fillStyle = numeralColor || t.muted;
            ctx.globalAlpha = 0.55;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(index + 1), rect.x + rect.w / 2, rect.y + rect.h / 2);
        }
        ctx.restore();
    }

    function drawBorder(ctx, env, rect, radius) {
        const t = env.theme;
        ctx.save();
        switch (t.border) {
            case 'offset': {
                // A thin keyline floating just outside the photo.
                const r = inset(rect, -9);
                ctx.strokeStyle = t.ink;
                ctx.lineWidth = 2;
                roundRectPath(ctx, r.x, r.y, r.w, r.h, 0);
                ctx.stroke();
                break;
            }
            case 'glass': {
                const r = inset(rect, 1);
                const g = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w * 0.6, rect.y + rect.h);
                g.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
                g.addColorStop(0.5, 'rgba(255, 255, 255, 0.12)');
                g.addColorStop(1, 'rgba(185, 174, 255, 0.5)');
                roundRectPath(ctx, r.x, r.y, r.w, r.h, Math.max(0, radius - 1));
                ctx.strokeStyle = g;
                ctx.lineWidth = 2.5;
                ctx.stroke();
                break;
            }
            case 'neon': {
                let r = inset(rect, 1.5);
                ctx.shadowColor = t.accent;
                ctx.shadowBlur = 22 * env.scale;
                roundRectPath(ctx, r.x, r.y, r.w, r.h, radius);
                ctx.strokeStyle = t.accent;
                ctx.lineWidth = 3;
                ctx.stroke();
                r = inset(rect, 11);
                ctx.shadowColor = t.accent2;
                ctx.shadowBlur = 10 * env.scale;
                roundRectPath(ctx, r.x, r.y, r.w, r.h, Math.max(0, radius - 2));
                ctx.strokeStyle = t.accent2;
                ctx.lineWidth = 1.5;
                ctx.stroke();
                break;
            }
            case 'sticker': {
                const r = inset(rect, 1.5);
                roundRectPath(ctx, r.x, r.y, r.w, r.h, radius);
                ctx.strokeStyle = t.ink;
                ctx.lineWidth = 3;
                ctx.stroke();
                break;
            }
            case 'hard': {
                const r = inset(rect, 2.5);
                roundRectPath(ctx, r.x, r.y, r.w, r.h, 0);
                ctx.strokeStyle = t.ink;
                ctx.lineWidth = 5;
                ctx.stroke();
                break;
            }
            case 'amber': {
                const r = inset(rect, 1);
                roundRectPath(ctx, r.x, r.y, r.w, r.h, 0);
                ctx.strokeStyle = t.accent;
                ctx.lineWidth = 2;
                ctx.stroke();
                break;
            }
            default:
                break;
        }
        ctx.restore();
    }

    // Small "01" counter chip placed on a frame corner.
    function drawTag(ctx, env, inner, index) {
        const tag = env.theme.tag;
        if (!tag) return;
        const h = Math.max(26, Math.min(40, Math.min(inner.w, inner.h) * 0.085));
        const w = h * 1.9;
        const pad = Math.max(12, h * 0.45);
        const x = tag.pos.includes('r') ? inner.x + inner.w - w - pad : inner.x + pad;
        const y = tag.pos.includes('b') ? inner.y + inner.h - h - pad : inner.y + pad;
        ctx.save();
        roundRectPath(ctx, x, y, w, h, h / 2);
        ctx.fillStyle = tag.bg;
        ctx.fill();
        if (tag.line) {
            ctx.strokeStyle = tag.line;
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
        ctx.font = `500 ${Math.round(h * 0.48)}px ${FONT.mono}`;
        ctx.fillStyle = tag.fg;
        ctx.textBaseline = 'middle';
        fillTracked(ctx, String(index + 1).padStart(2, '0'), x + w / 2, y + h / 2 + 1, 1.2);
        ctx.restore();
    }

    // Masking tape across the top edge of a frame.
    function drawTape(ctx, rect, index) {
        const w = Math.min(150, rect.w * 0.32);
        const h = Math.min(42, w * 0.3);
        ctx.save();
        ctx.translate(rect.x + rect.w / 2, rect.y + 2);
        ctx.rotate(((index % 2 ? 1 : -1) * 4 * Math.PI) / 180);
        ctx.shadowColor = 'rgba(60, 0, 6, 0.25)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = 'rgba(255, 238, 196, 0.9)';
        ctx.beginPath();
        // Torn ends
        ctx.moveTo(-w / 2, -h / 2);
        for (let i = 0; i <= 4; i++) ctx.lineTo(-w / 2 + (i % 2 ? 4 : 0), -h / 2 + (h / 4) * i);
        ctx.lineTo(w / 2, h / 2);
        for (let i = 4; i >= 0; i--) ctx.lineTo(w / 2 - (i % 2 ? 4 : 0), -h / 2 + (h / 4) * i);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function drawThemedFrame(ctx, env, rect, index, multi) {
        const t = env.theme;
        const shot = env.shots[index];
        let inner = rect;
        let innerR = t.radius;

        if (t.border === 'hard') {
            ctx.save();
            ctx.fillStyle = t.ink;
            ctx.fillRect(rect.x + 12, rect.y + 12, rect.w, rect.h);
            ctx.restore();
        }
        if (t.mat) {
            ctx.save();
            if (t.matShadow) {
                ctx.shadowColor = t.matShadow;
                ctx.shadowBlur = 26 * env.scale;
                ctx.shadowOffsetY = 10 * env.scale;
            }
            roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, t.radius);
            ctx.fillStyle = t.mat.color;
            ctx.fill();
            ctx.restore();
            inner = inset(rect, t.mat.size);
            innerR = Math.max(0, t.radius - t.mat.size);
        }
        if (shot) drawPhoto(ctx, env, shot, inner, innerR);
        else drawEmptySlot(ctx, env, inner, innerR, index);
        drawBorder(ctx, env, rect, t.radius);
        if (multi) drawTag(ctx, env, inner, index);
        if (t.tape && rect.w > 260) drawTape(ctx, rect, index);
        if (t.stars && rect.w > 260) {
            ctx.save();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = t.ink;
            ctx.lineJoin = 'round';
            const s = Math.max(14, Math.min(26, rect.w * 0.05));
            const left = index % 2 === 1;
            sparklePath(ctx, left ? rect.x + 8 : rect.x + rect.w - 8, left ? rect.y + rect.h - 10 : rect.y + 10, s);
            ctx.fillStyle = left ? t.accent : '#FFFFFF';
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        return inner;
    }

    /* Template renderers. Coordinates are in template pixels; ctx is pre-scaled. */
    function drawLayout(ctx, tpl, env) {
        drawBackground(ctx, env.theme, tpl.w, tpl.h);
        const multi = tpl.frames.length > 1;
        tpl.frames.forEach((f, i) => drawThemedFrame(ctx, env, f, i, multi));
        drawFooter(ctx, env, tpl.footer);
    }

    function drawPolaroid(ctx, tpl, env) {
        const t = env.theme;
        const card = tpl.card;
        const photo = tpl.frames[0];
        drawBackground(ctx, t, tpl.w, tpl.h);

        ctx.save();
        ctx.shadowColor = t.dark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(40, 30, 50, 0.28)';
        ctx.shadowBlur = 60 * env.scale;
        ctx.shadowOffsetY = 20 * env.scale;
        roundRectPath(ctx, card.x, card.y, card.w, card.h, 8);
        ctx.fillStyle = '#FBFAF7';
        ctx.fill();
        ctx.restore();

        const shot = env.shots[0];
        if (shot) drawPhoto(ctx, env, shot, photo, 2);
        else drawEmptySlot(ctx, env, photo, 2, 0, '#8C877F', '#ECEAE5');
        ctx.save();
        roundRectPath(ctx, photo.x + 0.5, photo.y + 0.5, photo.w - 1, photo.h - 1, 2);
        ctx.strokeStyle = 'rgba(30, 28, 25, 0.12)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        if (t.tape) drawTape(ctx, { x: card.x + card.w / 2 - 280, y: card.y, w: 560, h: 0 }, 0);

        const caption = env.text.title;
        const date = env.text.date;
        if (caption) {
            const style = { family: FONT.serif, style: 'italic', weight: 400, tracking: 0 };
            const size = fitSize(ctx, caption, style, 860, 104, 48);
            ctx.font = fontString(style, size);
            ctx.fillStyle = t.cardInk === '#D8232A' ? '#1E1C19' : t.cardInk;
            ctx.textBaseline = 'alphabetic';
            fillTracked(ctx, caption, card.x + card.w / 2, date ? 1330 : 1350, 0);
        }
        if (date) {
            ctx.font = `500 24px ${FONT.mono}`;
            ctx.fillStyle = '#7C776F';
            ctx.textBaseline = 'alphabetic';
            fillTracked(ctx, date.toUpperCase(), card.x + card.w / 2, caption ? 1410 : 1350, 24 * 0.2);
        }
    }

    function drawFilm(ctx, tpl, env) {
        const t = env.theme;
        ctx.fillStyle = '#0E0D0B';
        ctx.fillRect(0, 0, tpl.w, tpl.h);
        const g = ctx.createRadialGradient(tpl.w / 2, tpl.h / 2, 0, tpl.w / 2, tpl.h / 2, tpl.h * 0.7);
        g.addColorStop(0, 'rgba(255, 154, 60, 0.06)');
        g.addColorStop(1, 'rgba(255, 154, 60, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, tpl.w, tpl.h);

        // Sprocket holes: 24x36, radius 6, both edges, every 72px.
        ctx.fillStyle = t.hole;
        for (let y = 18; y + 36 <= tpl.h; y += 72) {
            roundRectPath(ctx, 24, y, 24, 36, 6);
            ctx.fill();
            roundRectPath(ctx, 552, y, 24, 36, 6);
            ctx.fill();
        }

        // Edge print.
        ctx.font = `400 20px ${FONT.mono}`;
        ctx.fillStyle = t.edge;
        ctx.textBaseline = 'alphabetic';
        fillTracked(ctx, 'FILM 400', 80, 112, 3, 'left');
        if (env.text.dateShort) fillTracked(ctx, env.text.dateShort, 520, 112, 3, 'right');

        tpl.frames.forEach((f, i) => {
            const shot = env.shots[i];
            if (shot) drawPhoto(ctx, env, shot, f, 2);
            else drawEmptySlot(ctx, env, f, 2, i, '#8A8175', '#1C1A17');
            ctx.font = `500 20px ${FONT.mono}`;
            ctx.fillStyle = t.edge;
            fillTracked(ctx, String(i + 1), f.x + 2, f.y + f.h + 28, 0, 'left');
            fillTracked(ctx, `${i + 1}A`, f.x + f.w / 2, f.y + f.h + 28, 0, 'center');
        });

        const st = t.title;
        const raw = env.text.title;
        if (raw) {
            const title = st.upper ? raw.toUpperCase() : raw;
            const size = fitSize(ctx, title, st, 440, 52 * st.scale, 20);
            const color = t.dark ? (st.color === 'accent' ? t.accent : t.ink) : t.paper;
            drawTitle(ctx, env, title, 300, 1724, size, color);
        }
    }

    function drawCutGuide(ctx, tpl, env) {
        ctx.save();
        ctx.setLineDash([18, 14]);
        ctx.strokeStyle = env.theme.dark ? 'rgba(244, 237, 224, 0.45)' : 'rgba(42, 42, 46, 0.4)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tpl.w / 2, 0);
        ctx.lineTo(tpl.w / 2, tpl.h);
        ctx.stroke();
        ctx.restore();
    }

    function renderTemplate(ctx, tpl, env) {
        if (tpl.copies) {
            const base = TEMPLATES[tpl.base];
            for (const ox of tpl.copies) {
                ctx.save();
                ctx.translate(ox, 0);
                base.draw(ctx, base, env);
                ctx.restore();
            }
            if (env.preview) drawCutGuide(ctx, tpl, env);
            return;
        }
        tpl.draw(ctx, tpl, env);
    }

    /* ------------------------------------------------------------------
     * Settings (localStorage is optional)
     * ------------------------------------------------------------------ */
    function sanitizeSettings(raw) {
        const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
        s.title = typeof s.title === 'string' ? s.title.trim().slice(0, 48) : DEFAULTS.title;
        if (s.title === 'Opening Night') s.title = '';
        s.date = typeof s.date === 'string' ? s.date.trim().slice(0, 40) : '';
        s.showDate = s.showDate === true;
        s.countdown = COUNTDOWN_OPTIONS.includes(Number(s.countdown)) ? Number(s.countdown) : DEFAULTS.countdown;
        s.idle = IDLE_OPTIONS.includes(Number(s.idle)) ? Number(s.idle) : DEFAULTS.idle;
        s.mirror = s.mirror !== false;
        s.sound = s.sound !== false;
        s.deviceId = typeof s.deviceId === 'string' ? s.deviceId : '';
        return s;
    }

    function loadSettings() {
        try {
            const raw = window.localStorage.getItem(STORE_KEY);
            return sanitizeSettings(raw ? JSON.parse(raw) : null);
        } catch {
            return sanitizeSettings(null);
        }
    }

    function saveSettings() {
        try {
            window.localStorage.setItem(STORE_KEY, JSON.stringify(settings));
        } catch {
            /* Storage unavailable (private mode, quota). Settings stay in memory. */
        }
    }

    let settings = loadSettings();
    applyFooterMode();

    function dateLine() {
        if (settings.date) return settings.date;
        try {
            return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
        } catch {
            return new Date().toDateString();
        }
    }

    function dateShort() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)}`;
    }

    /* ------------------------------------------------------------------
     * DOM references
     * ------------------------------------------------------------------ */
    const dom = {
        screens: {
            attract: $('#screen-attract'),
            layout: $('#screen-layout'),
            booth: $('#screen-booth'),
            result: $('#screen-result'),
        },
        brandEvent: $('#brand-event'),
        attractEvent: $('#attract-event'),
        reel: [$('#reel-a'), $('#reel-b'), $('#reel-c')],
        startBtn: $('#start-btn'),
        soundBtn: $('#sound-btn'),
        fullscreenBtn: $('#fullscreen-btn'),
        settingsBtn: $('#settings-btn'),

        templateList: $('#template-list'),
        layoutThemeList: $('#layout-theme-list'),
        layoutFrame: $('#layout-frame'),
        layoutCanvas: $('#layout-canvas'),
        layoutContinue: $('#layout-continue'),
        layoutBack: $('#layout-back'),

        stage: $('#stage'),
        video: $('#webcam'),
        guide: $('#frame-guide'),
        still: $('#stage-still'),
        shotCounter: $('#shot-counter'),
        countdown: $('#countdown'),
        countdownNum: $('#countdown-num'),
        countdownRing: $('#countdown-ring'),
        poseCue: $('#pose-cue'),
        poseMeta: $('#pose-meta'),
        reviewStage: $('#review-stage'),
        reviewFrame: $('#review-frame'),
        reviewCanvas: $('#review-canvas'),
        reviewSlots: $('#review-slots'),
        cameraLoading: $('#camera-loading'),
        cameraError: $('#camera-error'),
        cameraErrorTitle: $('#camera-error-title'),
        cameraErrorText: $('#camera-error-text'),
        cameraRetry: $('#camera-retry'),
        cameraUpload: $('#camera-upload'),

        boothTitle: $('#booth-title'),
        boothHint: $('#booth-hint'),
        previewFrame: $('#preview-frame'),
        previewCanvas: $('#preview-canvas'),
        previewSlots: $('#preview-slots'),
        filterList: $('#filter-list'),
        boothThemeList: $('#booth-theme-list'),
        shootBtn: $('#shoot-btn'),
        shootLabel: $('#shoot-label'),
        finishBtn: $('#finish-btn'),
        cancelBtn: $('#cancel-btn'),
        uploadBtn: $('#upload-btn'),
        retakeAllBtn: $('#retake-all-btn'),
        changeLayoutBtn: $('#change-layout-btn'),
        uploadInput: $('#upload-input'),

        resultImage: $('#result-image'),
        resultTitle: $('#result-title'),
        resultMeta: $('#result-meta'),
        downloadBtn: $('#download-btn'),
        printBtn: $('#print-btn'),
        shareBtn: $('#share-btn'),
        editBtn: $('#edit-btn'),
        doneBtn: $('#done-btn'),

        settings: $('#settings'),
        setTitle: $('#set-title'),
        setDate: $('#set-date'),
        setShowDate: $('#set-showdate'),
        countdownOptions: $('#countdown-options'),
        setMirror: $('#set-mirror'),
        setSound: $('#set-sound'),
        setCamera: $('#set-camera'),
        cameraHelp: $('#camera-help'),
        setIdle: $('#set-idle'),

        flash: $('#flash'),
        idleHint: $('#idle-hint'),
        idleSeconds: $('#idle-seconds'),
        toasts: $('#toasts'),
        srLive: $('#sr-live'),
        printImage: $('#print-image'),
        exportCanvas: $('#export-canvas'),
        main: $('#main'),
    };

    /* ------------------------------------------------------------------
     * Session state
     * ------------------------------------------------------------------ */
    const session = {
        template: DEFAULT_SESSION.template,
        theme: DEFAULT_SESSION.theme,
        filter: DEFAULT_SESSION.filter,
        shots: new Array(TEMPLATES[DEFAULT_SESSION.template].shots).fill(null),
        activeSlot: null,
        uploadTarget: null,
        layoutFrom: 'attract',
        exported: false,
        output: null, // { blob, url, file, name, printUrl }
    };
    let state = 'attract';
    let run = null; // active shooting sequence token

    const currentTemplate = () => TEMPLATES[session.template];
    const currentTheme = () => THEMES[session.theme];
    const filledCount = () => session.shots.filter(Boolean).length;
    const allFilled = () => session.shots.every(Boolean);
    const emptySlots = () => session.shots.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0);

    function makeEnv({ scale, preview, shots, theme, filter }) {
        return {
            theme: theme || currentTheme(),
            filter: filter || session.filter,
            shots: shots || session.shots,
            scale,
            preview,
            text: {
                title: settings.title,
                date: settings.showDate ? dateLine() : '',
                dateShort: settings.showDate ? dateShort() : '',
            },
        };
    }

    /* ------------------------------------------------------------------
     * Sample "light study" photos for previews and the attract reel
     * ------------------------------------------------------------------ */
    function hexToRgb(hex) {
        const n = parseInt(hex.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    // Neutral studio portraits (backdrop, backdrop shade, subject, rim light).
    const SAMPLE_PALETTES = [
        ['#ECE8E1', '#C8C1B6', '#3B3935', '#FFFFFF'],
        ['#E1E7E2', '#B3C0B8', '#2F3935', '#FFFFFF'],
        ['#DCE3EC', '#AAB6C7', '#2C3242', '#FFFFFF'],
        ['#F0E0DA', '#CDAFA6', '#43322E', '#FFF6F1'],
        ['#55575E', '#27282C', '#0D0D0F', '#C3C7D2'],
    ];
    let samples = null;

    function makeSample(palette, seed) {
        const size = 640;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const x = c.getContext('2d');
        const [top, bottom, tone, rim] = palette;

        // Seamless studio backdrop with a soft key light.
        const bg = x.createLinearGradient(0, 0, 0, size);
        bg.addColorStop(0, top);
        bg.addColorStop(1, bottom);
        x.fillStyle = bg;
        x.fillRect(0, 0, size, size);
        const [rr, rg, rb] = hexToRgb(rim);
        const key = x.createRadialGradient(size * 0.5, size * 0.3, 0, size * 0.5, size * 0.3, size * 0.75);
        key.addColorStop(0, `rgba(${rr}, ${rg}, ${rb}, 0.5)`);
        key.addColorStop(1, `rgba(${rr}, ${rg}, ${rb}, 0)`);
        x.fillStyle = key;
        x.fillRect(0, 0, size, size);

        // Line-icon portrait: head and shoulders, drawn as a quiet placeholder.
        const [tr, tg, tb] = hexToRgb(tone);
        const person = (cx, k, alpha) => {
            x.save();
            x.lineWidth = size * 0.008;
            x.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, ${0.28 * alpha})`;
            x.fillStyle = `rgba(${tr}, ${tg}, ${tb}, ${0.2 * alpha})`;
            x.beginPath();
            x.arc(cx, size * 0.36, size * 0.1 * k, 0, Math.PI * 2);
            x.fill();
            x.stroke();
            x.beginPath();
            x.ellipse(cx, size * 1.04, size * 0.3 * k, size * 0.4 * k, 0, Math.PI, 0);
            x.fill();
            x.stroke();
            x.restore();
        };

        const variant = seed % 3;
        if (variant === 1) {
            person(size * 0.38, 0.8, 0.8);
            person(size * 0.62, 0.9, 1);
        } else {
            person(size * 0.5, 1, 1);
        }

        // Gentle vignette
        const v = x.createRadialGradient(size / 2, size / 2, size * 0.35, size / 2, size / 2, size * 0.75);
        v.addColorStop(0, 'rgba(0, 0, 0, 0)');
        v.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
        x.fillStyle = v;
        x.fillRect(0, 0, size, size);
        return { source: c, w: size, h: size, mirror: false, sample: true };
    }

    function getSamples() {
        if (!samples) samples = SAMPLE_PALETTES.map((p, i) => makeSample(p, i + 3));
        return samples;
    }

    function sampleShots(count, offset = 0) {
        const all = getSamples();
        return Array.from({ length: count }, (_, i) => all[(i + offset) % all.length]);
    }

    /* ------------------------------------------------------------------
     * Rendering into on-screen canvases
     * ------------------------------------------------------------------ */
    function sizeCanvasToFrame(canvas, frame, tpl) {
        const cssW = frame.clientWidth;
        if (!cssW) return 0;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(cssW * dpr);
        const h = Math.round((w * tpl.h) / tpl.w);
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        return w / tpl.w;
    }

    function paint(canvas, tpl, scale, shots) {
        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        renderTemplate(ctx, tpl, makeEnv({ scale, preview: true, shots }));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    function renderPreview() {
        if (dom.screens.booth.hidden) return;
        const tpl = currentTemplate();
        for (const [canvas, frame] of [[dom.previewCanvas, dom.previewFrame], [dom.reviewCanvas, dom.reviewFrame]]) {
            const scale = sizeCanvasToFrame(canvas, frame, tpl);
            if (scale) paint(canvas, tpl, scale);
        }
        updateSlots();
    }

    function renderLayoutPreview() {
        if (dom.screens.layout.hidden) return;
        const tpl = currentTemplate();
        const scale = sizeCanvasToFrame(dom.layoutCanvas, dom.layoutFrame, tpl);
        if (!scale) return;
        const shots = filledCount() ? session.shots : sampleShots(tpl.shots);
        paint(dom.layoutCanvas, tpl, scale, shots);
    }

    function renderThumbnails() {
        for (const card of $$('.template-card', dom.templateList)) {
            const tpl = TEMPLATES[card.dataset.template];
            const canvas = $('canvas', card);
            const h = 320;
            const w = Math.round((h * tpl.w) / tpl.h);
            canvas.width = w;
            canvas.height = h;
            paint(canvas, tpl, h / tpl.h, sampleShots(tpl.shots, TEMPLATE_ORDER.indexOf(card.dataset.template)));
        }
    }

    let rafPending = 0;
    function scheduleRender() {
        if (rafPending) return;
        rafPending = requestAnimationFrame(() => {
            rafPending = 0;
            renderPreview();
            renderLayoutPreview();
        });
    }

    /* Attract reel: real template renders cycling in three columns */
    const REEL_SETS = [
        [['classic-3', 'noir'], ['grid', 'cherry'], ['classic-4', 'lime'], ['land-3', 'mono']],
        [['grid-9', 'y2k'], ['classic-3', 'cherry'], ['land-2', 'neon'], ['polaroid', 'mono']],
        [['classic-4', 'y2k'], ['grid-6', 'noir'], ['film', 'negative'], ['strip-2', 'lime']],
    ];
    let reelUrls = [];

    async function buildAttractReel() {
        const work = document.createElement('canvas');
        const urls = [];
        try {
            for (let col = 0; col < REEL_SETS.length; col++) {
                const items = [];
                for (let i = 0; i < REEL_SETS[col].length; i++) {
                    const [tplId, themeId] = REEL_SETS[col][i];
                    const tpl = TEMPLATES[tplId];
                    const scale = 0.4;
                    work.width = Math.round(tpl.w * scale);
                    work.height = Math.round(tpl.h * scale);
                    const ctx = work.getContext('2d');
                    ctx.setTransform(scale, 0, 0, scale, 0, 0);
                    const env = makeEnv({ scale, preview: false, shots: sampleShots(tpl.shots, col + i), theme: THEMES[themeId], filter: 'natural' });
                    renderTemplate(ctx, tpl, env);
                    const blob = await canvasToBlob(work, 'image/jpeg', 0.86);
                    const url = URL.createObjectURL(blob);
                    urls.push(url);
                    items.push(url);
                }
                const frag = document.createDocumentFragment();
                // Items repeat once so the advance animation loops seamlessly.
                for (const url of [...items, ...items]) {
                    const item = document.createElement('div');
                    item.className = 'reel__item';
                    const img = document.createElement('img');
                    img.src = url;
                    img.alt = '';
                    img.decoding = 'async';
                    item.append(img);
                    frag.append(item);
                }
                dom.reel[col].replaceChildren(frag);
            }
            reelUrls.forEach((u) => URL.revokeObjectURL(u));
            reelUrls = urls;
            dom.screens.attract.classList.add('is-reel-ready');
        } catch {
            urls.forEach((u) => URL.revokeObjectURL(u));
        }
    }

    /* ------------------------------------------------------------------
     * Utilities
     * ------------------------------------------------------------------ */
    function canvasToBlob(canvas, type, quality) {
        return new Promise((resolve, reject) => {
            try {
                canvas.toBlob((blob) => {
                    if (blob) resolve(blob);
                    else reject(new Error('The image could not be encoded.'));
                }, type, quality);
            } catch (err) {
                reject(err);
            }
        });
    }

    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function stamp() {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    }

    function toast(message, type = 'info', ms = 4200) {
        const el = document.createElement('div');
        el.className = `toast toast--${type}`;
        el.textContent = message;
        dom.toasts.append(el);
        while (dom.toasts.children.length > 3) dom.toasts.firstElementChild.remove();
        setTimeout(() => {
            el.classList.add('is-leaving');
            setTimeout(() => el.remove(), 360);
        }, ms);
    }

    function announce(text) {
        dom.srLive.textContent = '';
        requestAnimationFrame(() => {
            dom.srLive.textContent = text;
        });
    }

    function setBusy(btn, busy) {
        btn.disabled = busy;
        if (busy) btn.setAttribute('aria-busy', 'true');
        else btn.removeAttribute('aria-busy');
    }

    /* ------------------------------------------------------------------
     * Audio: Web Audio tones, created inside a user gesture
     * ------------------------------------------------------------------ */
    let audioCtx = null;

    function unlockAudio() {
        if (!settings.sound) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
            if (!audioCtx) audioCtx = new AC();
            if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
        } catch {
            audioCtx = null;
        }
    }

    function tone(freq, dur, gain = 0.16, type = 'sine') {
        if (!settings.sound || !audioCtx || audioCtx.state !== 'running') return;
        const t0 = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g).connect(audioCtx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
    }

    function shutterSound() {
        if (!settings.sound || !audioCtx || audioCtx.state !== 'running') return;
        const t0 = audioCtx.currentTime;
        const len = Math.floor(audioCtx.sampleRate * 0.14);
        const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
        const src = audioCtx.createBufferSource();
        src.buffer = buffer;
        const band = audioCtx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 2600;
        band.Q.value = 0.8;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.5, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
        src.connect(band).connect(g).connect(audioCtx.destination);
        src.start(t0);
        tone(150, 0.07, 0.22, 'triangle');
    }

    /* ------------------------------------------------------------------
     * Camera
     * ------------------------------------------------------------------ */
    const camera = { stream: null, starting: null, wanted: false };

    function cameraErrorCopy(err) {
        const name = err && err.name;
        switch (name) {
            case 'InsecureContextError':
                return {
                    title: 'The camera needs a secure address',
                    text: 'Open the booth from https or localhost to use the camera. Uploading photos still works.',
                };
            case 'NotSupportedError':
                return {
                    title: 'This browser cannot open a camera',
                    text: 'Try a current version of Chrome, Safari, Edge or Firefox, or upload photos instead.',
                };
            case 'NotAllowedError':
            case 'SecurityError':
            case 'PermissionDeniedError':
                return {
                    title: 'Camera access is blocked',
                    text: 'Allow camera access for this page in the browser’s site settings, then try again.',
                };
            case 'NotFoundError':
            case 'DevicesNotFoundError':
                return {
                    title: 'No camera found',
                    text: 'Connect a camera or check that it is switched on, then try again.',
                };
            case 'NotReadableError':
            case 'TrackStartError':
            case 'AbortError':
                return {
                    title: 'The camera is busy',
                    text: 'Another app or tab may be using it. Close it, then try again.',
                };
            case 'OverconstrainedError':
            case 'ConstraintNotSatisfiedError':
                return {
                    title: 'The selected camera is unavailable',
                    text: 'Choose another camera in Settings, or try again to use the default one.',
                };
            case 'TrackEndedError':
                return {
                    title: 'The camera disconnected',
                    text: 'Reconnect the camera, then try again.',
                };
            default:
                return {
                    title: 'The camera did not start',
                    text: 'Check that a camera is connected and not in use, then try again.',
                };
        }
    }

    function showCameraState(kind, err) {
        dom.cameraLoading.hidden = kind !== 'loading';
        dom.cameraError.hidden = kind !== 'error';
        dom.stage.classList.toggle('is-live', kind === 'live');
        dom.stage.classList.toggle('has-error', kind === 'error');
        if (kind === 'error') {
            const copy = cameraErrorCopy(err);
            dom.cameraErrorTitle.textContent = copy.title;
            dom.cameraErrorText.textContent = copy.text;
        }
        updateControls();
    }

    function waitForVideo(timeoutMs) {
        const v = dom.video;
        const ready = () => v.readyState >= 2 && v.videoWidth > 0;
        if (ready()) return Promise.resolve(true);
        return new Promise((resolve) => {
            const started = performance.now();
            const check = () => {
                if (ready()) return resolve(true);
                if (performance.now() - started > timeoutMs) return resolve(false);
                setTimeout(check, 60);
            };
            check();
        });
    }

    function startCamera() {
        camera.wanted = true;
        if (camera.stream) return Promise.resolve(true);
        if (camera.starting) return camera.starting;
        camera.starting = (async () => {
            showCameraState('loading');
            try {
                if (!window.isSecureContext) throw Object.assign(new Error('Insecure context'), { name: 'InsecureContextError' });
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    throw Object.assign(new Error('getUserMedia unavailable'), { name: 'NotSupportedError' });
                }
                const base = { width: { ideal: 1920 }, height: { ideal: 1080 } };
                const video = settings.deviceId ? { ...base, deviceId: { exact: settings.deviceId } } : { ...base, facingMode: 'user' };
                let stream;
                try {
                    stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
                } catch (err) {
                    const retryable = err && (err.name === 'OverconstrainedError' || (settings.deviceId && err.name === 'NotFoundError'));
                    if (!retryable) throw err;
                    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
                    toast('The chosen camera is unavailable, so the default camera is in use.');
                }
                if (!camera.wanted || document.hidden) {
                    stream.getTracks().forEach((t) => t.stop());
                    showCameraState('off');
                    return false;
                }
                camera.stream = stream;
                dom.video.srcObject = stream;
                const track = stream.getVideoTracks()[0];
                if (track) {
                    track.addEventListener('ended', () => {
                        if (camera.stream !== stream) return;
                        cancelRun();
                        stopCamera({ keepWanted: true });
                        showCameraState('error', { name: 'TrackEndedError' });
                    });
                }
                try {
                    await dom.video.play();
                } catch {
                    /* Autoplay is muted and inline; play() can still reject on some engines. */
                }
                await waitForVideo(5000);
                showCameraState('live');
                updateGuide();
                refreshDevices();
                return true;
            } catch (err) {
                showCameraState('error', err);
                return false;
            } finally {
                camera.starting = null;
            }
        })();
        return camera.starting;
    }

    function stopCamera({ keepWanted = false } = {}) {
        if (!keepWanted) camera.wanted = false;
        if (camera.stream) camera.stream.getTracks().forEach((t) => t.stop());
        camera.stream = null;
        dom.video.srcObject = null;
        dom.stage.classList.remove('is-live');
        updateControls();
    }

    async function refreshDevices() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
        try {
            const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
            const select = dom.setCamera;
            const keep = settings.deviceId;
            select.replaceChildren(new Option('Default camera', ''));
            let labelled = false;
            devices.forEach((d, i) => {
                if (!d.deviceId) return;
                if (d.label) labelled = true;
                select.append(new Option(d.label || `Camera ${i + 1}`, d.deviceId));
            });
            select.value = devices.some((d) => d.deviceId === keep) ? keep : '';
            dom.cameraHelp.hidden = labelled;
        } catch {
            /* enumerateDevices can fail in restricted contexts; keep the default option. */
        }
    }

    async function captureFrame() {
        if (!camera.stream) throw new Error('The camera is not running.');
        const ok = await waitForVideo(2000);
        if (!ok) throw new Error('The camera is still starting. Try again in a moment.');
        const v = dom.video;
        captureCanvas.width = v.videoWidth;
        captureCanvas.height = v.videoHeight;
        const ctx = captureCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
        const blob = await canvasToBlob(captureCanvas, 'image/jpeg', CAPTURE_QUALITY);
        return createShot(blob, { mirror: settings.mirror, origin: 'camera' });
    }

    const captureCanvas = document.createElement('canvas');

    /* ------------------------------------------------------------------
     * Shots: blobs + object URLs, revoked when discarded
     * ------------------------------------------------------------------ */
    async function createShot(blob, { mirror, origin }) {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        try {
            if (img.decode) await img.decode();
            else {
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                });
            }
        } catch {
            URL.revokeObjectURL(url);
            throw new Error('The photo could not be read.');
        }
        return { blob, url, source: img, w: img.naturalWidth, h: img.naturalHeight, mirror, origin };
    }

    function discardShot(shot) {
        if (shot && shot.url) URL.revokeObjectURL(shot.url);
    }

    function setShot(index, shot) {
        discardShot(session.shots[index]);
        session.shots[index] = shot;
        invalidateOutput();
        renderPreview();
        updateControls();
    }

    function clearShots() {
        session.shots.forEach(discardShot);
        session.shots = new Array(currentTemplate().shots).fill(null);
        invalidateOutput();
    }

    function resizeShots(count) {
        const next = new Array(count).fill(null);
        session.shots.forEach((shot, i) => {
            if (i < count) next[i] = shot;
            else discardShot(shot);
        });
        session.shots = next;
        invalidateOutput();
    }

    async function fileToShot(file) {
        let source;
        let w;
        let h;
        let cleanup = () => {};
        try {
            source = await createImageBitmap(file);
            w = source.width;
            h = source.height;
            cleanup = () => source.close && source.close();
        } catch {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.src = url;
            try {
                await img.decode();
            } catch {
                URL.revokeObjectURL(url);
                throw new Error('unreadable');
            }
            source = img;
            w = img.naturalWidth;
            h = img.naturalHeight;
            cleanup = () => URL.revokeObjectURL(url);
        }
        const k = Math.min(1, MAX_UPLOAD_EDGE / Math.max(w, h));
        captureCanvas.width = Math.max(1, Math.round(w * k));
        captureCanvas.height = Math.max(1, Math.round(h * k));
        const ctx = captureCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, captureCanvas.width, captureCanvas.height);
        cleanup();
        const blob = await canvasToBlob(captureCanvas, 'image/jpeg', CAPTURE_QUALITY);
        return createShot(blob, { mirror: false, origin: 'upload' });
    }

    function openUpload(target) {
        session.uploadTarget = Number.isInteger(target) ? target : null;
        dom.uploadInput.click();
    }

    async function handleUploads(files) {
        if (!files.length) return;
        const targets = session.uploadTarget !== null ? [session.uploadTarget] : emptySlots();
        session.uploadTarget = null;
        if (!targets.length) {
            toast('Every frame is filled. Tap a photo to replace it.');
            return;
        }
        let placed = 0;
        let failed = 0;
        setBusy(dom.uploadBtn, true);
        for (const file of files) {
            if (placed >= targets.length) break;
            try {
                const shot = await fileToShot(file);
                setShot(targets[placed], shot);
                placed++;
            } catch {
                failed++;
            }
        }
        setBusy(dom.uploadBtn, false);
        if (failed) toast(failed === 1 ? 'One file could not be opened. Try a JPEG or PNG.' : `${failed} files could not be opened. Try JPEG or PNG.`, 'error');
        if (files.length > placed + failed) toast(`Used the first ${placed} photos to fill the open frames.`);
        if (allFilled()) setState('review');
        else setState('ready');
    }

    /* ------------------------------------------------------------------
     * Viewfinder guide: shows exactly what the frame crop keeps
     * ------------------------------------------------------------------ */
    function updateGuide() {
        const W = dom.stage.clientWidth;
        const H = dom.stage.clientHeight;
        const vw = dom.video.videoWidth;
        const vh = dom.video.videoHeight;
        if (!W || !H || !vw || !vh) return;
        const tpl = currentTemplate();
        const slot = session.activeSlot ?? emptySlots()[0] ?? 0;
        const f = tpl.frames[slot] || tpl.frames[0];
        const aspect = f.w / f.h;
        // Crop region (centre cover) in video pixels, matching drawPhoto().
        let cw = vw;
        let ch = vw / aspect;
        if (ch > vh) {
            ch = vh;
            cw = vh * aspect;
        }
        // Fill the stage, but shrink when the crop would be cut off by the stage edges.
        const pad = 18;
        const cover = Math.max(W / vw, H / vh);
        const fit = Math.min((W - pad * 2) / cw, (H - pad * 2) / ch);
        const s = Math.min(cover, fit);
        const dw = vw * s;
        const dh = vh * s;
        const x = (W - dw) / 2;
        const y = (H - dh) / 2;
        const st = dom.stage.style;
        st.setProperty('--v-x', `${x}px`);
        st.setProperty('--v-y', `${y}px`);
        st.setProperty('--v-w', `${dw}px`);
        st.setProperty('--v-h', `${dh}px`);
        const g = dom.guide.style;
        g.left = `${x + ((vw - cw) / 2) * s}px`;
        g.top = `${y + ((vh - ch) / 2) * s}px`;
        g.width = `${cw * s}px`;
        g.height = `${ch * s}px`;
    }

    /* ------------------------------------------------------------------
     * Preview slots and review grid
     * ------------------------------------------------------------------ */
    function slotPosition(el, f, tpl) {
        el.style.left = `${(f.x / tpl.w) * 100}%`;
        el.style.top = `${(f.y / tpl.h) * 100}%`;
        el.style.width = `${(f.w / tpl.w) * 100}%`;
        el.style.height = `${(f.h / tpl.h) * 100}%`;
    }

    function buildSlots() {
        const tpl = currentTemplate();
        const marks = document.createDocumentFragment();
        const slots = document.createDocumentFragment();
        tpl.hitFrames.forEach((f, i) => {
            const mark = document.createElement('span');
            mark.className = 'slot-mark';
            mark.dataset.index = String(i);
            slotPosition(mark, f, tpl);
            marks.append(mark);

            const wrap = document.createElement('div');
            wrap.className = 'slot';
            slotPosition(wrap, f, tpl);
            const retake = document.createElement('button');
            retake.type = 'button';
            retake.className = 'slot__retake';
            retake.dataset.retake = String(i);
            retake.dataset.index = String(i);
            retake.setAttribute('aria-label', `Retake photo ${i + 1}`);
            retake.innerHTML = '<span class="slot__badge" aria-hidden="true"><svg class="icon"><use href="#i-camera"/></svg><span>Retake</span></span>';
            const replace = document.createElement('button');
            replace.type = 'button';
            replace.className = 'icon-btn slot__replace';
            replace.dataset.replace = String(i);
            replace.dataset.index = String(i);
            replace.setAttribute('aria-label', `Replace photo ${i + 1} with an upload`);
            replace.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-photo-up"/></svg>';
            wrap.append(retake, replace);
            slots.append(wrap);
        });
        dom.previewSlots.replaceChildren(marks);
        dom.reviewSlots.replaceChildren(slots);
        dom.reviewSlots.dataset.format = tpl.format;
        for (const frame of [dom.previewFrame, dom.layoutFrame, dom.reviewFrame]) {
            frame.style.setProperty('--tpl-ratio', String(tpl.w / tpl.h));
        }
        updateSlots();
    }

    function updateSlots() {
        const next = session.activeSlot ?? (state === 'ready' ? emptySlots()[0] : null);
        for (const m of $$('.slot-mark', dom.previewSlots)) {
            const i = Number(m.dataset.index);
            m.classList.toggle('is-next', next === i);
        }
        const live = Boolean(camera.stream);
        for (const b of $$('[data-retake]', dom.reviewSlots)) b.disabled = !live || Boolean(run);
    }

    /* ------------------------------------------------------------------
     * State machine
     * ------------------------------------------------------------------ */
    const SCREEN_FOR = {
        attract: 'attract',
        layout: 'layout',
        ready: 'booth',
        countdown: 'booth',
        flash: 'booth',
        pose: 'booth',
        review: 'booth',
        strip: 'result',
    };

    function setState(next) {
        const prevScreen = SCREEN_FOR[state];
        state = next;
        document.body.dataset.state = next;
        const screen = SCREEN_FOR[next];
        for (const [id, el] of Object.entries(dom.screens)) el.hidden = id !== screen;
        for (const el of $$('[data-show]')) el.hidden = !el.dataset.show.split(' ').includes(next);
        if (screen !== prevScreen) {
            window.scrollTo(0, 0);
            const heading = $('[tabindex="-1"]', dom.screens[screen]);
            if (heading) heading.focus({ preventScroll: true });
        }
        if (next !== 'countdown' && next !== 'flash' && next !== 'pose') session.activeSlot = run ? session.activeSlot : null;
        updateCopy();
        updateControls();
        if (screen === 'booth') {
            renderPreview();
            updateGuide();
        }
        if (screen === 'layout') {
            renderLayoutPreview();
        }
        noteActivity();
    }

    function updateCopy() {
        const tpl = currentTemplate();
        dom.boothTitle.textContent = tpl.name;
        const remaining = emptySlots().length;
        const hints = {
            ready: filledCount()
                ? `${remaining} ${remaining === 1 ? 'frame is' : 'frames are'} still open. Shoot or upload to fill them.`
                : 'Line up inside the frame, then press start. The camera takes every shot in a row.',
            countdown: 'Look into the camera and hold still.',
            flash: 'Look into the camera and hold still.',
            pose: 'Change your pose for the next frame.',
            review: 'Tap any frame to retake it, or try another finish before you print.',
        };
        if (hints[state]) dom.boothHint.textContent = hints[state];
        dom.shootLabel.textContent = filledCount() && remaining ? `Shoot ${remaining} more` : 'Start countdown';
        if (state === 'ready') {
            dom.shotCounter.textContent = `${tpl.shots} ${tpl.shots === 1 ? 'frame' : 'frames'}`;
        } else if (state === 'review') {
            dom.shotCounter.textContent = 'Review';
        }
    }

    function updateControls() {
        const live = Boolean(camera.stream);
        dom.shootBtn.disabled = !live || Boolean(run);
        dom.retakeAllBtn.disabled = !live;
        dom.finishBtn.disabled = !allFilled();
        updateSlots();
    }

    /* ------------------------------------------------------------------
     * Shooting sequence: timestamp-based countdown, flash, pose pause
     * ------------------------------------------------------------------ */
    function timedWait(ms, token, onTick) {
        return new Promise((resolve) => {
            const end = performance.now() + ms;
            let raf = 0;
            let done = false;
            const finish = (reason) => {
                if (done) return;
                done = true;
                cancelAnimationFrame(raf);
                if (token.wake === finish) token.wake = null;
                resolve(reason);
            };
            token.wake = finish;
            if (token.cancelled) return finish('cancelled');
            const frame = (now) => {
                const left = end - now;
                if (left <= 0) return finish('done');
                if (onTick) onTick(left);
                raf = requestAnimationFrame(frame);
            };
            if (onTick) onTick(ms);
            raf = requestAnimationFrame(frame);
        });
    }

    function showCount(n) {
        dom.countdownNum.textContent = String(n);
        announce(String(n));
        if (n > 1) tone(740, 0.09);
        else tone(1180, 0.18, 0.18);
        if (!dom.countdownNum.animate) return;
        const ease = 'cubic-bezier(.2,.9,.2,1)';
        if (reducedMotion.matches) {
            dom.countdownNum.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: ease });
            return;
        }
        dom.countdownNum.animate(
            [{ transform: 'scale(1.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
            { duration: 420, easing: ease }
        );
        dom.countdownRing.animate(
            [{ transform: 'scale(1.18)', opacity: 0.2 }, { transform: 'scale(1)', opacity: 1 }],
            { duration: 520, easing: 'cubic-bezier(.32,.72,0,1)' }
        );
    }

    function fireFlash() {
        if (!dom.flash.animate) return;
        const peak = reducedMotion.matches ? 0.6 : 0.9;
        const ease = 'cubic-bezier(.2,.9,.2,1)';
        dom.flash.animate(
            [
                { opacity: 0, easing: ease },
                { opacity: peak, offset: 0.2, easing: ease },
                { opacity: 0 },
            ],
            { duration: 400 }
        );
    }

    function showStill(shot) {
        dom.still.src = shot.url;
        dom.still.classList.toggle('is-mirrored', Boolean(shot.mirror));
        dom.still.classList.add('is-visible');
    }

    function hideStill() {
        dom.still.classList.remove('is-visible');
    }

    async function runSequence(indices) {
        if (run || !indices.length) return;
        unlockAudio();
        if (!camera.stream) {
            const ok = await startCamera();
            if (!ok) return;
        }
        const token = { cancelled: false, wake: null };
        run = token;
        const total = indices.length;
        const retaking = total === 1 && Boolean(session.shots[indices[0]]);
        try {
            for (let k = 0; k < total; k++) {
                const idx = indices[k];
                session.activeSlot = idx;
                dom.shotCounter.textContent = retaking ? `Retaking frame ${idx + 1}` : `Shot ${k + 1} of ${total}`;
                hideStill();
                setState('countdown');
                updateGuide();
                let last = null;
                const result = await timedWait(settings.countdown * 1000, token, (left) => {
                    const n = Math.max(1, Math.ceil(left / 1000));
                    if (n !== last) {
                        last = n;
                        showCount(n);
                    }
                });
                if (result === 'cancelled') return endRun(token, 'cancelled');

                setState('flash');
                shutterSound();
                fireFlash();
                await delay(70); // let the screen flash light the subject
                const shot = await captureFrame();
                if (token.cancelled) {
                    discardShot(shot);
                    return endRun(token, 'cancelled');
                }
                setShot(idx, shot);
                showStill(shot);

                if (k < total - 1) {
                    dom.poseMeta.textContent = `Shot ${k + 2} of ${total}`;
                    setState('pose');
                    const r = await timedWait(POSE_PAUSE_MS, token, (left) => {
                        if (left < POSE_PAUSE_MS - 900) hideStill();
                    });
                    if (r === 'cancelled') return endRun(token, 'cancelled');
                } else {
                    const r = await timedWait(650, token);
                    if (r === 'cancelled') return endRun(token, 'cancelled');
                }
            }
            return endRun(token, 'done');
        } catch (err) {
            toast(err && err.message ? err.message : 'The photo could not be taken.', 'error');
            return endRun(token, 'error');
        }
    }

    function endRun(token, reason) {
        if (run !== token) return;
        run = null;
        session.activeSlot = null;
        hideStill();
        if (reason === 'cancelled') announce('Countdown stopped');
        if (state === 'attract') return;
        setState(allFilled() ? 'review' : 'ready');
        if (reason === 'done' && allFilled()) announce('All frames taken. Review your strip.');
    }

    function cancelRun() {
        if (!run) return;
        run.cancelled = true;
        if (run.wake) run.wake('cancelled');
    }

    function startShooting() {
        const slots = emptySlots();
        if (!slots.length) {
            setState('review');
            return;
        }
        runSequence(slots);
    }

    function retakeSlot(index) {
        if (run || !Number.isInteger(index) || index < 0 || index >= session.shots.length) return;
        runSequence([index]);
    }

    function retakeAll() {
        if (run) return;
        clearShots();
        renderPreview();
        runSequence(session.shots.map((_, i) => i));
    }

    /* ------------------------------------------------------------------
     * Export, print, share
     * ------------------------------------------------------------------ */
    function invalidateOutput() {
        if (session.output) {
            URL.revokeObjectURL(session.output.url);
            if (session.output.printUrl !== session.output.url) URL.revokeObjectURL(session.output.printUrl);
        }
        session.output = null;
    }

    async function renderBlob(tpl, forPrint) {
        const doubled = forPrint && tpl.format === '2x6';
        const rotated = forPrint && tpl.format === '6x4';
        const canvas = dom.exportCanvas;
        canvas.width = doubled ? 1200 : rotated ? tpl.h : tpl.w;
        canvas.height = rotated ? tpl.w : tpl.h;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const env = makeEnv({ scale: 1, preview: false });
        if (rotated) {
            // Landscape layouts are turned so they fill a portrait 4x6 sheet.
            ctx.translate(canvas.width, 0);
            ctx.rotate(Math.PI / 2);
            renderTemplate(ctx, tpl, env);
        } else if (doubled) {
            for (const ox of [0, 600]) {
                ctx.save();
                ctx.translate(ox, 0);
                renderTemplate(ctx, tpl, env);
                ctx.restore();
            }
        } else {
            renderTemplate(ctx, tpl, env);
        }
        try {
            return await canvasToBlob(canvas, 'image/jpeg', EXPORT_QUALITY);
        } finally {
            // Release the full-size buffer between exports.
            canvas.width = 1;
            canvas.height = 1;
        }
    }

    function canShareFile(file) {
        try {
            return Boolean(navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
        } catch {
            return false;
        }
    }

    async function prepareOutput() {
        await fontsReady;
        invalidateOutput();
        const tpl = currentTemplate();
        const blob = await renderBlob(tpl, false);
        const url = URL.createObjectURL(blob);
        const name = `booth-${stamp()}-${session.template}.jpg`;
        let file = null;
        try {
            file = new File([blob], name, { type: 'image/jpeg' });
        } catch {
            file = null;
        }
        let printUrl = url;
        if (tpl.format === '2x6' || tpl.format === '6x4') printUrl = URL.createObjectURL(await renderBlob(tpl, true));
        session.output = { blob, url, file, name, printUrl };
        dom.resultImage.src = url;
        dom.printImage.src = printUrl;
        await Promise.allSettled([dom.resultImage.decode(), dom.printImage.decode()]);
        dom.shareBtn.hidden = !(file && canShareFile(file));
        const theme = currentTheme();
        const pair = tpl.format === '2x6' ? ' Prints as a pair on one 4×6 sheet.' : tpl.format === '6x4' ? ' Prints turned to fill a 4×6 sheet.' : '';
        dom.resultMeta.textContent = `${tpl.name} in ${theme.name}, ${tpl.w} × ${tpl.h} px at 300 DPI.${pair}`;
        dom.resultImage.alt = `Your ${tpl.name} photo strip in the ${theme.name} finish`;
        dom.screens.result.dataset.format = tpl.format;
    }

    async function goToResult() {
        if (!allFilled()) {
            toast('Fill every frame before you finish.');
            return;
        }
        setBusy(dom.finishBtn, true);
        try {
            await prepareOutput();
            session.exported = false;
            setState('strip');
            celebrate();
        } catch {
            toast('The strip could not be created. Try again.', 'error');
        } finally {
            setBusy(dom.finishBtn, false);
            updateControls();
        }
    }

    function markExported(message) {
        session.exported = true;
        noteActivity();
        if (message) toast(message);
    }

    function downloadOutput() {
        const out = session.output;
        if (!out) return;
        const a = document.createElement('a');
        a.href = out.url;
        a.download = out.name;
        a.rel = 'noopener';
        document.body.append(a);
        a.click();
        a.remove();
        markExported('Saved. Look for it in your downloads.');
    }

    function shareOutput() {
        const out = session.output;
        if (!out || !out.file || !canShareFile(out.file)) {
            downloadOutput();
            return;
        }
        // Called synchronously inside the click so the share sheet keeps user activation.
        navigator
            .share({ files: [out.file], title: settings.title || 'My photo strip', text: [settings.title, dateLine()].filter(Boolean).join(', ') })
            .then(() => markExported('Shared.'))
            .catch((err) => {
                if (err && err.name === 'AbortError') return;
                downloadOutput();
            });
    }

    function printOutput() {
        if (!session.output) return;
        try {
            window.print();
        } catch {
            toast('Printing is not available in this browser.', 'error');
        }
    }

    function celebrate() {
        if (typeof window.confetti !== 'function' || reducedMotion.matches) return;
        const colors = ['#D8232A', '#FFFFFF', '#C9C2FF', '#121212'];
        const base = { particleCount: 80, spread: 64, startVelocity: 44, ticks: 220, scalar: 0.9, colors, disableForReducedMotion: true };
        try {
            window.confetti({ ...base, angle: 60, origin: { x: 0.08, y: 0.75 } });
            setTimeout(() => window.confetti({ ...base, angle: 120, origin: { x: 0.92, y: 0.75 } }), 180);
        } catch {
            /* Confetti is decorative. */
        }
    }

    /* ------------------------------------------------------------------
     * Session flow
     * ------------------------------------------------------------------ */
    function beginSession() {
        unlockAudio();
        requestWakeLock();
        session.layoutFrom = 'attract';
        startCamera();
        setState('layout');
    }

    function goToLayout() {
        if (run) return;
        session.layoutFrom = 'booth';
        setState('layout');
    }

    function leaveLayout() {
        if (session.layoutFrom === 'booth') goToBooth();
        else resetToAttract();
    }

    function goToBooth() {
        buildSlots();
        startCamera();
        setState(allFilled() ? 'review' : 'ready');
    }

    function resetToAttract() {
        cancelRun();
        hideStill();
        session.shots.forEach(discardShot);
        invalidateOutput();
        session.template = DEFAULT_SESSION.template;
        session.shots = new Array(currentTemplate().shots).fill(null);
        session.activeSlot = null;
        session.uploadTarget = null;
        session.exported = false;
        setTheme(DEFAULT_SESSION.theme, { silent: true });
        setFilter(DEFAULT_SESSION.filter);
        syncRadios('template', session.template);
        buildSlots();
        dom.resultImage.removeAttribute('src');
        dom.printImage.removeAttribute('src');
        stopCamera();
        if (dom.settings.open) dom.settings.close();
        setState('attract');
        renderThumbnails();
    }

    function setTemplate(id) {
        if (!TEMPLATES[id] || run) return;
        session.template = id;
        resizeShots(TEMPLATES[id].shots);
        buildSlots();
        updateCopy();
        renderLayoutPreview();
        renderPreview();
        updateGuide();
    }

    function applyThemeVars(theme) {
        const root = document.documentElement.style;
        root.setProperty('--strip-paper', theme.paper);
        root.setProperty('--strip-ink', theme.ink);
        root.setProperty('--strip-accent', theme.accent);
        root.setProperty('--strip-accent-2', theme.accent2);
    }

    function setTheme(id, { silent = false } = {}) {
        if (!THEMES[id]) return;
        session.theme = id;
        applyThemeVars(THEMES[id]);
        syncRadios('theme-layout', id);
        syncRadios('theme-booth', id);
        invalidateOutput();
        if (silent) return;
        renderLayoutPreview();
        renderPreview();
        renderThumbnails();
    }

    function setFilter(id) {
        if (!FILTERS[id]) return;
        session.filter = id;
        const f = FILTERS[id];
        dom.video.style.filter = f.css;
        dom.stage.dataset.filter = id;
        dom.stage.style.setProperty('--fx-grain', String(f.grain ? Math.min(0.5, f.grain * 2.2) : 0));
        dom.stage.style.setProperty('--fx-vignette', String(f.vignette));
        syncRadios('filter', id);
        invalidateOutput();
        renderPreview();
    }

    function syncRadios(name, value) {
        for (const input of $$(`input[name="${name}"]`)) input.checked = input.value === value;
    }

    /* ------------------------------------------------------------------
     * Pickers
     * ------------------------------------------------------------------ */
    function buildTemplateCards() {
        const frag = document.createDocumentFragment();
        for (const id of TEMPLATE_ORDER) {
            const tpl = TEMPLATES[id];
            const label = document.createElement('label');
            label.className = 'template-card';
            label.dataset.template = id;
            label.dataset.format = tpl.format;
            label.innerHTML = `
                <input type="radio" name="template" value="${id}" class="sr-only-input">
                <span class="template-card__core">
                    <span class="template-card__thumb"><canvas aria-hidden="true"></canvas><span class="template-card__grid" aria-hidden="true">${tpl.grid}</span></span>
                    <span class="template-card__text">
                        <span class="template-card__name">${tpl.name}</span>
                        <span class="template-card__detail">${tpl.detail}</span>
                    </span>
                    <span class="template-card__check" aria-hidden="true"><svg class="icon"><use href="#i-check"/></svg></span>
                </span>`;
            frag.append(label);
        }
        dom.templateList.replaceChildren(frag);
    }

    function buildThemeChips(container, name) {
        const frag = document.createDocumentFragment();
        for (const id of THEME_ORDER) {
            const t = THEMES[id];
            const label = document.createElement('label');
            label.className = 'theme-chip';
            label.innerHTML = `
                <input type="radio" name="${name}" value="${id}" class="sr-only-input">
                <span class="theme-chip__swatch" aria-hidden="true"></span>
                <span class="theme-chip__name">${t.name.replace('&', '&amp;')}</span>`;
            const sw = $('.theme-chip__swatch', label);
            sw.style.setProperty('--sw-paper', t.paper);
            sw.style.setProperty('--sw-accent', t.accent);
            sw.style.setProperty('--sw-accent-2', t.accent2);
            sw.style.setProperty('--sw-ink', t.ink);
            frag.append(label);
        }
        container.replaceChildren(frag);
    }

    function buildFilterChips() {
        const frag = document.createDocumentFragment();
        for (const id of FILTER_ORDER) {
            const label = document.createElement('label');
            label.className = 'chip';
            label.innerHTML = `<input type="radio" name="filter" value="${id}" class="sr-only-input"><span>${FILTERS[id].name.replace('&', '&amp;')}</span>`;
            frag.append(label);
        }
        dom.filterList.replaceChildren(frag);
    }

    /* ------------------------------------------------------------------
     * Inactivity: auto-return to attract
     * ------------------------------------------------------------------ */
    let lastActivity = performance.now();

    function noteActivity() {
        lastActivity = performance.now();
        if (!dom.idleHint.hidden) dom.idleHint.hidden = true;
    }

    function checkIdle() {
        if (!IDLE_STATES.has(state) || dom.settings.open || run) {
            dom.idleHint.hidden = true;
            return;
        }
        const limit = (session.exported ? Math.min(AFTER_EXPORT_IDLE_S, settings.idle) : settings.idle) * 1000;
        const left = limit - (performance.now() - lastActivity);
        if (left <= 0) {
            dom.idleHint.hidden = true;
            resetToAttract();
            return;
        }
        const secs = Math.ceil(left / 1000);
        if (secs <= IDLE_HINT_S) {
            if (dom.idleHint.hidden) announce(`Starting over in ${secs} seconds. Tap anywhere to stay.`);
            dom.idleSeconds.textContent = String(secs);
            dom.idleHint.hidden = false;
        } else {
            dom.idleHint.hidden = true;
        }
    }

    /* ------------------------------------------------------------------
     * Wake lock and full screen (progressive enhancements)
     * ------------------------------------------------------------------ */
    let wakeLock = null;
    let wakeWanted = false;

    async function requestWakeLock() {
        wakeWanted = true;
        if (!('wakeLock' in navigator) || wakeLock || document.hidden) return;
        try {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', () => {
                wakeLock = null;
            });
        } catch {
            wakeLock = null;
        }
    }

    const fsRoot = document.documentElement;
    const fsRequest = fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen;
    const fsExit = document.exitFullscreen || document.webkitExitFullscreen;
    const fsEnabled = Boolean(fsRequest) && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled ?? false);
    const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;

    function updateFullscreenButton() {
        const on = Boolean(fsElement());
        dom.fullscreenBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Enter full screen');
        $('use', dom.fullscreenBtn).setAttribute('href', on ? '#i-minimize' : '#i-maximize');
    }

    async function toggleFullscreen() {
        try {
            if (fsElement()) await fsExit.call(document);
            else await fsRequest.call(fsRoot);
        } catch {
            toast('Full screen is not available here.');
        }
    }

    /* ------------------------------------------------------------------
     * Settings sheet
     * ------------------------------------------------------------------ */
    function updateSoundButton() {
        dom.soundBtn.setAttribute('aria-pressed', String(settings.sound));
        dom.soundBtn.setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off');
        $('use', dom.soundBtn).setAttribute('href', settings.sound ? '#i-volume' : '#i-volume-off');
    }

    function applyEventText() {
        dom.brandEvent.textContent = settings.title;
        dom.brandEvent.hidden = !settings.title;
        dom.attractEvent.textContent = settings.title;
        dom.attractEvent.hidden = !settings.title;
    }

    function populateSettings() {
        dom.setTitle.value = settings.title;
        dom.setDate.value = settings.date;
        dom.setDate.placeholder = dateLine();
        dom.setShowDate.checked = settings.showDate;
        dom.setDate.disabled = !settings.showDate;
        syncRadios('countdown', String(settings.countdown));
        dom.setMirror.checked = settings.mirror;
        dom.setSound.checked = settings.sound;
        dom.setIdle.value = String(settings.idle);
        dom.setCamera.value = settings.deviceId;
    }

    let textTimer = 0;
    function onEventTextChanged() {
        applyEventText();
        applyFooterMode();
        buildSlots();
        invalidateOutput();
        scheduleRender();
        clearTimeout(textTimer);
        textTimer = setTimeout(() => {
            renderThumbnails();
            buildAttractReel();
        }, 400);
    }

    function applyMirror() {
        dom.stage.classList.toggle('is-mirrored', settings.mirror);
    }

    /* ------------------------------------------------------------------
     * Events
     * ------------------------------------------------------------------ */
    function bindEvents() {
        dom.startBtn.addEventListener('click', beginSession);
        dom.screens.attract.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            beginSession();
        });

        dom.templateList.addEventListener('change', (e) => {
            if (e.target.name === 'template') setTemplate(e.target.value);
        });
        dom.layoutThemeList.addEventListener('change', (e) => setTheme(e.target.value));
        dom.boothThemeList.addEventListener('change', (e) => setTheme(e.target.value));
        dom.filterList.addEventListener('change', (e) => setFilter(e.target.value));
        dom.layoutContinue.addEventListener('click', () => {
            unlockAudio();
            goToBooth();
        });
        dom.layoutBack.addEventListener('click', leaveLayout);

        dom.shootBtn.addEventListener('click', () => {
            unlockAudio();
            startShooting();
        });
        dom.cancelBtn.addEventListener('click', cancelRun);
        dom.finishBtn.addEventListener('click', goToResult);
        dom.retakeAllBtn.addEventListener('click', () => {
            unlockAudio();
            retakeAll();
        });
        dom.changeLayoutBtn.addEventListener('click', goToLayout);
        dom.uploadBtn.addEventListener('click', () => openUpload(null));
        dom.cameraUpload.addEventListener('click', () => openUpload(null));
        dom.cameraRetry.addEventListener('click', () => {
            stopCamera({ keepWanted: true });
            startCamera();
        });
        dom.uploadInput.addEventListener('change', () => {
            const files = Array.from(dom.uploadInput.files || []);
            dom.uploadInput.value = '';
            handleUploads(files);
        });

        dom.reviewSlots.addEventListener('click', (e) => {
            if (state !== 'review') return;
            const replace = e.target.closest('[data-replace]');
            if (replace) {
                openUpload(Number(replace.dataset.replace));
                return;
            }
            const retake = e.target.closest('[data-retake]');
            if (retake) {
                unlockAudio();
                retakeSlot(Number(retake.dataset.retake));
            }
        });

        dom.downloadBtn.addEventListener('click', downloadOutput);
        dom.printBtn.addEventListener('click', printOutput);
        dom.shareBtn.addEventListener('click', shareOutput);
        dom.editBtn.addEventListener('click', () => {
            session.exported = false;
            startCamera();
            setState('review');
        });
        dom.doneBtn.addEventListener('click', resetToAttract);
        window.addEventListener('afterprint', () => {
            if (state === 'strip') markExported();
        });

        dom.soundBtn.addEventListener('click', () => {
            settings.sound = !settings.sound;
            saveSettings();
            updateSoundButton();
            dom.setSound.checked = settings.sound;
            if (settings.sound) {
                unlockAudio();
                tone(880, 0.08);
            }
        });

        if (fsEnabled) {
            dom.fullscreenBtn.hidden = false;
            dom.fullscreenBtn.addEventListener('click', toggleFullscreen);
            document.addEventListener('fullscreenchange', updateFullscreenButton);
            document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
        }

        dom.settingsBtn.addEventListener('click', () => {
            cancelRun();
            populateSettings();
            refreshDevices();
            if (typeof dom.settings.showModal === 'function') dom.settings.showModal();
            else dom.settings.setAttribute('open', '');
        });
        dom.settings.addEventListener('click', (e) => {
            if (e.target === dom.settings) dom.settings.close();
        });
        dom.settings.addEventListener('close', () => {
            noteActivity();
            dom.settingsBtn.focus({ preventScroll: true });
        });
        dom.setTitle.addEventListener('input', () => {
            settings.title = dom.setTitle.value.trim().slice(0, 48) || DEFAULTS.title;
            saveSettings();
            onEventTextChanged();
        });
        dom.setShowDate.addEventListener('change', () => {
            settings.showDate = dom.setShowDate.checked;
            dom.setDate.disabled = !settings.showDate;
            saveSettings();
            onEventTextChanged();
        });
        dom.setDate.addEventListener('input', () => {
            settings.date = dom.setDate.value.trim().slice(0, 40);
            saveSettings();
            onEventTextChanged();
        });
        dom.countdownOptions.addEventListener('change', (e) => {
            settings.countdown = Number(e.target.value);
            saveSettings();
        });
        dom.setMirror.addEventListener('change', () => {
            settings.mirror = dom.setMirror.checked;
            saveSettings();
            applyMirror();
        });
        dom.setSound.addEventListener('change', () => {
            settings.sound = dom.setSound.checked;
            saveSettings();
            updateSoundButton();
            if (settings.sound) unlockAudio();
        });
        dom.setIdle.addEventListener('change', () => {
            settings.idle = Number(dom.setIdle.value);
            saveSettings();
        });
        dom.setCamera.addEventListener('change', () => {
            settings.deviceId = dom.setCamera.value;
            saveSettings();
            if (camera.wanted) {
                stopCamera({ keepWanted: true });
                startCamera();
            }
        });

        if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
            navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
        }

        // Any interaction resets the inactivity timer.
        for (const type of ['pointerdown', 'keydown', 'wheel', 'input']) {
            document.addEventListener(type, noteActivity, { passive: true, capture: true });
        }
        setInterval(checkIdle, 250);

        document.addEventListener('keydown', onKeyDown);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                cancelRun();
                stopCamera({ keepWanted: true });
            } else {
                if (camera.wanted && CAMERA_STATES.has(state)) startCamera();
                if (wakeWanted) requestWakeLock();
                noteActivity();
            }
        });
        window.addEventListener('pagehide', () => stopCamera({ keepWanted: true }));
        window.addEventListener('pageshow', (e) => {
            if (e.persisted && camera.wanted && CAMERA_STATES.has(state)) startCamera();
        });

        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
            scheduleRender();
            updateGuide();
        }) : null;
        if (ro) {
            ro.observe(dom.previewFrame);
            ro.observe(dom.reviewFrame);
            ro.observe(dom.layoutFrame);
            ro.observe(dom.stage);
        } else {
            window.addEventListener('resize', () => {
                scheduleRender();
                updateGuide();
            });
        }
        dom.video.addEventListener('loadedmetadata', updateGuide);
    }

    function onKeyDown(e) {
        if (dom.settings.open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
        const target = e.target instanceof Element ? e.target : null;
        const interactive = target && target.closest('button, input, select, textarea, a[href], label');
        const key = e.key;

        if (key === 'Escape') {
            if (run) {
                e.preventDefault();
                cancelRun();
            } else if (state === 'layout') {
                e.preventDefault();
                leaveLayout();
            }
            return;
        }

        if (key === ' ' || key === 'Enter') {
            if (state === 'countdown' && run && run.wake) {
                e.preventDefault();
                run.wake('now');
                return;
            }
            if (state === 'pose' && run && run.wake) {
                e.preventDefault();
                run.wake('skip');
                return;
            }
            if (interactive) return;
            if (state === 'attract') {
                e.preventDefault();
                beginSession();
            } else if (state === 'layout') {
                e.preventDefault();
                goToBooth();
            } else if (state === 'ready' && !dom.shootBtn.disabled) {
                e.preventDefault();
                unlockAudio();
                startShooting();
            } else if (state === 'review' && allFilled()) {
                e.preventDefault();
                goToResult();
            }
            return;
        }

        if ((key === 'r' || key === 'R') && !(target && target.closest('input, select, textarea'))) {
            if (state === 'review') {
                e.preventDefault();
                const focused = target && target.closest('[data-index]');
                const idx = focused ? Number(focused.dataset.index) : session.shots.length - 1;
                unlockAudio();
                retakeSlot(idx);
            } else if (state === 'strip') {
                e.preventDefault();
                session.exported = false;
                setState('review');
            }
        }
    }

    /* ------------------------------------------------------------------
     * Boot
     * ------------------------------------------------------------------ */
    function init() {
        buildTemplateCards();
        buildThemeChips(dom.layoutThemeList, 'theme-layout');
        buildThemeChips(dom.boothThemeList, 'theme-booth');
        buildFilterChips();
        syncRadios('template', session.template);
        setTheme(session.theme, { silent: true });
        setFilter(session.filter);
        applyEventText();
        applyMirror();
        updateSoundButton();
        populateSettings();
        buildSlots();
        bindEvents();
        setState('attract');
        renderThumbnails();
        fontsReady.then(() => {
            renderThumbnails();
            scheduleRender();
            buildAttractReel();
        });
    }

    init();
})();
