'use strict';
/* X7 Seats core logic: pure, no vehicle I/O, unit tested with mocks.
   Audit Dec 16 2026 (ChatGPT recommendations via Alex):
   - Fail-closed safety: missing/stale/invalid Park or speed signals
     reject physical movement. Absence is never permission.
   - Requested, confirmed, and unknown physical state are separate.
     Preview animation updates requested state only; it never marks a
     seat confirmed and never simulates vehicle success.
   - No BMW command mapping is verified for X7 fold/tilt, so physical
     execution is disabled (supported=false) until probe evidence lands.
   Seat values: 0 upright, 1 folded, 2 easy entry (2nd row only). */

const SEATS = ['2L', '2R', '3L', '3R'];
const STATE_NAMES = ['UPRIGHT', 'FOLDED', 'EASY ENTRY'];
const OPERATIONS = ['idle', 'pending', 'moving', 'completed', 'failed', 'unknown', 'unavailable'];
const SIGNAL_MAX_AGE_MS = 5000;
const MAX_PASSENGERS = { '2L': 0, '2R': 0, '3L': 0, '3R': 0 };
const MAX_CARGO = { '2L': 1, '2R': 1, '3L': 1, '3R': 1 };

function keyOf(s) { return '' + s['2L'] + s['2R'] + s['3L'] + s['3R']; }

/* Validate a complete requested configuration. Returns {ok, errors}. */
function validateConfig(target) {
    const errors = [];
    if (!target || typeof target !== 'object') return { ok: false, errors: ['no target configuration'] };
    SEATS.forEach(function (k) {
        const v = target[k];
        if (v !== 0 && v !== 1 && v !== 2) errors.push(k + ' invalid state ' + v);
        else if (v === 2 && (k === '3L' || k === '3R')) errors.push(k + ' easy entry not supported on 3rd row');
    });
    Object.keys(target).forEach(function (k) {
        if (SEATS.indexOf(k) < 0) errors.push('unknown seat ' + k);
    });
    return { ok: errors.length === 0, errors: errors };
}

/* Seats that must change, in fixed order. Already-correct seats are
   skipped so shortcuts never issue unnecessary commands. */
function planSteps(current, target) {
    const v = validateConfig(target);
    if (!v.ok) return { ok: false, errors: v.errors, steps: [] };
    const steps = SEATS.filter(function (k) { return current[k] !== target[k]; })
        .map(function (k) { return { seat: k, from: current[k], to: target[k] }; });
    return { ok: true, errors: [], steps: steps };
}

/* Fail-closed physical-movement gate. Every required input must be
   present, valid, and fresh; anything else rejects with a reason.
   input: {gear, gearAt, speed, speedAt, now, connected, supported,
           conflict, maxAgeMs} */
function evaluateSafety(input) {
    const reasons = [];
    const now = input && typeof input.now === 'number' ? input.now : null;
    const maxAge = input && input.maxAgeMs > 0 ? input.maxAgeMs : SIGNAL_MAX_AGE_MS;
    if (now == null) reasons.push('no clock');
    if (!input || input.connected !== true) reasons.push('vehicle not connected');
    if (!input || input.supported !== true) reasons.push('operation not verified for this vehicle');
    if (input && input.conflict) reasons.push('another seat operation is active');
    function fresh(at, label) {
        if (typeof at !== 'number' || now == null) { reasons.push(label + ' signal missing'); return false; }
        if (at > now) { reasons.push(label + ' signal timestamp invalid'); return false; }
        if (now - at > maxAge) { reasons.push(label + ' signal stale'); return false; }
        return true;
    }
    if (fresh(input && input.gearAt, 'Park')) {
        if (!input || input.gear !== 'P') reasons.push('vehicle not in Park');
    }
    if (fresh(input && input.speedAt, 'speed')) {
        const s = input && input.speed;
        if (typeof s !== 'number' || !isFinite(s) || s < 0 || s >= 250) reasons.push('speed signal invalid');
        else if (s > 0.5) reasons.push('vehicle moving');
    }
    return { allowed: reasons.length === 0, reasons: reasons };
}

