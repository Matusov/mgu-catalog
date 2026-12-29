'use strict';
/* signals-engine.js - X7 AI 0.5.0 read-only SOME/IP signal registry & decoders.
 *
 * Exact scaling/decoders adapted from AlexCluster+ (id7_cockpit_plus 0.9.84
 * app.json config.scaling & signals.js) and X7 Seats read-only status fields.
 * Strict Node 8 syntax only (no optional chaining, no object spread, no optional catch binding).
 */

var SIGNAL_ENGINE_VERSION = '0.6.12';
var SNAPSHOT_MAX_BYTES = 240 * 1024;
var RAW_FIELD_MAX_CHARS = 180;

// Exact scale constants from id7_cockpit_plus/app.json config.scaling
var SCALES = {
    rpm: { factor: 0.25, offset: 0, invalid: 65535 },
    speed: { factor: 0.015625, offset: 0, invalid: 65535 },
    accel: { factor: 0.002, offset: -65, invalid: 65535 },
    temp: { factor: 1, offset: -48, invalid: 255 },
    boost: { factor: 0.01, offset: 0, invalid: 255 },
    ambient: { factor: 0.5, offset: -40, invalid: 255 },
    cabin: { factor: 0.5, offset: -40, invalid: 255 },
    pedal: { factor: 0.025, offset: 0, invalid: 65535 },
    torque: { factor: 0.5, offset: -1023.5, invalidFrom: 4095 }
};

var SIGNAL_DEFS = [
    {
        key: 'speed',
        iface: 'de.bmw.infotainment.vehicle.Vehicle2',
        instances: ['1'],
        fields: ['statusCarSpeed2', 'highVoltageStorageInfoToExternal', 'statusVehicleMass'],
        optional: true,
        scale: 'speedVehicleCentreOfGravity * 0.015625 km/h (65535 invalid; Cockpit+ 0.9.84)'
    },
    {
        key: 'gear',
        iface: 'de.bmw.infrastructure.VehicleInformation',
        instances: ['1'],
        fields: ['statusGearboxDrive', 'DataPowerTrain2'],
        optional: true,
        scale: 'statusActualStageDrive: 1=P 2=R 3=N 4=D; statusActualGearDrive: 3..12 -> 1..10; DataPowerTrain2: 1=N 2=R 3=P 5..13=D'
    },
    {
        key: 'gps',
        iface: 'de.bmw.infotainment.navigation.positioning.Positioning',
        instances: ['Main_Instance'],
        fields: ['currentLocation'],
        optional: true,
        scale: 'Positioning lat/lon divided by 10^k to fit +/-90,+/-180'
    },
    {
        key: 'gpsCan',
        iface: 'de.bmw.infotainment.GPSData',
        instances: ['1'],
        fields: ['GPSPositionCAN'],
        optional: true,
        scale: 'GPSData CAN: (0.001*raw - 2147483.648)/3600; >=4294967293 or 2147483647 invalid',
        snapshotGroup: 'gps'
    },
    {
        key: 'cds',
        iface: 'de.bmw.infotainment.vehicle.CDS',
        instances: ['1'],
        fields: ['statusEngineSpeed2', 'statusEngineTemperature', 'statusBattery2'],
        optional: true,
        scale: 'RPM * 0.25 (65535 inv); temp - 48 C (255 inv); 12V SoC 0..100%'
    },
    {
        key: 'cds2',
        iface: 'de.bmw.infotainment.vehicle.CDS2',
        instances: ['1'],
        fields: ['statusLongitudinalAccelerationMassCenter', 'statusLateralAccelerationMassCenter', 'statusInjectionVolume'],
        optional: true,
        scale: 'accel (raw*0.002-65)/9.80665 g (65535 inv); oilTemperature - 48 C'
    },
    {
        key: 'vsm',
        iface: 'de.bmw.chassis.VehicleStabilizationManagement',
        instances: ['1'],
        fields: ['StabilizationManagement'],
        optional: true,
        scale: 'statusBrakingDriver / qualifierFunctionABS / statusUnitRunDSC flags'
    },
    {
        key: 'pedal',
        iface: 'de.bmw.powertrain.AcceleratorPedal',
        instances: ['1'],
        fields: ['AngleAcceleratorPedal'],
        optional: true,
        scale: 'actualValueAngleAcceleratorPedal * 0.025 % (65535 inv)'
    },
    {
        key: 'fes',
        iface: 'de.bmw.infotainment.drivingexcitement.FES',
        instances: ['1'],
        fields: ['statusFESVehicleDynamicSwitchHMI', 'statusSwitchDriveDynamicSport2', 'statusActualValueTorque2'],
        optional: true,
        scale: 'drive mode enum; boost * 0.01 bar (255 inv); torque * 0.5 - 1023.5 Nm (>=4095 inv)'
    },
    {
        key: 'vehicleCondition',
        iface: 'de.bmw.infrastructure.VehicleCondition',
        instances: ['1'],
        fields: ['VehicleCondition', 'vehicleConditionNoCrc'],
        optional: true,
        scale: 'statusConditionVehicle: 1..3 parked/asleep, 5 wohnen, 7..12 active/driving'
    },
    {
        key: 'guidance',
        iface: 'de.bmw.infotainment.navigation.guiding.Guidance',
        instances: ['Main_Instance'],
        fields: ['guidanceState', 'guidingProvider', 'conclusiveDart', 'currentLaneGuiding', 'nextIntersection', 'finalDestinationInfo', 'nextDestinationInfo'],
        optional: true,
        scale: 'raw/state summary (Cockpit+ Guidance)'
    },
    {
        key: 'projectedGuiding',
        iface: 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding',
        instances: ['Main_Instance'],
        fields: ['currentLaneGuiding', 'waypoints'],
        optional: true,
        scale: 'raw/projected nav state'
    },
    {
        key: 'carplay',
        iface: 'de.bmw.infotainment.a4a.carplay.CarPlayManager',
        instances: ['CarPlayManagerInst1'],
        fields: ['projectedGuidanceActive'],
        optional: true,
        scale: 'boolean/enum projected guidance state'
    },
    {
        key: 'mdrive',
        iface: 'de.bmw.infotainment.misc.MDrive',
        instances: ['1'],
        fields: ['dataDisplayGearbox'],
        optional: true,
        scale: '1=S, 2=M, else D'
    },
    {
        key: 'basicDataSet',
        iface: 'de.bmw.infrastructure.analytics.BasicDataSet',
        instances: ['1'],
        fields: ['basicDataSet'],
        optional: true,
        scale: 'valueTemperatureTransmissionOil - 48 C (255 inv); xDrive front %'
    },
    {
        key: 'envInfo',
        iface: 'de.bmw.infrastructure.EnvironmentalInformation',
        instances: ['1'],
        fields: ['ExteriorTemperature', 'UnitBN2020'],
        optional: true,
        scale: 'temperatureExterior * 0.5 - 40 C (255 inv)'
    },
    {
        key: 'kombi',
        iface: 'de.bmw.infotainment.KombiIF',
        instances: ['1'],
        fields: [
            'statusRangeTankStatus', 'displayRangeElectricVehicle',
            'statusBordcomputerAverage', 'statusBordcomputerTravelData',
            'statusBordcomputerElectricData', 'statusConsumptionAverageElectricVehicle',
            'statusKombiSelection', 'statusDisplayElectricalPowerDistribution',
            'statusShowTimeDate', 'timeDateUTC'
        ],
        optional: true,
        scale: 'Cockpit+ KombiIF: range km, mileageKilometre, wayPassed km, avg consumption * 0.1'
    },
    {
        key: 'resetLogic3',
        iface: 'de.bmw.infotainment.resetlogic.ResetLogic3',
        instances: ['1'],
        fields: ['bcDataAll'],
        optional: true,
        scale: 'raw trip computer summary'
    },
    {
        key: 'call',
        iface: 'de.bmw.infotainment.connectivity.telephony.ConnectivityAggregator',
        instances: ['1'],
        fields: ['aggregatedCallState'],
        optional: true,
        scale: '0=idle 1=incoming 2=active 3=dialing 4=held'
    },
    {
        key: 'hmiMedia',
        iface: 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState',
        instances: ['HMI_CID', 'HMI_FoMo_Left', 'HMI_FoMo_Right'],
        fields: ['playerMetadata', 'mainMenuMetadata', 'trackProgress', 'coverArt'],
        optional: true,
        scale: 'media title/artist/state metadata (coverArt bytes omitted)'
    },
    {
        key: 'mediaPlayer',
        iface: 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer',
        instances: ['CarPlayMedia', 'BluetoothMedia', 'USBMedia'],
        fields: ['currentItemMetadata', 'currentItemTime', 'playerState'],
        optional: true,
        scale: 'media title/artist/playerState'
    },
    {
        key: 'light',
        iface: 'de.bmw.body.Light',
        instances: ['1'],
        fields: ['IndicatorSteeringColumn', 'IndicatorSteeringColumnComplete', 'StatusFunctionsIndicators'],
        optional: true,
        scale: 'raw/indicator state'
    },
    {
        key: 'tpms',
        iface: 'de.bmw.infotainment.vehicle.TPMS',
        instances: ['1'],
        fields: ['statusTyreTemperature', 'statusTyrePressure', 'statusTargetTyrePressure'],
        optional: true,
        scale: 'Cockpit+ TPMS: raw*0.1 (bar 0.5..6.5 / psi 7..65 / kPa 65..600); temp raw-40 C'
    },
    {
        key: 'climate2',
        iface: 'de.bmw.infotainment.climate.Climate2',
        instances: ['1'],
        fields: ['statusTemperatureInside', 'statusACFront', 'statusACFrontFunctions', 'statusAirConditionDRStatus', 'statusActualValuePowerACCompressor'],
        optional: true,
        scale: 'temperatureInside * 0.1 + 6.0 C (0..250; Cockpit+ decodeCabinTemp)'
    },
    {
        key: 'climateMaster',
        iface: 'de.bmw.infotainment.climate.climatemaster.ClimateMaster',
        instances: ['1'],
        fields: ['statusClimateSystemOn', 'statusAirCondAC', 'statusAirCondMaxAC', 'statusTemperature'],
        optional: true,
        scale: 'targetTemperature C (14..34); AC/on booleans'
    },
    {
        key: 'gapAhead',
        iface: 'de.bmw.dass.GapVehicleAhead',
        instances: ['1'],
        fields: ['GapVehicleDrivingAhead', 'DataFrontVehicle', 'DataFrontVehicleExtended'],
        optional: true,
        scale: 'frontVehicleGapX * 0.0625 m (0 < raw < 4090)'
    },
    {
        key: 'seatProxy',
        iface: 'com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl',
        instances: ['Inst1'],
        fields: ['seatProxySeatOperationStatus'],
        optional: true,
        scale: 'raw read-only seat proxy status (no write methods)'
    },
    {
        key: 'seatMassage',
        iface: 'de.bmw.infotainment.misc.ComfortFunctionIuK',
        instances: ['1'],
        fields: ['statusSeatMassageRL', 'statusSeatMassageRR'],
        optional: true,
        scale: 'raw read-only rear seat massage status (no seatAdjustment write fields)'
    }
];

