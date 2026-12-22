// BMW Messages 8.34.0 tests: background settings persistence, darkness/blur mapping,
// color wheel & tile generation, bundled images, knob focus toggle, rotary routing,
// and kit patch compatibility.
// Run: node test/bg-knob-834.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');
const bg = m.bgTheme;

// === 1. EXACT TILE ORDER & DEFAULTS ===
assert.deepStrictEqual(
    bg.BG_MODES.map((x) => x.label),
    ['Default', 'Color', 'Bamboo X7', 'Interior', 'Alpine Mist', 'Open Road', 'Red Forest', 'Neon M']
);
assert.deepStrictEqual(
    bg.BG_MODE_IDS,
    ['default', 'color', 'bamboo', 'interior', 'alpine', 'road', 'redforest', 'neonm']
);
assert.strictEqual(bg.BG_DEFAULTS.mode, 'default');
assert.strictEqual(bg.BG_DEFAULTS.darkness, 59);
assert.strictEqual(bg.BG_DEFAULTS.blur, 30);
assert.ok(bg.BG_SLOT >= 9300 && bg.BG_WHEEL_SLOT < 9400, 'bg image slots stay clear of photo/avatar/media/viewer ranges');

// === 2. SETTINGS PERSISTENCE & VALIDATION ===
{
    const mem = new Map();
    const store = {
        get: (k) => mem.get(k),
        set: (k, v) => mem.set(k, v)
    };
    // Fresh launch defaults
    const def = bg.loadBgSettings(store);
    assert.deepStrictEqual(def, bg.BG_DEFAULTS);

    // Save & restore custom photo choice
    bg.saveBgSettings(store, { mode: 'bamboo', color: '#2288CC', darkness: 64, blur: 40 });
    assert.strictEqual(mem.get('bgMode'), 'bamboo');
    assert.strictEqual(mem.get('bgColor'), '#2288cc');
    assert.strictEqual(mem.get('bgDarkness'), '64');
    assert.strictEqual(mem.get('bgBlur'), '40');
    assert.deepStrictEqual(bg.loadBgSettings(store), {
        mode: 'bamboo', color: '#2288cc', darkness: 64, blur: 40, alignByPhoto: bg.defaultAlignByPhoto()
    });

    // Invalid / out-of-range values clamped or defaulted cleanly
    assert.deepStrictEqual(
        bg.normalizeBgSettings({ mode: 'invalid', color: 'nope', darkness: 150, blur: -20 }),
        { mode: 'default', color: bg.BG_DEFAULTS.color, darkness: 100, blur: 0, alignByPhoto: bg.defaultAlignByPhoto() }
    );
    assert.strictEqual(bg.normalizeHexColor('#f0a'), '#ff00aa');

    // Throwing settings store never crashes
    const broken = {
        get: () => { throw new Error('disk err'); },
        set: () => { throw new Error('disk err'); }
    };
    assert.deepStrictEqual(bg.loadBgSettings(broken), bg.BG_DEFAULTS);
    bg.saveBgSettings(broken, { mode: 'neonm', color: '#112233', darkness: 50, blur: 50 });
}

// === 3. DARKNESS & BLUR MAPPING ===
{
    assert.strictEqual(bg.darknessAlpha(0), 0);
    assert.strictEqual(bg.darknessAlpha(50), 0.5);
    assert.strictEqual(bg.darknessAlpha(78), 0.78);
    assert.strictEqual(bg.darknessAlpha(100), 1);
    assert.strictEqual(bg.darknessAlpha(-10), 0);
    assert.strictEqual(bg.darknessAlpha(140), 1);
    assert.strictEqual(bg.darknessAlphaByte(0), 0);
    assert.strictEqual(bg.darknessAlphaByte(78), 199);
    assert.strictEqual(bg.darknessAlphaByte(100), 255);

    assert.strictEqual(bg.blurRadiusForPercent(0), 0);
    assert.ok(bg.blurRadiusForPercent(25) > 0);
    assert.ok(bg.blurRadiusForPercent(62) > bg.blurRadiusForPercent(25));
    assert.ok(bg.blurRadiusForPercent(100) > bg.blurRadiusForPercent(62));
    assert.strictEqual(bg.blurRadiusForPercent(100), bg.BG_BLUR_MAX_RADIUS);
    assert.strictEqual(bg.blurRadiusForPercent(-5), 0);
    assert.strictEqual(bg.blurRadiusForPercent(200), bg.BG_BLUR_MAX_RADIUS);

    // Box blur actually softens a sharp edge and keeps alpha=255
    const w = 32, h = 16;
    const src = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const di = (y * w + x) * 4;
            const val = x < w / 2 ? 0 : 255;
            src[di] = val; src[di + 1] = val; src[di + 2] = val; src[di + 3] = 255;
        }
    }
    const sharp = bg.boxBlurRgba(src, w, h, 0);
    assert.strictEqual(sharp[(8 * w + 15) * 4], 0);
    assert.strictEqual(sharp[(8 * w + 16) * 4], 255);
    const blurred = bg.boxBlurRgba(src, w, h, 5);
    assert.ok(blurred[(8 * w + 15) * 4] > 40 && blurred[(8 * w + 15) * 4] < 180, 'edge left pixel softens');
    assert.ok(blurred[(8 * w + 16) * 4] > 80 && blurred[(8 * w + 16) * 4] < 220, 'edge right pixel softens');
    assert.strictEqual(blurred[(8 * w + 15) * 4 + 3], 255);
}

