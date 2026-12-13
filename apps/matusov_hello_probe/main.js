'use strict';
/* Hello Probe v1: static screen only. Proves the tile opens and renders.
   No file reading, no network, no vehicle signals. Node 8 syntax only. */
const mgu = require('./kit/mgu');
const { Canvas } = require('./kit/canvas');

mgu.run({
    async start(ctx) {
        const log = ctx.log;
        log.info('hello probe v1 starting');
        const cv = new Canvas(1200, 520);
        cv.clear('#101418');
        cv.fillRect(0, 0, 1200, 8, '#2ea6ff');
        cv.text('HELLO PROBE v1', 600, 250, 72, '#ffffff', { font: 'bold', literal: true, align: 'center' });
        cv.text('If you can read this, rendering works.', 600, 330, 30, '#b8c4d0', { font: 'label', literal: true, align: 'center' });
        ctx.loop('MAIN', 2, async () => {
            await ctx.ui.image('MAIN_GFX', cv);
        });
        ctx.ui.onClick('BTN_OK', () => { log.info('hello probe OK pressed'); });
    },
});