function cleanText(s) {
    return String(s == null ? '' : s)
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[^\x20-\x7e\xa1-\xff\n]/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

function toFiniteNumber(x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    if (typeof x === 'string' && x.trim() !== '') {
        var n = Number(x);
        return isFinite(n) ? n : null;
    }
    return null;
}

function scaleValue(scaleDef, raw) {
    if (!scaleDef) return null;
    var n = toFiniteNumber(raw);
    if (n === null) return null;
    if (scaleDef.invalid !== undefined && n === scaleDef.invalid) return null;
    if (scaleDef.invalidFrom !== undefined && n >= scaleDef.invalidFrom) return null;
    var v = n * (scaleDef.factor || 1) + (scaleDef.offset || 0);
    return isFinite(v) ? v : null;
}

function round1(n) {
    return (typeof n === 'number' && isFinite(n)) ? Math.round(n * 10) / 10 : null;
}

function round2(n) {
    return (typeof n === 'number' && isFinite(n)) ? Math.round(n * 100) / 100 : null;
}

function rawSummary(v, maxLen) {
    var limit = maxLen || RAW_FIELD_MAX_CHARS;
    if (v === undefined || v === null) return '';
    try {
        var s = typeof v === 'string' ? v : JSON.stringify(v, function (k, val) {
            if (/coverArt|imageData|jpeg|png/i.test(k) && val && (typeof val === 'string' || Array.isArray(val) || (val.type === 'Buffer'))) {
                return '[omitted media bytes]';
            }
            return val;
        });
        var c = cleanText(s);
        return c.length <= limit ? c : c.slice(0, limit - 3) + '...';
    } catch (e) {
        return cleanText(String(v)).slice(0, limit);
    }
}

function findNumericByKeys(v, keyRegex, depth) {
    if (v == null || depth > 4) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'object') {
        var keys = Object.keys(v);
        for (var i = 0; i < keys.length; i++) {
            if (keyRegex.test(keys[i])) {
                var n = toFiniteNumber(v[keys[i]]);
                if (n !== null) return n;
                if (v[keys[i]] && typeof v[keys[i]] === 'object') {
                    var nested = findNumericByKeys(v[keys[i]], keyRegex, depth + 1);
                    if (nested !== null) return nested;
                }
            }
        }
        for (var j = 0; j < keys.length; j++) {
            if (v[keys[j]] && typeof v[keys[j]] === 'object') {
                var n2 = findNumericByKeys(v[keys[j]], keyRegex, depth + 1);
                if (n2 !== null) return n2;
            }
        }
    }
    return null;
}

function collectEntries(v, key, out) {
    var acc = out || [];
    if (!v || typeof v !== 'object') return acc;
    if (Object.prototype.hasOwnProperty.call(v, key)) {
        acc.push(v);
        return acc;
    }
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
        collectEntries(v[keys[i]], key, acc);
    }
    return acc;
}

function firstEntryVal(v, key) {
    var found = collectEntries(v, key, []);
    return found.length > 0 ? found[0][key] : undefined;
}

// --- Known Cockpit+ 0.9.84 Decoders ---

// FIX 0.4.0: Vehicle2.statusCarSpeed2 uses scale 0.015625 km/h (was unscaled 1:1 in 0.3.0)
function decodeSpeed(v) {
    if (v == null) return null;
    var raw = null;
    if (typeof v === 'object' && 'speedVehicleCentreOfGravity' in v) {
        raw = toFiniteNumber(v.speedVehicleCentreOfGravity);
    } else if (typeof v === 'number') {
        raw = isFinite(v) ? v : null;
    } else {
        raw = findNumericByKeys(v, /speed/i, 0);
    }
    if (raw === null || raw === 65535 || raw < 0) return null;
    var kmh = raw * SCALES.speed.factor;
    if (!isFinite(kmh) || kmh < 0 || kmh > 350) return null;
    return round1(kmh);
}