// === 4. COLOR TILE, COLOR MODE BG, COLOR WHEEL ===
{
    const tile = bg.generateColorTileRgba(64, 56, 0);
    assert.strictEqual(tile.length, 64 * 56 * 4);
    // Top-left is bright light blue, bottom-right is vivid red, NO black pixels
    const tl = [tile[0], tile[1], tile[2]];
    const brIdx = ((55 * 64) + 63) * 4;
    const br = [tile[brIdx], tile[brIdx + 1], tile[brIdx + 2]];
    assert.ok(tl[2] > tl[0] && tl[1] > 150, 'top-left should be light blue: ' + tl.join(','));
    assert.ok(br[0] > 200 && br[0] > br[2] * 2, 'bottom-right should be vibrant red: ' + br.join(','));
    let minLum = 255;
    for (let i = 0; i < tile.length; i += 4) {
        const lum = Math.max(tile[i], tile[i + 1], tile[i + 2]);
        if (lum < minLum) minLum = lum;
    }
    assert.ok(minLum > 120, 'color tile must contain NO black pixels (min max-channel=' + minLum + ')');

    // Color mode background derives from wheel color
    const blueBg = bg.generateColorModeBgRgba(32, 12, '#1e88ff');
    const redBg = bg.generateColorModeBgRgba(32, 12, '#e8263e');
    assert.ok(blueBg[2] > blueBg[0], 'blue wheel color produces blue-tinted bg');
    assert.ok(redBg[0] > redBg[2], 'red wheel color produces red-tinted bg');

    // Color wheel round-trip
    const cRight = bg.wheelColorAtPoint(60, 0, 70);
    const pt = bg.wheelPointForColor(cRight, 70);
    assert.ok(pt.x > 40 && Math.abs(pt.y) < 10, 'wheel round-trip stays on right edge');

    // Slider mapping
    const sl = { x: 400, w: 500 };
    assert.strictEqual(bg.sliderPercentAtX(350, sl), 0);
    assert.strictEqual(bg.sliderPercentAtX(400, sl), 0);
    assert.strictEqual(bg.sliderPercentAtX(650, sl), 50);
    assert.strictEqual(bg.sliderPercentAtX(900, sl), 100);
    assert.strictEqual(bg.sliderPercentAtX(999, sl), 100);

    // Settings layout fits cleanly inside 1600x600 right of 88px rail
    const L = bg.computeBgSettingsLayout(88, 1592, 79, 508);
    assert.strictEqual(L.tiles.length, 8);
    assert.ok(L.tiles[0].x >= L.cardX && L.tiles[7].x + L.tiles[7].w <= L.cardX + L.cardW);
    assert.ok(L.wheel.x >= L.cardX && L.wheel.x + L.wheel.size < L.darknessSlider.x);
    assert.ok(L.darknessSlider.x + L.darknessSlider.w <= L.cardX + L.cardW);
}

// === 5. BUNDLED WALLPAPER & TILE ASSETS ===
{
    const imgDir = path.resolve(__dirname, '../images');
    for (const pm of bg.BG_PHOTO_MODES) {
        const bgFile = path.join(imgDir, 'bg_' + pm.file + '.png.b64');
        const tileFile = path.join(imgDir, 'tile_' + pm.file + '.png.b64');
        assert.ok(fs.existsSync(bgFile), 'missing bundled wallpaper ' + bgFile);
        assert.ok(fs.existsSync(tileFile), 'missing bundled tile ' + tileFile);
        assert.ok(fs.statSync(bgFile).size < 160 * 1024, pm.file + ' bg stays compact');
        assert.ok(fs.statSync(tileFile).size < 55 * 1024, pm.file + ' tile stays compact');
    }
}