/* Per-seat state model. confirmed is null until the vehicle itself
   reports a position; requested is what the user asked for (preview
   included); operation tracks the physical operation lifecycle. */
function createSeatStates() {
    const out = {};
    SEATS.forEach(function (k) {
        out[k] = {
            confirmed: null,        // null = unknown physical state
            requested: 0,
            operation: 'unavailable', // physical movement unverified
            lastUpdate: null,
            availability: 'unverified',
            error: null
        };
    });
    return out;
}

/* Preview request: updates requested state only. Confirmed physical
   state and operation lifecycle are untouched, so the UI can never
   present a preview as a confirmed seat position. */
function applyPreviewRequest(states, target) {
    const v = validateConfig(target);
    if (!v.ok) return v;
    SEATS.forEach(function (k) { states[k].requested = target[k]; });
    return { ok: true, errors: [] };
}

/* Physical operation lifecycle, driven only by a verified executor.
   executor(step) must resolve with vehicle confirmation
   {confirmed: <state>} or reject. Timeout, invalid response, and
   connection loss leave confirmed state unknown, never assumed.
   One operation at a time: a second call while busy is rejected. */
function createOperationRunner(opts) {
    const states = opts.states;
    const executor = opts.executor;
    const safety = opts.safety;           // () -> evaluateSafety result
    const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : 30000;
    const now = opts.now || Date.now;
    let busy = false;
    return {
        isBusy: function () { return busy; },
        run: function (target) {
            if (busy) return Promise.resolve({ ok: false, errors: ['operation already active'] });
            const plan = planSteps(requestedOf(states), target);
            if (!plan.ok) return Promise.resolve({ ok: false, errors: plan.errors });
            if (!plan.steps.length) return Promise.resolve({ ok: true, errors: [], steps: [], note: 'already in target state' });
            const gate = safety();
            if (!gate.allowed) {
                plan.steps.forEach(function (s) {
                    states[s.seat].operation = 'failed';
                    states[s.seat].error = gate.reasons.join('; ');
                });
                return Promise.resolve({ ok: false, errors: gate.reasons });
            }
            busy = true;
            const done = [];
            const stepOnce = function (i) {
                if (i >= plan.steps.length) {
                    busy = false;
                    return { ok: true, errors: [], steps: done };
                }
                const step = plan.steps[i];
                const st = states[step.seat];
                st.requested = step.to;
                st.operation = 'pending';
                st.error = null;
                let timer = null;
                const timeout = new Promise(function (resolve, reject) {
                    timer = setTimeout(function () { reject(new Error('vehicle confirmation timeout')); }, timeoutMs);
                });
                st.operation = 'moving';
                return Promise.race([Promise.resolve().then(function () { return executor(step); }), timeout])
                    .then(function (res) {
                        clearTimeout(timer);
                        if (!res || res.confirmed !== step.to) {
                            throw new Error('unconfirmed vehicle response');
                        }
                        st.confirmed = res.confirmed;
                        st.operation = 'completed';
                        st.lastUpdate = now();
                        done.push(step);
                        return stepOnce(i + 1);
                    })
                    .catch(function (err) {
                        clearTimeout(timer);
                        busy = false;
                        /* Uncertain outcome: physical state is unknown
                           until re-verified. Never auto-retry. */
                        st.confirmed = null;
                        st.operation = 'unknown';
                        st.error = String(err && err.message || err);
                        return { ok: false, errors: [step.seat + ': ' + st.error], steps: done };
                    });
            };
            return stepOnce(0);
        }
    };
}
function requestedOf(states) {
    const out = {};
    SEATS.forEach(function (k) { out[k] = states[k].requested; });
    return out;
}
function confirmedOf(states) {
    const out = {};
    SEATS.forEach(function (k) { out[k] = states[k].confirmed; });
    return out;
}

module.exports = {
    SEATS, STATE_NAMES, OPERATIONS, SIGNAL_MAX_AGE_MS,
    MAX_PASSENGERS, MAX_CARGO,
    keyOf, validateConfig, planSteps, evaluateSafety,
    createSeatStates, applyPreviewRequest, createOperationRunner,
    requestedOf, confirmedOf
};