function decodeRpm(v) {
    var raw = (v && typeof v === 'object') ? v.actualValueRPMEngineCrankshaft : v;
    var val = scaleValue(SCALES.rpm, raw);
    if (val === null || val < 0 || val > 12000) return null;
    return Math.round(val);
}

function decodeEngineTemp(v) {
    if (!v || typeof v !== 'object') return { coolantC: null, oilC: null };
    var cool = scaleValue(SCALES.temp, v.temperatureEngineDrive);
    var oil = scaleValue(SCALES.temp, v.temperatureEngineOilDrive);
    return {
        coolantC: (cool !== null && cool >= -45 && cool <= 180) ? Math.round(cool) : null,
        oilC: (oil !== null && oil >= -45 && oil <= 200) ? Math.round(oil) : null
    };
}

function decodeStatusBattery2(v) {
    var raw = (v && typeof v === 'object') ? v.conditionBatteryChargingCondition : v;
    var n = toFiniteNumber(raw);
    if (n === null || n < 0 || n > 100) return null;
    return Math.round(n);
}

function decodeAccelG(v, fieldName) {
    var raw = (v && typeof v === 'object') ? v[fieldName] : v;
    var mps2 = scaleValue(SCALES.accel, raw);
    if (mps2 === null) return null;
    var g = mps2 / 9.80665;
    return (isFinite(g) && Math.abs(g) <= 5) ? round2(g) : null;
}

function decodePedal(v) {
    var raw = (v && typeof v === 'object') ? v.actualValueAngleAcceleratorPedal : v;
    var p = scaleValue(SCALES.pedal, raw);
    if (p === null || p < -2 || p > 102) return null;
    return round1(Math.max(0, Math.min(100, p)));
}

function decodeTorque(v) {
    var raw = (v && typeof v === 'object') ? v.actualValueTorqueCrankshaft : v;
    var nm = scaleValue(SCALES.torque, raw);
    if (nm === null || nm < -1100 || nm > 1500) return null;
    return round1(nm);
}

function decodeBoost(v) {
    var raw = (v && typeof v === 'object') ? v.displayBoostPressure : v;
    var bar = scaleValue(SCALES.boost, raw);
    if (bar === null || bar < 0 || bar > 3.5) return null;
    return round2(bar);
}

function decodeDriveMode(v) {
    var raw = (v && typeof v === 'object') ? v.actualValueModeDrivingExperience : v;
    if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) raw = Number(raw.trim());
    if (typeof raw === 'number') {
        if (raw >= 1 && raw <= 3) return 'sport';
        if (raw >= 7 && raw <= 9) return 'eco';
        if ((raw >= 4 && raw <= 6) || raw === 10) return 'comfort';
        return null;
    }
    if (typeof raw !== 'string') return null;
    var u = raw.trim().toUpperCase();
    if (u.indexOf('SPORT') === 0) return 'sport';
    if (u.indexOf('ECO') === 0) return 'eco';
    if (u.indexOf('COMFORT') === 0 || u.indexOf('ADAPTIVE') === 0) return 'comfort';
    return null;
}

function decodeGear(v, depth) {
    var d = depth || 0;
    if (v == null || d > 4) return null;
    if (typeof v === 'object') {
        if ('statusActualStageDrive' in v) {
            var x = v.statusActualStageDrive;
            var st = { 1: 'P', 2: 'R', 3: 'N', 4: 'D', P: 'P', R: 'R', N: 'N', D: 'D' }[x];
            if (st) return st;
        }
        if ('statusGearSelectionDrive' in v) {
            var gs = v.statusGearSelectionDrive;
            var n = typeof gs === 'number' ? gs : { N: 1, R: 2, P: 3, NP: 4 }[gs];
            if (n === undefined && /^_\d$/.test(String(gs))) n = 4 + Number(String(gs).slice(1));
            if (n === 1) return 'N';
            if (n === 2) return 'R';
            if (n === 3) return 'P';
            if (n >= 5 && n <= 13) return 'D';
            return null;
        }
        var keys = Object.keys(v);
        for (var i = 0; i < keys.length; i++) {
            var g = decodeGear(v[keys[i]], d + 1);
            if (g) return g;
        }
        return null;
    }
    if (typeof v === 'string') {
        var t = v.trim().toUpperCase();
        if (/^[PRND]$/.test(t)) return t;
        if (/^(PARK|PARKING|PARKED)$/.test(t)) return 'P';
        if (t === 'REVERSE') return 'R';
        if (t === 'NEUTRAL') return 'N';
        if (t === 'DRIVE' || t === 'DRIVING') return 'D';
    }
    return null;
}

function decodeActualGearNum(v) {
    if (!v || typeof v !== 'object') return null;
    var x = v.statusActualGearDrive;
    if (typeof x === 'number') {
        if (x >= 3 && x <= 12) return x - 2;
        if (x === 1) return -1;
        if (x === 2) return 0;
        return null;
    }
    var map = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
    return map[x] !== undefined ? map[x] : null;
}

function decodeMDriveProgram(v) {
    if (!v || typeof v !== 'object') return null;
    var x = v.displayProgramGearbox;
    if (x === 'S_MINUS_PROGRAMM' || x === 1) return 'S';
    if (x === 'M_MINUS_PROGRAMM' || x === 2) return 'M';
    if (x === 0 || x === 'D' || x === 'NORMAL') return 'D';
    return null;
}

function decodeAmbientTemp(v) {
    var raw = (v && typeof v === 'object') ? v.temperatureExterior : v;
    var c = scaleValue(SCALES.ambient, raw);
    if (c === null || c < -45 || c > 75) return null;
    return round1(c);
}

// Cockpit+ decodeCabinTemp: raw * 0.1 + 6.0 C (0..250, 255 invalid)
function decodeCabinTemp(v) {
    var raw = (v && typeof v === 'object') ? v.temperatureInside : v;
    var n = toFiniteNumber(raw);
    if (n === null || n < 0 || n >= 251) return null;
    var tempC = round1(n * 0.1 + 6.0);
    return (tempC !== null && tempC >= 6.0 && tempC <= 31.0) ? tempC : null;
}

function decodeBasicDataSet(v) {
    if (!v || typeof v !== 'object') return { gearboxOilC: null, xdriveFrontPct: null };
    var rawGbx = toFiniteNumber(v.valueTemperatureTransmissionOil);
    var gbxC = (rawGbx !== null && rawGbx !== 255) ? (rawGbx - 48) : null;
    if (gbxC !== null && (gbxC < -40 || gbxC > 180)) gbxC = null;
    var xf = toFiniteNumber(v.valueDistributionLongitudinalTorqueRearAxisFrontAxis);
    if (xf !== null && (xf < 0 || xf > 100)) xf = null;
    return { gearboxOilC: gbxC, xdriveFrontPct: xf };
}