// === 6. KNOB FOCUS TOGGLE, CCU DECODER, AND ROTARY ROUTING ===
{
    assert.strictEqual(bg.toggleKnobFocus('left'), 'right');
    assert.strictEqual(bg.toggleKnobFocus('right'), 'left');
    assert.strictEqual(bg.toggleKnobFocus(undefined), 'right');

    // CCU decoder: rising edge press, wraparound delta, tilt-W back, invalid sentinel
    const e0 = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 65535, frontRotaryEncoderPushButton: 0, frontRotaryEncoderDeflection: 0 }, null);
    assert.strictEqual(e0.delta, 0);
    assert.strictEqual(e0.press, false);
    const e1 = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 1, frontRotaryEncoderPushButton: 0, frontRotaryEncoderDeflection: 0 }, e0.next);
    assert.strictEqual(e1.delta, 2, '16-bit rotary wraparound produces +2');
    const e2 = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 0, frontRotaryEncoderPushButton: 1, frontRotaryEncoderDeflection: 0 }, e1.next);
    assert.strictEqual(e2.delta, -1);
    assert.strictEqual(e2.press, true, 'button press rising edge');
    const e3 = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 0, frontRotaryEncoderPushButton: 1, frontRotaryEncoderDeflection: 0 }, e2.next);
    assert.strictEqual(e3.press, false, 'held button does not re-trigger press');
    const e4 = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 0, frontRotaryEncoderPushButton: 0, frontRotaryEncoderDeflection: 10 }, e3.next);
    assert.strictEqual(e4.tilt, 'W', 'push left maps to W (Back)');
    const eBad = bg.decodeCcuEvent({ frontRotaryEncoderOperation: 5, frontRotaryEncoderPushButton: 15, frontRotaryEncoderDeflection: 15 }, e4.next);
    assert.strictEqual(eBad.delta, 0);
    assert.strictEqual(eBad.press, false);
    assert.strictEqual(eBad.tilt, null);

    // List rotary stepping (left pane)
    assert.strictEqual(bg.stepListIndexForKnob(0, 6, 1), 1);
    assert.strictEqual(bg.stepListIndexForKnob(1, 6, 2), 3);
    assert.strictEqual(bg.stepListIndexForKnob(5, 6, 3), 5, 'clamped to end');
    assert.strictEqual(bg.stepListIndexForKnob(0, 6, -1), 0, 'clamped to start');
    assert.strictEqual(bg.stepListIndexForKnob(0, 0, 1), 0);

    // Thread rotary scrolling (right pane): CW moves toward newest (0), CCW toward older (maxScrollY)
    assert.strictEqual(bg.scrollThreadForKnob(200, 500, 1, 72), 128);
    assert.strictEqual(bg.scrollThreadForKnob(200, 500, -1, 72), 272);
    assert.strictEqual(bg.scrollThreadForKnob(30, 500, 2, 72), 0, 'clamped at newest');
    assert.strictEqual(bg.scrollThreadForKnob(480, 500, -2, 72), 500, 'clamped at oldest');
}

// === 7. SOURCE & VERSION & KIT PATCH GUARDS ===
{
    const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
    assert.strictEqual(appJson.version, '8.34.7');
    const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
    assert.ok(mainSrc.includes("knobFocus: 'left'"), 'default knob focus is left list');
    assert.ok(mainSrc.includes('bgTheme.toggleKnobFocus(state.knobFocus)'), 'knob click toggles focus');
    assert.ok(mainSrc.includes('ctx.controller.onInput'), 'controller CCU hook registered');
    assert.ok(mainSrc.includes("if (ev.tilt === 'W') { navBack(); return true; }"), 'tilt-W preserves Back');
    assert.ok(mainSrc.includes('bgTheme.M_EDGE_STOPS'), 'rail uses dark M vertical gradient');
    assert.ok(mainSrc.includes('ST.focusIndicator'), 'subtle BMW blue knob focus indicator rendered');
    assert.ok(mainSrc.includes("['Version', 'BMW Messages 8.34.7']"));
    // Glass mode header keeps full Messages title padding inside lpY = panelY + 8 without changing Default HEADER_H
    assert.strictEqual(m.HEADER_H, 100, 'Default mode HEADER_H unchanged');
    const titleMatch = mainSrc.match(/txt\('Messages',\s*lpX \+ 24,\s*panelY \+ \(hasBg \? (\d+) : 39\)/);
    assert.ok(titleMatch, 'Messages title uses separate glass vs Default vertical offset');
    const glassTitleOffset = Number(titleMatch[1]);
    assert.ok(glassTitleOffset - 8 >= 42, 'glass mode Messages baseline gives >= 42px below panel top (clears 34px title glyphs + padding)');
    const segMatch = mainSrc.match(/segY = panelY \+ \(hasBg \? (\d+) : 52\)/);
    assert.ok(segMatch, 'segmented pill uses separate glass vs Default vertical offset');
    assert.ok(Number(segMatch[1]) >= glassTitleOffset + 18, 'glass mode segmented pill clears Messages descenders and focus underline');

    const patchSrc = fs.readFileSync(path.resolve(__dirname, '../../../patches/bmw-messages-kit.patch'), 'utf8');
    assert.ok(patchSrc.includes('if (this.onCcu(v) === true) return;'), 'kit patch allows onCcu to consume events when own() is true');
}

console.log('bg-knob-834 tests pass');