function decodeVehicleCondition(v) {
    var CONDITIONS = {
        PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3,
        WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8,
        FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12
    };
    var LABELS = {
        1: 'PARKEN_BN_NIO', 2: 'PARKEN_BN_IO', 3: 'STANDBY_NO_CUST',
        5: 'WOHNEN', 7: 'DIAG_IGN_ON', 8: 'STARTING',
        10: 'DRIVING', 12: 'SHUTTING_DOWN'
    };
    var raw = (v && typeof v === 'object') ? v.statusConditionVehicle : v;
    var code = typeof raw === 'number' ? raw : CONDITIONS[raw];
    if (typeof code !== 'number' || !isFinite(code) || code < 1 || code > 12) {
        return { code: null, label: null, parked: null };
    }
    return {
        code: code,
        label: LABELS[code] || ('STATE_' + code),
        parked: code <= 3
    };
}

function parseCoordinates(v) {
    var seen = [];
    var queue = [v];
    var scaled = function (x, max) {
        if (x === null) return null;
        var divs = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000];
        for (var i = 0; i < divs.length; i++) {
            var y = x / divs[i];
            if (Math.abs(y) <= max) return y;
        }
        return null;
    };
    while (queue.length && seen.length < 16) {
        var o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        var lat = scaled(toFiniteNumber(o.latitude !== undefined ? o.latitude : (o.lat !== undefined ? o.lat : o.latitudeDeg)), 90);
        var lon = scaled(toFiniteNumber(o.longitude !== undefined ? o.longitude : (o.lon !== undefined ? o.lon : (o.lng !== undefined ? o.lng : o.longitudeDeg))), 180);
        if (lat !== null && lon !== null && !(lat === 0 && lon === 0)) return { lat: lat, lon: lon };
        var ks = Object.keys(o);
        for (var k = 0; k < ks.length; k++) {
            if (o[ks[k]] && typeof o[ks[k]] === 'object') queue.push(o[ks[k]]);
        }
    }
    return null;
}

function parseHeadingDeg(v) {
    var seen = [];
    var queue = [v];
    var keys = ['heading', 'headingDeg', 'bearing', 'course', 'direction'];
    while (queue.length && seen.length < 16) {
        var o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        for (var i = 0; i < keys.length; i++) {
            var h = toFiniteNumber(o[keys[i]]);
            if (h !== null && h >= 0 && h <= 360) return h % 360;
        }
        var ks = Object.keys(o);
        for (var k = 0; k < ks.length; k++) {
            if (o[ks[k]] && typeof o[ks[k]] === 'object') queue.push(o[ks[k]]);
        }
    }
    return null;
}

function parseStreetName(v) {
    var seen = [];
    var queue = [v];
    var keys = ['street', 'streetName', 'currentStreet', 'road', 'roadName', 'currentRoad', 'streetname'];
    while (queue.length && seen.length < 16) {
        var o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        for (var i = 0; i < keys.length; i++) {
            var raw = o[keys[i]];
            if (typeof raw !== 'string') continue;
            var s = cleanText(raw);
            if (!s || s === '--' || s === '-' || s === '0' || s.length < 2) continue;
            return s.slice(0, 80);
        }
        var ks = Object.keys(o);
        for (var k = 0; k < ks.length; k++) {
            if (o[ks[k]] && typeof o[ks[k]] === 'object') queue.push(o[ks[k]]);
        }
    }
    return '';
}

function parseGpsCanFix(v) {
    if (!v || typeof v !== 'object') return null;
    var la = toFiniteNumber(v.statusGPSLatitudeCAN);
    var lo = toFiniteNumber(v.statusGPSLongitudeCAN);
    if (la === null || lo === null) return null;
    if (la >= 4294967293 || lo >= 4294967293 || la === 2147483647 || lo === 2147483647) return null;
    var lat = (0.001 * la - 2147483.648) / 3600;
    var lon = (0.001 * lo - 2147483.648) / 3600;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
    return { lat: lat, lon: lon };
}

function decodeGps(posRaw, canRaw) {
    var fix = posRaw != null ? parseCoordinates(posRaw) : null;
    var headingDeg = posRaw != null ? parseHeadingDeg(posRaw) : null;
    var street = posRaw != null ? parseStreetName(posRaw) : '';
    if (fix) {
        return {
            lat: Number(fix.lat.toFixed(6)),
            lon: Number(fix.lon.toFixed(6)),
            headingDeg: headingDeg !== null ? Number(headingDeg.toFixed(1)) : null,
            street: street || null,
            source: 'positioning'
        };
    }
    var canFix = canRaw != null ? parseGpsCanFix(canRaw) : null;
    if (canFix) {
        return {
            lat: Number(canFix.lat.toFixed(6)),
            lon: Number(canFix.lon.toFixed(6)),
            headingDeg: null,
            street: street || null,
            source: 'gpsCan'
        };
    }
    if (headingDeg !== null || street) {
        return {
            lat: null,
            lon: null,
            headingDeg: headingDeg !== null ? Number(headingDeg.toFixed(1)) : null,
            street: street || null,
            source: 'positioning'
        };
    }
    return null;
}

function decodeTpmsPressureBar(raw) {
    var n = toFiniteNumber(raw);
    if (n === null || n <= 0 || n >= 65532) return null;
    var v = n * 0.1;
    if (v >= 0.5 && v <= 6.5) return { bar: round2(v), unitHint: 'bar' };
    if (v >= 7.0 && v < 65.0) return { bar: round2(v / 14.5038), psi: round1(v), unitHint: 'psi' };
    if (v >= 65.0 && v <= 600.0) return { bar: round2(v / 100), unitHint: 'kpa' };
    return null;
}

function decodeTpmsTempC(raw, isF) {
    var n = toFiniteNumber(raw);
    if (n === null || n >= 65532) return null;
    var v = n - 40;
    var c = isF ? ((v - 32) * 5 / 9) : v;
    if (!isFinite(c) || c < -45 || c > 160) return null;
    return Math.round(c);
}

function decodeTpms(pressObj, tempObj, targetObj) {
    var out = {};
    var map = [
        ['FL', 'actualValuePressureTyreFLH', 'actualValueTemperatureTyreFLH', 'targetPressureTyreFLH'],
        ['FR', 'actualValuePressureTyreFRH', 'actualValueTemperatureTyreFRH', 'targetPressureTyreFRH'],
        ['RL', 'actualValuePressureTyreRLH', 'actualValueTemperatureTyreRLH', 'targetPressureTyreRLH'],
        ['RR', 'actualValuePressureTyreRRH', 'actualValueTemperatureTyreRRH', 'targetPressureTyreRRH']
    ];
    var psiSeen = false;
    var i;
    for (i = 0; i < map.length; i++) {
        var corner = map[i][0];
        var pf = map[i][1];
        var tf = map[i][2];
        var tgf = map[i][3];
        var pRes = (pressObj && typeof pressObj === 'object') ? decodeTpmsPressureBar(pressObj[pf]) : null;
        var tRes = (targetObj && typeof targetObj === 'object') ? decodeTpmsPressureBar(targetObj[tgf]) : null;
        if (pRes && pRes.unitHint === 'psi') psiSeen = true;
        if (tRes && tRes.unitHint === 'psi') psiSeen = true;
        out[corner] = {
            pressureBar: pRes ? pRes.bar : null,
            pressurePsi: pRes ? (pRes.psi !== undefined ? pRes.psi : round1(pRes.bar * 14.5038)) : null,
            targetBar: tRes ? tRes.bar : null,
            tempC: null,
            _rawTemp: (tempObj && typeof tempObj === 'object') ? tempObj[tf] : undefined
        };
    }
    for (i = 0; i < map.length; i++) {
        var c = map[i][0];
        out[c].tempC = decodeTpmsTempC(out[c]._rawTemp, psiSeen);
        delete out[c]._rawTemp;
    }
    return out;
}

function bcToL100(rawVal, unitVal) {
    if (typeof rawVal !== 'number' || !isFinite(rawVal) || rawVal <= 0 || rawVal >= 6553) return null;
    if (unitVal === 7) return null;
    if (unitVal === 3) return 235.214583 / rawVal;
    if (unitVal === 2) return 282.480936 / rawVal;
    if (unitVal === 4) return 100 / rawVal;
    var u = String(unitVal || '').toUpperCase();
    if (/UNGUELTIG|UNBEFUELLT|INVALID/.test(u)) return null;
    if (/MPG_?_?US/.test(u)) return 235.214583 / rawVal;
    if (/MPG_?_?UK/.test(u)) return 282.480936 / rawVal;
    if (/KM_?_?S_?_?L/.test(u)) return 100 / rawVal;
    return rawVal;
}

function decodeKombiRange(v) {
    if (!v || typeof v !== 'object') return { rangeKm: null, odoKm: null, fuelLevelRaw: null };
    var r = toFiniteNumber(v.range);
    var m = toFiniteNumber(v.mileageKilometre);
    var fl = toFiniteNumber(v.fluidLevelFuelTank);
    return {
        rangeKm: (r !== null && r >= 0 && r < 4095) ? r : null,
        odoKm: (m !== null && m >= 0 && m < 16777215) ? m : null,
        /* Raw tank sensor value; unit unverified (not % or gallons). */
        fuelLevelRaw: (fl !== null && fl >= 0 && fl < 1000) ? fl : null
    };
}

function decodeKombiTravel(v) {
    if (!v || typeof v !== 'object') return { tripDistKm: null, tripMinutes: null };
    var w = toFiniteNumber(v.wayPassed);
    var h = toFiniteNumber(v.rideDurationHours);
    var mn = toFiniteNumber(v.rideDurationMinutes);
    return {
        tripDistKm: (w !== null && w >= 0 && w < 65535) ? w : null,
        tripMinutes: (h !== null && h >= 0 && h < 4095 && mn !== null && mn >= 0 && mn < 60) ? (h * 60 + mn) : null
    };
}

function decodeKombiAvg(v) {
    if (!v || typeof v !== 'object') return { avgFuelL100: null, avgSpeedKmh: null };
    var c1 = toFiniteNumber(v.consumptionAverage1BC1);
    var c2 = toFiniteNumber(v.consumptionAverage2BC2);
    var rawAvg = (c1 !== null && c1 > 0 && c1 < 4095) ? c1 : ((c2 !== null && c2 > 0 && c2 < 4095) ? c2 : null);
    var l100 = rawAvg !== null ? bcToL100(rawAvg * 0.1, v.statusUnitOfMeasurementConsumptionBC) : null;
    var spdRaw = toFiniteNumber(v.speedAverage1BC1);
    var isMph = /MPH/i.test(String(v.statusUnitOfMeasurementSpeedBC || ''));
    var avgSpd = (spdRaw !== null && spdRaw >= 0 && spdRaw < 4095) ? round1((spdRaw * 0.1) * (isMph ? 1.609344 : 1)) : null;
    return {
        avgFuelL100: l100 !== null ? round1(l100) : null,
        avgSpeedKmh: avgSpd
    };
}

function decodeCallState(v) {
    if (v === undefined || v === null) return null;
    if (typeof v === 'object') {
        var inner = v.aggregatedCallState !== undefined ? v.aggregatedCallState
            : (v.callState !== undefined ? v.callState
                : (v.value !== undefined ? v.value : v.state));
        if (inner !== undefined && inner !== v) return decodeCallState(inner);
        return null;
    }
    var LABELS = { 0: 'Idle', 1: 'Incoming', 2: 'Active', 3: 'Dialing', 4: 'Held' };
    if (typeof v === 'number' && isFinite(v)) {
        var n = Math.round(v);
        var code = (n >= 1 && n <= 4) ? n : 0;
        return { code: code, label: LABELS[code] };
    }
    var s = String(v).trim().toUpperCase();
    if (!s) return null;
    if (/^[+-]?\d+$/.test(s)) {
        var num = Number(s);
        var c2 = (num >= 1 && num <= 4) ? num : 0;
        return { code: c2, label: LABELS[c2] };
    }
    if (/INACTIVE|NO_ACTIVE|NOT_ACTIVE|DISCONNECT|TERMINAT|ENDED|IDLE|NONE|OFF|UNKNOWN|INVALID/.test(s)) {
        return { code: 0, label: 'Idle' };
    }
    if (/HELD|HOLD/.test(s)) return { code: 4, label: 'Held' };
    if (/INCOMING|RING|ALERT/.test(s)) return { code: 1, label: 'Incoming' };
    if (/DIAL|OUTGOING|CALLING/.test(s)) return { code: 3, label: 'Dialing' };
    if (/ACTIVE|CONNECT|TALK/.test(s)) return { code: 2, label: 'Active' };
    return null;
}

function decodeHvacSetpoints(masterRaw) {
    var out = { systemOn: null, acOn: null, maxAc: null, driverC: null, passengerC: null };
    if (!masterRaw || typeof masterRaw !== 'object') return out;
    var onObj = masterRaw.statusClimateSystemOn;
    if (onObj) {
        var onEntries = collectEntries(onObj, 'airConditioningOn', []);
        if (onEntries.length) out.systemOn = onEntries.some(function (e) { return e.airConditioningOn === true; });
    }
    var acObj = masterRaw.statusAirCondAC;
    if (acObj) {
        var acEntries = collectEntries(acObj, 'acButton', []);
        if (acEntries.length) out.acOn = acEntries.some(function (e) { return e.acButton === true; });
    }
    var maxObj = masterRaw.statusAirCondMaxAC;
    if (maxObj) {
        var mEntries = collectEntries(maxObj, 'maxAirConditioning', []);
        if (mEntries.length) out.maxAc = mEntries.some(function (e) { return e.maxAirConditioning === true; });
    }
    var tObj = masterRaw.statusTemperature;
    if (tObj) {
        var tEntries = collectEntries(tObj, 'targetTemperature', []);
        for (var i = 0; i < tEntries.length; i++) {
            var z = String(tEntries[i].operationZone || '');
            var tv = toFiniteNumber(tEntries[i].targetTemperature);
            if (tv === null || tv < 14 || tv > 34) continue;
            if (z === '1' || z === 'DRIVER' || z === '0' || z === 'ALL_ZONES' || out.driverC === null) {
                if (z === '2' || z === 'PASSENGER') out.passengerC = round1(tv);
                else out.driverC = round1(tv);
            } else if (z === '2' || z === 'PASSENGER') {
                out.passengerC = round1(tv);
            }
        }
    }
    return out;
}

function decodeMediaSummary(hmiRaw, mpRaw) {
    var title = '';
    var artist = '';
    var state = '';
    var extractMeta = function (obj) {
        if (!obj || typeof obj !== 'object') return;
        if (!title && typeof obj.title === 'string') title = cleanText(obj.title).slice(0, 64);
        if (!artist && typeof obj.artist === 'string') artist = cleanText(obj.artist).slice(0, 48);
        var entries = obj.metadataEntries || obj.entries || (Array.isArray(obj) ? obj : null);
        if (Array.isArray(entries)) {
            for (var i = 0; i < entries.length; i++) {
                var e = entries[i];
                if (!e || typeof e !== 'object') continue;
                var k = String(e.key || e.type || '').toUpperCase();
                var val = typeof e.value === 'string' ? cleanText(e.value) : '';
                if (!val) continue;
                if (!title && (k === 'TITLE' || k === '3')) title = val.slice(0, 64);
                if (!artist && (k === 'ARTIST' || k === '5' || k === 'PERFORMER')) artist = val.slice(0, 48);
            }
        }
    };
    if (hmiRaw && typeof hmiRaw === 'object') {
        extractMeta(hmiRaw.playerMetadata);
        extractMeta(hmiRaw.mainMenuMetadata);
    }
    if (mpRaw && typeof mpRaw === 'object') {
        extractMeta(mpRaw.currentItemMetadata);
        if (mpRaw.playerState !== undefined && mpRaw.playerState !== null) {
            state = typeof mpRaw.playerState === 'object'
                ? cleanText(mpRaw.playerState.state || mpRaw.playerState.status || JSON.stringify(mpRaw.playerState)).slice(0, 24)
                : cleanText(String(mpRaw.playerState)).slice(0, 24);
        }
    }
    if (!title && !artist && !state) return null;
    return { title: title || null, artist: artist || null, state: state || null };
}

function decodeNavSummary(guidanceRaw, projectedRaw, carplayRaw) {
    var active = null;
    var provider = null;
    var stateText = null;
    if (guidanceRaw && typeof guidanceRaw === 'object') {
        if (guidanceRaw.guidanceState !== undefined) {
            var gs = guidanceRaw.guidanceState;
            stateText = typeof gs === 'object' ? rawSummary(gs, 40) : String(gs);
            if (/ACTIVE|GUIDING|RUNNING/i.test(stateText)) active = true;
            else if (/INACTIVE|IDLE|OFF|NO_GUID/i.test(stateText)) active = false;
        }
        if (guidanceRaw.guidingProvider !== undefined) {
            provider = typeof guidanceRaw.guidingProvider === 'object'
                ? rawSummary(guidanceRaw.guidingProvider, 32)
                : String(guidanceRaw.guidingProvider);
        }
    }
    if (carplayRaw && typeof carplayRaw === 'object' && carplayRaw.projectedGuidanceActive !== undefined) {
        var cp = carplayRaw.projectedGuidanceActive;
        var cpOn = cp === true || cp === 1 || /ACTIVE|TRUE/i.test(String(cp));
        if (cpOn) { active = true; provider = provider || 'CarPlay'; }
    }
    if (active === null && !provider && !stateText && !projectedRaw) return null;
    return { active: active, provider: provider, state: stateText };
}

function decodeSeatStatus(proxyRaw, massageRaw) {
    var proxy = (proxyRaw !== undefined && proxyRaw !== null) ? rawSummary(proxyRaw, 80) : null;
    var rl = (massageRaw && massageRaw.statusSeatMassageRL !== undefined) ? rawSummary(massageRaw.statusSeatMassageRL, 48) : null;
    var rr = (massageRaw && massageRaw.statusSeatMassageRR !== undefined) ? rawSummary(massageRaw.statusSeatMassageRR, 48) : null;
    if (proxy === null && rl === null && rr === null) return null;
    return { proxyStatus: proxy, massageRL: rl, massageRR: rr, raw: true };
}

function decodeLightSummary(lightRaw) {
    if (!lightRaw || typeof lightRaw !== 'object') return null;
    return {
        indicators: lightRaw.StatusFunctionsIndicators !== undefined ? rawSummary(lightRaw.StatusFunctionsIndicators, 80) : null,
        stalk: lightRaw.IndicatorSteeringColumn !== undefined ? rawSummary(lightRaw.IndicatorSteeringColumn, 48) : null,
        raw: true
    };
}

function decodeGapAhead(gapRaw) {
    if (!gapRaw || typeof gapRaw !== 'object') return null;
    var df = gapRaw.DataFrontVehicle;
    var gx = df && typeof df === 'object' ? toFiniteNumber(df.frontVehicleGapX) : null;
    var distM = (gx !== null && gx > 0 && gx < 4090) ? round1(gx * 0.0625) : null;
    if (distM === null) {
        var g8 = gapRaw.GapVehicleDrivingAhead && typeof gapRaw.GapVehicleDrivingAhead === 'object'
            ? toFiniteNumber(gapRaw.GapVehicleDrivingAhead.gapVehicleDrivingAhead) : null;
        if (g8 !== null && g8 > 0 && g8 < 250) distM = round1(g8);
    }
    return distM !== null ? { gapM: distM } : null;
}

function formatAgeShort(tsMs, nowMs) {
    if (typeof tsMs !== 'number' || !isFinite(tsMs) || tsMs <= 0) return '—';
    var ageS = Math.max(0, Math.floor(((typeof nowMs === 'number' ? nowMs : Date.now()) - tsMs) / 1000));
    if (ageS < 60) return ageS + 's';
    var ageM = Math.floor(ageS / 60);
    if (ageM < 60) return ageM + 'm';
    return Math.floor(ageM / 60) + 'h';
}

function jsonByteLength(obj) {
    try { return Buffer.byteLength(JSON.stringify(obj), 'utf8'); }
    catch (e) { return 0; }
}

function truncateSnapshotReport(snap, maxBytes) {
    var cap = (typeof maxBytes === 'number' && maxBytes > 0) ? maxBytes : SNAPSHOT_MAX_BYTES;
    var bytes = jsonByteLength(snap);
    if (bytes <= cap) {
        snap.approxBytes = bytes;
        snap.truncated = false;
        return snap;
    }
    snap.truncated = true;
    // Trim rawFields and raw first while keeping decoded values intact
    if (snap.rawFields && typeof snap.rawFields === 'object') {
        var rfKeys = Object.keys(snap.rawFields);
        for (var i = 0; i < rfKeys.length && bytes > cap; i++) {
            delete snap.rawFields[rfKeys[i]];
            bytes = jsonByteLength(snap);
        }
    }
    if (snap.raw && typeof snap.raw === 'object') {
        var rKeys = Object.keys(snap.raw);
        for (var j = 0; j < rKeys.length && bytes > cap; j++) {
            if (typeof snap.raw[rKeys[j]] === 'string' && snap.raw[rKeys[j]].length > 48) {
                snap.raw[rKeys[j]] = snap.raw[rKeys[j]].slice(0, 45) + '...';
                bytes = jsonByteLength(snap);
            }
        }
        for (var k = 0; k < rKeys.length && bytes > cap; k++) {
            delete snap.raw[rKeys[k]];
            bytes = jsonByteLength(snap);
        }
    }
    snap.approxBytes = bytes;
    return snap;
}

var SNAPSHOT_KEYS = ['speed', 'gear', 'gps'];

function fieldGet(rawSignals, fieldStore, key, fieldName) {
    if (fieldStore && fieldStore[key] && fieldStore[key][fieldName] !== undefined) {
        return fieldStore[key][fieldName];
    }
    if (rawSignals && rawSignals[key] && typeof rawSignals[key] === 'object' && fieldName in rawSignals[key]) {
        return rawSignals[key][fieldName];
    }
    return undefined;
}

function buildSnapshot(rawSignals, nowMs, opts) {
    var src = (rawSignals && typeof rawSignals === 'object') ? rawSignals : {};
    var o = (opts && typeof opts === 'object') ? opts : {};
    var ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var fieldStore = o.fieldStore || {};
    var fieldTs = o.fieldTs || {};
    var v12State = o.v12 || null;

    var has = function (k) {
        if (src[k] !== undefined && src[k] !== null) return true;
        if (fieldStore[k] && Object.keys(fieldStore[k]).length > 0) return true;
        return false;
    };

    var present = [];
    var missing = [];
    var raw = {};
    var rawFields = {};
    var agesMs = {};
    var scales = {};
    var available = [];

    for (var i = 0; i < SIGNAL_DEFS.length; i++) {
        var d = SIGNAL_DEFS[i];
        if (!d.snapshotGroup) scales[d.key] = d.scale;
        var fList = d.fields.slice();
        var isPresent = has(d.key);
        available.push({
            key: d.key,
            iface: d.iface,
            fields: fList,
            present: isPresent
        });
        if (fieldStore[d.key]) {
            var fks = Object.keys(fieldStore[d.key]);
            for (var fi = 0; fi < fks.length; fi++) {
                var fn = fks[fi];
                var fullKey = d.iface + '.' + fn;
                rawFields[fullKey] = rawSummary(fieldStore[d.key][fn], RAW_FIELD_MAX_CHARS);
                var fts = (fieldTs[d.key] && typeof fieldTs[d.key][fn] === 'number') ? fieldTs[d.key][fn] : null;
                if (fts !== null) agesMs[fullKey] = Math.max(0, ts - fts);
            }
        }
    }

    // Legacy top-level SNAPSHOT_KEYS (backward-compat with 0.3.0 tests & relay)
    for (var sk = 0; sk < SNAPSHOT_KEYS.length; sk++) {
        var k = SNAPSHOT_KEYS[sk];
        var keyPresent = (k === 'gps') ? (has('gps') || has('gpsCan')) : has(k);
        if (keyPresent) {
            present.push(k);
            raw[k] = k === 'gps'
                ? rawSummary(has('gps') ? src.gps : src.gpsCan, RAW_FIELD_MAX_CHARS)
                : rawSummary(src[k], RAW_FIELD_MAX_CHARS);
        } else {
            missing.push(k);
        }
    }

    // Extract field objects from either fieldStore (live watches) or rawSignals (test fixtures)
    var speedObj = fieldGet(src, fieldStore, 'speed', 'statusCarSpeed2');
    if (speedObj === undefined) speedObj = src.speed;
    var massObj = fieldGet(src, fieldStore, 'speed', 'statusVehicleMass');
    var hvInfoObj = fieldGet(src, fieldStore, 'speed', 'highVoltageStorageInfoToExternal');

    var rpmObj = fieldGet(src, fieldStore, 'cds', 'statusEngineSpeed2');
    var engTempObj = fieldGet(src, fieldStore, 'cds', 'statusEngineTemperature');
    var bat2Obj = fieldGet(src, fieldStore, 'cds', 'statusBattery2');

    var gLongObj = fieldGet(src, fieldStore, 'cds2', 'statusLongitudinalAccelerationMassCenter');
    var gLatObj = fieldGet(src, fieldStore, 'cds2', 'statusLateralAccelerationMassCenter');
    var injObj = fieldGet(src, fieldStore, 'cds2', 'statusInjectionVolume');

    var pedalObj = fieldGet(src, fieldStore, 'pedal', 'AngleAcceleratorPedal');
    var fesModeObj = fieldGet(src, fieldStore, 'fes', 'statusFESVehicleDynamicSwitchHMI');
    var fesBoostObj = fieldGet(src, fieldStore, 'fes', 'statusSwitchDriveDynamicSport2');
    var fesTorqueObj = fieldGet(src, fieldStore, 'fes', 'statusActualValueTorque2');

    var condObj = fieldGet(src, fieldStore, 'vehicleCondition', 'VehicleCondition');
    if (condObj === undefined) condObj = fieldGet(src, fieldStore, 'vehicleCondition', 'vehicleConditionNoCrc');
    if (condObj === undefined) condObj = src.vehicleCondition;

    var gearObj = src.gear;
    if (gearObj === undefined) gearObj = fieldGet(src, fieldStore, 'gear', 'statusGearboxDrive');
    if (gearObj === undefined) gearObj = fieldGet(src, fieldStore, 'gear', 'DataPowerTrain2');

    var mdriveObj = fieldGet(src, fieldStore, 'mdrive', 'dataDisplayGearbox');
    var bdsObj = fieldGet(src, fieldStore, 'basicDataSet', 'basicDataSet');
    var extTempObj = fieldGet(src, fieldStore, 'envInfo', 'ExteriorTemperature');

    var rangeObj = fieldGet(src, fieldStore, 'kombi', 'statusRangeTankStatus');
    var travelObj = fieldGet(src, fieldStore, 'kombi', 'statusBordcomputerTravelData');
    var avgObj = fieldGet(src, fieldStore, 'kombi', 'statusBordcomputerAverage');

    var tpmsPress = fieldGet(src, fieldStore, 'tpms', 'statusTyrePressure');
    var tpmsTemp = fieldGet(src, fieldStore, 'tpms', 'statusTyreTemperature');
    var tpmsTarget = fieldGet(src, fieldStore, 'tpms', 'statusTargetTyrePressure');

    var cabinObj = fieldGet(src, fieldStore, 'climate2', 'statusTemperatureInside');
    var cmaster = fieldStore.climateMaster || (src.climateMaster && typeof src.climateMaster === 'object' ? src.climateMaster : null);

    var callObj = fieldGet(src, fieldStore, 'call', 'aggregatedCallState');
    var hmiMedia = fieldStore.hmiMedia || (src.hmiMedia && typeof src.hmiMedia === 'object' ? src.hmiMedia : null);
    var mpMedia = fieldStore.mediaPlayer || (src.mediaPlayer && typeof src.mediaPlayer === 'object' ? src.mediaPlayer : null);
    var guidance = fieldStore.guidance || (src.guidance && typeof src.guidance === 'object' ? src.guidance : null);
    var projGuiding = fieldStore.projectedGuiding || (src.projectedGuiding && typeof src.projectedGuiding === 'object' ? src.projectedGuiding : null);
    var carplay = fieldStore.carplay || (src.carplay && typeof src.carplay === 'object' ? src.carplay : null);
    var lightRaw = fieldStore.light || (src.light && typeof src.light === 'object' ? src.light : null);
    var seatProxyRaw = fieldGet(src, fieldStore, 'seatProxy', 'seatProxySeatOperationStatus');
    var seatMassageRaw = fieldStore.seatMassage || (src.seatMassage && typeof src.seatMassage === 'object' ? src.seatMassage : null);
    var gapRaw = fieldStore.gapAhead || (src.gapAhead && typeof src.gapAhead === 'object' ? src.gapAhead : null);
    var vsmObj = fieldGet(src, fieldStore, 'vsm', 'StabilizationManagement');

    var engTemps = decodeEngineTemp(engTempObj);
    if (engTemps.oilC === null && injObj && typeof injObj === 'object' && injObj.oilTemperature !== undefined) {
        var oil2 = scaleValue(SCALES.temp, injObj.oilTemperature);
        if (oil2 !== null && oil2 >= -45 && oil2 <= 200) engTemps.oilC = Math.round(oil2);
    }
    var bds = decodeBasicDataSet(bdsObj);
    var kombiRange = decodeKombiRange(rangeObj);
    var kombiTravel = decodeKombiTravel(travelObj);
    var kombiAvg = decodeKombiAvg(avgObj);
    var vCond = decodeVehicleCondition(condObj);
    var callState = decodeCallState(callObj);
    var hvac = decodeHvacSetpoints(cmaster);
    var massKg = (massObj && typeof massObj === 'object') ? toFiniteNumber(massObj.massVehicle) : null;
    if (massKg !== null && (massKg < 1000 || massKg > 4000)) massKg = null;

    var decoded = {
        electrical: {
            v12: (v12State && typeof v12State.voltage === 'number') ? round2(v12State.voltage) : null,
            v12Reason: (v12State && v12State.reason) ? String(v12State.reason) : null,
            v12Ts: (v12State && typeof v12State.ts === 'number') ? v12State.ts : null,
            soc12Pct: bat2Obj !== undefined ? decodeStatusBattery2(bat2Obj) : null
        },
        powertrain: {
            speedKmh: speedObj !== undefined ? decodeSpeed(speedObj) : null,
            rpm: rpmObj !== undefined ? decodeRpm(rpmObj) : null,
            torqueNm: fesTorqueObj !== undefined ? decodeTorque(fesTorqueObj) : null,
            boostBar: fesBoostObj !== undefined ? decodeBoost(fesBoostObj) : null,
            pedalPct: pedalObj !== undefined ? decodePedal(pedalObj) : null,
            gear: gearObj !== undefined ? decodeGear(gearObj) : null,
            actualGear: gearObj !== undefined ? decodeActualGearNum(gearObj) : null,
            gearProgram: mdriveObj !== undefined ? decodeMDriveProgram(mdriveObj) : null,
            driveMode: fesModeObj !== undefined ? decodeDriveMode(fesModeObj) : null,
            gLong: gLongObj !== undefined ? decodeAccelG(gLongObj, 'longitudinalAccelerationCentreOfGravity') : null,
            gLat: gLatObj !== undefined ? decodeAccelG(gLatObj, 'lateralAccelerationCentreOfGravity') : null,
            xdriveFrontPct: bds.xdriveFrontPct,
            massKg: massKg,
            brakingRaw: vsmObj !== undefined ? rawSummary(vsmObj, 64) : null
        },
        temps: {
            coolantC: engTemps.coolantC,
            oilC: engTemps.oilC,
            gearboxOilC: bds.gearboxOilC,
            ambientC: extTempObj !== undefined ? decodeAmbientTemp(extTempObj) : null,
            cabinC: cabinObj !== undefined ? decodeCabinTemp(cabinObj) : null
        },
        fuelTrip: {
            rangeKm: kombiRange.rangeKm,
            odoKm: kombiRange.odoKm,
            fuelLevelRaw: kombiRange.fuelLevelRaw,
            tripDistKm: kombiTravel.tripDistKm,
            tripMinutes: kombiTravel.tripMinutes,
            avgFuelL100: kombiAvg.avgFuelL100,
            avgSpeedKmh: kombiAvg.avgSpeedKmh
        },
        tpms: (tpmsPress || tpmsTemp || tpmsTarget) ? decodeTpms(tpmsPress, tpmsTemp, tpmsTarget) : null,
        hvac: {
            cabinC: cabinObj !== undefined ? decodeCabinTemp(cabinObj) : null,
            driverSetC: hvac.driverC,
            passengerSetC: hvac.passengerC,
            systemOn: hvac.systemOn,
            acOn: hvac.acOn,
            maxAc: hvac.maxAc
        },
        condition: {
            stateCode: vCond.code,
            stateLabel: vCond.label,
            parked: vCond.parked,
            lights: decodeLightSummary(lightRaw),
            gapAhead: decodeGapAhead(gapRaw),
            hvInfoRaw: hvInfoObj !== undefined ? rawSummary(hvInfoObj, 80) : null
        },
        mediaNavCall: {
            media: decodeMediaSummary(hmiMedia, mpMedia),
            nav: decodeNavSummary(guidance, projGuiding, carplay),
            call: callState
        },
        seats: decodeSeatStatus(seatProxyRaw, seatMassageRaw),
        gps: (has('gps') || has('gpsCan')) ? decodeGps(src.gps, src.gpsCan) : null
    };

    var snap = {
        ts: ts,
        version: SIGNAL_ENGINE_VERSION,
        readOnly: true,
        speedKmh: decoded.powertrain.speedKmh,
        gear: decoded.powertrain.gear,
        gps: decoded.gps,
        decoded: decoded,
        present: present,
        missing: missing,
        raw: raw,
        rawFields: rawFields,
        agesMs: agesMs,
        scales: scales,
        available: available
    };
    if (typeof o.lowPower === 'boolean') {
        snap.lowPower = o.lowPower;
    }

    return truncateSnapshotReport(snap, o.maxBytes || SNAPSHOT_MAX_BYTES);
}

function formatSnapshotSummary(snap) {
    if (!snap || typeof snap !== 'object') return 'probe snapshot unavailable';
    var parts = [];
    if (snap.speedKmh !== null && snap.speedKmh !== undefined) parts.push('spd=' + snap.speedKmh + 'km/h');
    if (snap.gear) parts.push('gear=' + snap.gear);
    if (snap.decoded && snap.decoded.powertrain && snap.decoded.powertrain.rpm !== null) {
        parts.push('rpm=' + snap.decoded.powertrain.rpm);
    }
    if (snap.decoded && snap.decoded.electrical) {
        var el = snap.decoded.electrical;
        if (el.v12 !== null) parts.push('12v=' + el.v12 + 'V');
        if (el.soc12Pct !== null) parts.push('soc=' + el.soc12Pct + '%');
    }
    if (snap.gps && snap.gps.lat !== null && snap.gps.lon !== null) {
        parts.push('gps=' + snap.gps.lat + ',' + snap.gps.lon);
    }
    var pCount = Array.isArray(snap.present) ? snap.present.length : 0;
    var total = pCount + (Array.isArray(snap.missing) ? snap.missing.length : 0);
    return 'probe ok (' + pCount + '/' + total + '): ' + (parts.length ? parts.join(' ') : 'no decoded signals yet');
}

module.exports = {
    SIGNAL_ENGINE_VERSION,
    SNAPSHOT_MAX_BYTES,
    SCALES,
    SIGNAL_DEFS,
    SNAPSHOT_KEYS,
    cleanText,
    toFiniteNumber,
    rawSummary,
    decodeSpeed,
    decodeRpm,
    decodeEngineTemp,
    decodeStatusBattery2,
    decodeAccelG,
    decodePedal,
    decodeTorque,
    decodeBoost,
    decodeDriveMode,
    decodeGear,
    decodeActualGearNum,
    decodeMDriveProgram,
    decodeAmbientTemp,
    decodeCabinTemp,
    decodeBasicDataSet,
    decodeVehicleCondition,
    parseCoordinates,
    parseHeadingDeg,
    parseStreetName,
    parseGpsCanFix,
    decodeGps,
    decodeTpmsPressureBar,
    decodeTpmsTempC,
    decodeTpms,
    decodeKombiRange,
    decodeKombiTravel,
    decodeKombiAvg,
    decodeCallState,
    decodeHvacSetpoints,
    decodeMediaSummary,
    decodeNavSummary,
    decodeSeatStatus,
    decodeLightSummary,
    decodeGapAhead,
    formatAgeShort,
    truncateSnapshotReport,
    buildSnapshot,
    formatSnapshotSummary
};
