/**
 * American Audio VersaDeck — script de mapeo para Mixxx.
 *
 * Estructura: objeto `VersaDeck` con `init(id, debugging)` y `shutdown()`.
 * El `functionprefix` declarado en el MIDI XML (`VersaDeck`) debe coincidir
 * exactamente con el nombre de este objeto.
 *
 * Stack: JavaScript puro (raw structured JS), sin Components JS.
 * Mixxx objetivo: 2.5.x (QJSEngine, ES7, sin módulos ES6).
 *
 * Los controles de cada lado del controlador (A/B) tienen dos decks de Mixxx
 * asignables con el botón SOURCE: U1 y U2. El destino se resuelve en tiempo
 * de ejecución, por eso esos controles están declarados en el XML con
 * `<Script-Binding/>` y no con un grupo fijo.
 *
 * Capas de los bancos (botones 08-0B de cada lado):
 *   - Capa General: los 8 bancos (4 de lado A + 4 de lado B) disparan los 8
 *     samples globales, sin importar el deck activo.
 *   - Capa Decks: los bancos de cada lado activan los 8 hotcues de ese deck,
 *     divididos en 2 páginas de 4 (página 1 = hotcues 1-4, página 2 =
 *     hotcues 5-8), controladas con el botón 0D.
 *   - El botón Relay cicla entre las dos capas.
 *
 * Toda la configuración (códigos MIDI, decks por lado, valores de LED y
 * banderas de comportamiento) vive en el bloque CONFIG, al principio de este
 * archivo. Corregir o actualizar un código MIDI requiere editar un solo lugar.
 *
 * NOTA: los códigos MIDI abajo están transcritos del manual del VersaDeck y
 * deben verificarse con una captura MIDI real de la unidad física antes de
 * confiar en ellos en producción.
 */

// ============================================================================
// CONFIG — centralice aquí códigos MIDI, decks por lado, LEDs y banderas.
// ============================================================================
var VersaDeckConfig = {

    // Byte de estado MIDI por canal y tipo de mensaje.
    // El nibble bajo codifica el canal menos uno (canal 1 -> 0x0, canal 2 -> 0x1, etc.).
    // 0x9x = nota (botones), 0xBx = control change (faders/perillas).
    status: {
        deck1: { note: 0x90, cc: 0xB0 },
        deck2: { note: 0x92, cc: 0xB2 },
        mixer: { note: 0x91, cc: 0xB1 }
    },

    // Cada lado físico del controlador y los dos decks de Mixxx a los que
    // puede apuntar. `controls` es el perfil de códigos MIDI de ese lado.
    side: {
        a: { channel: 1, u1: "[Channel1]", u2: "[Channel3]", controls: "deck1" },
        b: { channel: 3, u1: "[Channel2]", u2: "[Channel4]", controls: "deck2" }
    },

    // Canal MIDI del mezclador central (para Relay y controles centrales).
    mixerChannel: 2,

    // Botón SOURCE de cada lado y sus LEDs de fuente.
    // U1 es el LED propio del botón SOURCE; U2 es el LED auxiliar del manual.
    // La nota del botón SOURCE de entrada se declara en el XML.
    // Verificar ambos LEDs en la unidad física antes de confiar en ellos.
    source: {
        ledU1: 0x06,
        ledU2: 0x2C
    },

    // Códigos MIDI de controles de capa y paginación.
    // Relay está en el canal del mezclador central.
    // Botón 0D y Shift están en cada lado del controlador.
    layer: {
        relay: 0x37,          // Cicla entre capa General y capa Decks (canal mixer)
        button0D: 0x0D,       // Alterna página de hotcue (1 <-> 2) por lado
        shift: 0x21           // Placeholder: TAP. Verificar en unidad física.
    },

    // Códigos MIDI de los 4 bancos por lado (mismos códigos en ambos lados).
    bank: {
        bank1: 0x08,
        bank2: 0x09,
        bank3: 0x0A,
        bank4: 0x0B
    },

    // Números de control (CC / nota MIDI) por función y perfil de deck.
    // Valores tomados del manual del VersaDeck; verificar con captura MIDI real.
    control: {
        deck1: {
            volume:       0x10,   // Canal Volume Fader
            pregain:      0x11,   // Gain
            filterHigh:   0x12,   // EQ High
            filterMid:    0x13,   // EQ Mid
            filterLow:    0x14,   // EQ Low
            cuePlay:      0x1E,   // Cue + Play (CUP)
            cueDefault:   0x1F,   // Cue
            play:         0x20,   // Play / Pause
            killHigh:     0x24,   // EQ Kill High
            killMid:      0x25,   // EQ Kill Mid
            killLow:      0x26    // EQ Kill Low
        },
        deck2: {
            volume:       0x20,
            pregain:      0x21,
            filterHigh:   0x22,
            filterMid:    0x23,
            filterLow:    0x24,
            cuePlay:      0x1E,
            cueDefault:   0x1F,
            play:         0x20,
            killHigh:     0x24,
            killMid:      0x25,
            killLow:      0x26
        },

        // Medidores VU (salida de Mixxx hacia el controlador).
        vuMeter: {
            deck1: 0x01,
            deck2: 0x01
        }
    },

    // Clave de Mixxx a la que se traduce cada función del controlador.
    mixxxKey: {
        parameter: {
            volume:     "volume",
            pregain:    "pregain",
            filterHigh: "filterHigh",
            filterMid:  "filterMid",
            filterLow:  "filterLow"
        },
        button: {
            cuePlay:    "cue_play",
            cueDefault: "cue_default",
            play:       "play",
            killHigh:   "filterHighKill",
            killMid:    "filterMidKill",
            killLow:    "filterLowKill"
        },
        hotcue: {
            activate1: "hotcue_1_activate",
            activate2: "hotcue_2_activate",
            activate3: "hotcue_3_activate",
            activate4: "hotcue_4_activate",
            activate5: "hotcue_5_activate",
            activate6: "hotcue_6_activate",
            activate7: "hotcue_7_activate",
            activate8: "hotcue_8_activate",
            clear1:    "hotcue_1_clear",
            clear2:    "hotcue_2_clear",
            clear3:    "hotcue_3_clear",
            clear4:    "hotcue_4_clear",
            clear5:    "hotcue_5_clear",
            clear6:    "hotcue_6_clear",
            clear7:    "hotcue_7_clear",
            clear8:    "hotcue_8_clear",
            set1:      "hotcue_1_set",
            set2:      "hotcue_2_set",
            set3:      "hotcue_3_set",
            set4:      "hotcue_4_set",
            set5:      "hotcue_5_set",
            set6:      "hotcue_6_set",
            set7:      "hotcue_7_set",
            set8:      "hotcue_8_set",
            status1:   "hotcue_1_status",
            status2:   "hotcue_2_status",
            status3:   "hotcue_3_status",
            status4:   "hotcue_4_status",
            status5:   "hotcue_5_status",
            status6:   "hotcue_6_status",
            status7:   "hotcue_7_status",
            status8:   "hotcue_8_status"
        },
        sampler: {
            play:           "play",
            trackLoaded:    "track_loaded",
            playIndicator:  "play_indicator",
            startPlay:      "start_play",
            stop:           "stop"
        }
    },

    // Códigos MIDI de los Banks cuando Shift (TAP) está mantenido.
    // El controlador cambia de capa y emite estos notes en lugar de 0x08-0x0B.
    shiftBank: {
        bank1: 0x47,
        bank2: 0x48,
        bank3: 0x49,
        bank4: 0x4A
    },

    // Controles con LED que deben seguir al deck activo del lado.
    ledFollowers: ["cueDefault", "play", "killHigh", "killMid", "killLow"],

    // Comportamiento de cada botón al pulsar/liberar:
    //   "toggle"    -> el script alterna leyendo el valor actual (play, kills).
    //   "momentary" -> 1 al pulsar y 0 al soltar (cue, CUP).
    buttonMode: {
        play: "toggle",
        killHigh: "toggle",
        killMid: "toggle",
        killLow: "toggle",
        cueDefault: "momentary",
        cuePlay: "momentary"
    },

    // Valores de LED enviados por MIDI.
    led: {
        off: 0x00,
        on:  0x7F
    },

    // Valores de LED de banco (bicolor rojo/verde, según el manual del VersaDeck):
    //   RED ON:   1~31   (0x01-0x1F)
    //   RED BLINK: 32     (0x20)
    //   GREEN ON:  33~53  (0x21-0x35)
    //   GREEN BLINK: 64   (0x40)
    //   OFF:       0x00
    bankLed: {
        red: {
            off:   0x00,
            on:    0x01,
            blink: 0x20
        },
        green: {
            off:   0x00,
            on:    0x21,
            blink: 0x40
        }
    },

    // Banderas de comportamiento.
    behavior: {
        // Valor mínimo (escala 0-1 de Mixxx) a partir del cual un LED
        // se considera encendido.
        ledMinimum: 0.5,

        // Intervalo (ms) del parpadeo de LEDs. Se usa para blink de Relay,
        // 0D y cualquier otro LED que parpadee.
        blinkIntervalMs: 500
    }
};

// ============================================================================
// Objeto del controlador.
// ============================================================================
var VersaDeck = {};

// Deck de Mixxx activo por lado del controlador ("u1" o "u2").
VersaDeck._source = { a: "u1", b: "u1" };

// Capa activa de los bancos: "general" o "decks" (global, no por lado).
VersaDeck._layer = "general";

// Página de hotcue por lado del controlador (1 o 2).
VersaDeck._page = { a: 1, b: 1 };

// Estado de Shift por lado (true = shift activado).
VersaDeck._shift = { a: false, b: false };

// Índice control MIDI -> clave de Mixxx, construido desde CONFIG en init().
VersaDeck._index = {};

// Mapas inversos: código MIDI de bank -> número de bank (1-4), construidos
// desde CONFIG en init(). Evitan recorrer CONFIG en cada pulsación.
VersaDeck._bankByControl = {};
VersaDeck._shiftBankByControl = {};

// Último valor MIDI aplicado por lado, grupo y control. Evita llamar a
// engine.setParameter cuando el fader/perilla repite el mismo valor.
VersaDeck._lastParameterValue = { a: {}, b: {} };

// Conexiones de salida por lado, para poder reconectarlas al cambiar de deck,
// capa o página.
VersaDeck._outputs = { a: [], b: [] };

// Conexiones de salida globales (samples, capa), no vinculadas a un lado.
VersaDeck._globalOutputs = [];

// Timers de parpadeo activos, indexados por "status:control" para poder
// detenerlos al cambiar de estado o al cerrar el mapping.
VersaDeck._blinkTimers = {};

// Conexiones del LED TAP a los controles del deck activo (bpm y play).
VersaDeck._bpmConnections = { a: null, b: null };

// Intervalo actual (ms) del parpadeo del LED TAP por lado, para no reiniciar
// el timer si el BPM no cambia.
VersaDeck._tapIntervals = { a: 0, b: 0 };

// Bandera de depuración: la fija init() con el parámetro `debugging`.
// Cuando está apagada, los handlers no escriben en consola.
VersaDeck._debugging = false;

/**
 * Log de depuración condicionado a la bandera de init().
 * Evita llamadas a console.log en cada evento MIDI cuando no se depura.
 * @param {string} message Mensaje a registrar.
 */
VersaDeck.debug = function (message) {
    if (VersaDeck._debugging) {
        console.log(message);
    }
};

/**
 * Envía un mensaje MIDI corto al controlador.
 * @param {number} status  Byte de estado MIDI (ej. 0xB0).
 * @param {number} control Número de control o nota MIDI (0-127).
 * @param {number} value   Valor MIDI (0-127).
 */
VersaDeck.sendMidi = function (status, control, value) {
    var midiValue = Math.round(Math.max(0, Math.min(127, value)));
    midi.sendShortMsg(status, control, midiValue);
};

/**
 * Convierte un valor en escala 0-1 de Mixxx a valor MIDI 0-127.
 * @param {number} value Valor en escala 0-1.
 * @return {number} Valor MIDI 0-127.
 */
VersaDeck.toMidiValue = function (value) {
    return Math.round(Math.max(0, Math.min(1, value)) * 127);
};

/**
 * Clave única para identificar un timer de parpadeo por status y control.
 * @param {number} status  Byte de estado MIDI.
 * @param {number} control Número de control o nota MIDI.
 * @return {string} Clave del timer.
 */
VersaDeck.blinkTimerKey = function (status, control) {
    return status + ":" + control;
};

/**
 * Inicia el parpadeo de un LED alternando entre encendido y apagado.
 * @param {number} status       Byte de estado MIDI del LED.
 * @param {number} control      Número de control o nota MIDI del LED.
 * @param {number} intervalMs   Intervalo entre cambios de estado (ms).
 * @param {number} valueOn      Valor MIDI para el estado encendido.
 * @param {number} valueOff     Valor MIDI para el estado apagado (por defecto 0x00).
 */
VersaDeck.startBlink = function (status, control, intervalMs, valueOn, valueOff) {
    VersaDeck.stopBlink(status, control);
    var valueOffDefault = valueOff !== undefined ? valueOff : VersaDeckConfig.led.off;
    var state = false;
    var toggle = function () {
        state = !state;
        VersaDeck.sendMidi(status, control, state ? valueOn : valueOffDefault);
    };
    // Envía el primer estado inmediatamente.
    toggle();
    var timerId = engine.beginTimer(intervalMs, toggle, false);
    VersaDeck._blinkTimers[VersaDeck.blinkTimerKey(status, control)] = timerId;
};

/**
 * Detiene el parpadeo de un LED y lo apaga.
 * @param {number} status  Byte de estado MIDI del LED.
 * @param {number} control Número de control o nota MIDI del LED.
 */
VersaDeck.stopBlink = function (status, control) {
    var key = VersaDeck.blinkTimerKey(status, control);
    var timerId = VersaDeck._blinkTimers[key];
    if (timerId) {
        engine.stopTimer(timerId);
        delete VersaDeck._blinkTimers[key];
    }
    VersaDeck.sendMidi(status, control, VersaDeckConfig.led.off);
};

/**
 * Detiene todos los timers de parpadeo activos.
 */
VersaDeck.stopAllBlinks = function () {
    for (var key in VersaDeck._blinkTimers) {
        var parts = key.split(":");
        var status = parseInt(parts[0], 10);
        var control = parseInt(parts[1], 10);
        VersaDeck.stopBlink(status, control);
    }
};

/**
 * Intervalo de parpadeo (ms) para un BPM dado: una pulsación por beat.
 * Redondea el BPM para que pequeñas variaciones (pitch) no reinicien el timer.
 * Sin BPM (0) usa el intervalo por defecto del CONFIG.
 * @param {number} bpm Tempo del deck activo.
 * @return {number} Intervalo en milisegundos.
 */
VersaDeck.tapIntervalForBpm = function (bpm) {
    if (bpm <= 0) {
        return VersaDeckConfig.behavior.blinkIntervalMs;
    }
    return Math.round(60000 / Math.round(bpm));
};

/**
 * Intervalo del LED TAP para un lado: al ritmo del deck solo si está
 * reproduciendo y tiene BPM; en caso contrario, el intervalo por defecto.
 * @param {string} side Lado del controlador ("a" o "b").
 * @return {number} Intervalo en milisegundos.
 */
VersaDeck.tapIntervalForSide = function (side) {
    var group = VersaDeck.activeGroup(side);
    var playing = engine.getValue(group, "play");
    if (playing > 0.5) {
        return VersaDeck.tapIntervalForBpm(engine.getValue(group, "bpm"));
    }
    return VersaDeckConfig.behavior.blinkIntervalMs;
};

/**
 * Detiene el parpadeo del LED TAP de un lado y suelta sus conexiones
 * (BPM y play) del deck activo.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.stopTapBlink = function (side) {
    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName].note;
    VersaDeck.stopBlink(status, VersaDeckConfig.layer.shift);

    var connections = VersaDeck._bpmConnections[side];
    if (connections) {
        for (var i = 0; i < connections.length; i++) {
            connections[i].disconnect();
        }
        VersaDeck._bpmConnections[side] = null;
    }
    VersaDeck._tapIntervals[side] = 0;
};

/**
 * Parpadea el LED TAP de un lado al ritmo del deck activo mientras
 * esté reproduciendo. Si cambia el BPM o el estado de reproducción,
 * reinicia el timer con el nuevo intervalo.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.startTapBlink = function (side) {
    VersaDeck.stopTapBlink(side);

    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName].note;
    var control = VersaDeckConfig.layer.shift;
    var group = VersaDeck.activeGroup(side);
    var interval = VersaDeck.tapIntervalForSide(side);

    VersaDeck.startBlink(status, control, interval, VersaDeckConfig.led.on);
    VersaDeck._tapIntervals[side] = interval;

    // Ajustar el parpadeo cuando cambie el BPM o el estado de reproducción.
    var update = function () {
        var newInterval = VersaDeck.tapIntervalForSide(side);
        // Evitar reinicios continuos por variaciones pequeñas del BPM.
        if (Math.abs(newInterval - VersaDeck._tapIntervals[side]) < 10) {
            return;
        }
        VersaDeck._tapIntervals[side] = newInterval;
        VersaDeck.startBlink(status, control, newInterval, VersaDeckConfig.led.on);
    };

    VersaDeck._bpmConnections[side] = [
        engine.makeConnection(group, "bpm", update),
        engine.makeConnection(group, "play", update)
    ];
};

/**
 * Registra una conexión de salida para un lado y la guarda para reconectar.
 * @param {string}   side     Lado del controlador ("a" o "b").
 * @param {string}   group    Grupo de Mixxx.
 * @param {string}   key      Clave del control de Mixxx.
 * @param {function} callback Función invocada con el valor del control.
 * @return {object} Objeto de conexión devuelto por engine.makeConnection.
 */
VersaDeck.addSideConnection = function (side, group, key, callback) {
    var connection = engine.makeConnection(group, key, callback);
    VersaDeck._outputs[side].push(connection);
    callback(engine.getValue(group, key));
    return connection;
};

/**
 * Registra una conexión de salida global (no vinculada a un lado).
 * @param {string}   group    Grupo de Mixxx.
 * @param {string}   key      Clave del control de Mixxx.
 * @param {function} callback Función invocada con el valor del control.
 * @return {object} Objeto de conexión devuelto por engine.makeConnection.
 */
VersaDeck.addGlobalConnection = function (group, key, callback) {
    var connection = engine.makeConnection(group, key, callback);
    VersaDeck._globalOutputs.push(connection);
    callback(engine.getValue(group, key));
    return connection;
};

/**
 * Devuelve el lado del controlador ("a" o "b") de un canal MIDI entrante.
 * @param {number} midiChannel Canal MIDI de Mixxx (0 = canal 1).
 * @return {string|null} Nombre del lado, o null si el canal no es de un deck.
 */
VersaDeck.sideForChannel = function (midiChannel) {
    var channel = midiChannel + 1;
    for (var side in VersaDeckConfig.side) {
        if (VersaDeckConfig.side[side].channel === channel) {
            return side;
        }
    }
    return null;
};

/**
 * Grupo de Mixxx al que apunta actualmente un lado del controlador.
 * @param {string} side Lado del controlador ("a" o "b").
 * @return {string} Grupo de Mixxx (ej. "[Channel1]").
 */
VersaDeck.activeGroup = function (side) {
    return VersaDeckConfig.side[side][VersaDeck._source[side]];
};

/**
 * Construye el índice control MIDI -> función de CONFIG para cada lado.
 * Se hace una sola vez al inicializar.
 */
VersaDeck.buildControlIndex = function () {
    VersaDeck._index = {};
    for (var side in VersaDeckConfig.side) {
        var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];
        var index = { parameter: {}, button: {} };
        for (var kind in VersaDeckConfig.mixxxKey) {
            // Saltar hotcue y sampler que no son de parameter/button directo.
            if (kind === "hotcue" || kind === "sampler") {
                continue;
            }
            for (var fn in VersaDeckConfig.mixxxKey[kind]) {
                index[kind][profile[fn]] = fn;
            }
        }
        VersaDeck._index[side] = index;
    }
};

/**
 * Construye los mapas inversos código MIDI -> número de bank (1-4) a partir
 * de CONFIG. Se hace una sola vez al inicializar.
 */
VersaDeck.buildBankMaps = function () {
    VersaDeck._bankByControl = {};
    VersaDeck._shiftBankByControl = {};

    for (var bankName in VersaDeckConfig.bank) {
        var n = parseInt(bankName.replace("bank", ""), 10);
        if (!isNaN(n)) {
            VersaDeck._bankByControl[VersaDeckConfig.bank[bankName]] = n;
        }
    }
    for (var shiftBankName in VersaDeckConfig.shiftBank) {
        var shiftNumber = parseInt(shiftBankName.replace("bank", ""), 10);
        if (!isNaN(shiftNumber)) {
            VersaDeck._shiftBankByControl[VersaDeckConfig.shiftBank[shiftBankName]] = shiftNumber;
        }
    }
};

/**
 * Función de CONFIG asociada a un control MIDI de un lado.
 * @param {string} side    Lado del controlador ("a" o "b").
 * @param {string} kind    "parameter" o "button".
 * @param {number} control Número de control MIDI.
 * @return {string|null} Nombre de la función, o null si no está mapeada.
 */
VersaDeck.lookupFunction = function (side, kind, control) {
    var byControl = VersaDeck._index[side][kind];
    return byControl[control] || null;
};

/**
 * Devuelve el nombre de función de hotcued activate para un número de bank (1-4)
 * y una página (1 o 2). Página 1 -> hotcues 1-4, Página 2 -> hotcues 5-8.
 * @param {number} bankNumber Número de bank (1-4).
 * @param {number} page Página de hotcue (1 o 2).
 * @return {string} Clave de mixxxKey.hotcue (ej. "activate5").
 */
VersaDeck.hotcueKeyForBank = function (bankNumber, page) {
    var offset = (page === 2) ? 4 : 0;
    var hotcueNumber = bankNumber + offset;
    var keyName = "activate" + hotcueNumber;
    return keyName;
};

/**
 * Devuelve el nombre de función de hotcue clear para un número de bank (1-4)
 * y una página (1 o 2).
 * @param {number} bankNumber Número de bank (1-4).
 * @param {number} page Página de hotcue (1 o 2).
 * @return {string} Clave de mixxxKey.hotcue (ej. "clear5").
 */
VersaDeck.hotcueClearKeyForBank = function (bankNumber, page) {
    var offset = (page === 2) ? 4 : 0;
    var hotcueNumber = bankNumber + offset;
    var keyName = "clear" + hotcueNumber;
    return keyName;
};

/**
 * Devuelve el nombre de función de hotcue set (estado) para un número de bank
 * y una página.
 * @param {number} bankNumber Número de bank (1-4).
 * @param {number} page Página de hotcue (1 o 2).
 * @return {string} Clave de mixxxKey.hotcue (ej. "status5").
 */
VersaDeck.hotcueStatusKeyForBank = function (bankNumber, page) {
    var offset = (page === 2) ? 4 : 0;
    var hotcueNumber = bankNumber + offset;
    var keyName = "status" + hotcueNumber;
    return keyName;
};

/**
 * Número de sample global (1-8) para un bank en la capa General.
 * Lado A -> samples 1-4, Lado B -> samples 5-8.
 * @param {string} side Lado del controlador ("a" o "b").
 * @param {number} bankNumber Número de bank (1-4).
 * @return {number} Número de sample (1-8).
 */
VersaDeck.sampleNumberForBank = function (side, bankNumber) {
    if (side === "a") {
        return bankNumber;
    }
    return 4 + bankNumber;
};

// ============================================================================
// Entradas MIDI de los decks (destino resuelto en tiempo de ejecución).
// ============================================================================

/**
 * CC de perillas y faders: se aplican en escala de parámetro (0-1).
 * Handler genérico declarado con Script-Binding en el XML.
 */
VersaDeck.deckParameter = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }
    var fn = VersaDeck.lookupFunction(side, "parameter", control);
    if (!fn) {
        return;
    }

    // El destino depende de SOURCE, por eso se ignora `group` y se resuelve
    // el grupo activo. El caché se separa por grupo para que al cambiar de
    // deck el mismo valor MIDI sí se aplique al deck nuevo.
    var targetGroup = VersaDeck.activeGroup(side);
    var cache = VersaDeck._lastParameterValue[side][targetGroup];
    if (!cache) {
        cache = VersaDeck._lastParameterValue[side][targetGroup] = {};
    }
    if (cache[control] === value) {
        return;
    }
    cache[control] = value;

    engine.setParameter(
        targetGroup,
        VersaDeckConfig.mixxxKey.parameter[fn],
        value / 127
    );
};

/**
 * Botones de transporte y kills. El comportamiento depende de `buttonMode`:
 * "toggle" alterna al pulsar (play, kills); "momentary" envía 1 al pulsar
 * y 0 al soltar (cue, CUP).
 * Handler genérico declarado con Script-Binding en el XML.
 */
VersaDeck.deckButton = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }
    var fn = VersaDeck.lookupFunction(side, "button", control);
    if (!fn) {
        return;
    }

    var isPress = value >= 0x40;
    var targetGroup = VersaDeck.activeGroup(side);
    var key = VersaDeckConfig.mixxxKey.button[fn];

    if (VersaDeckConfig.buttonMode[fn] === "momentary") {
        engine.setValue(targetGroup, key, isPress ? 1 : 0);
        return;
    }

    // "toggle": Mixxx no alterna estos controles, se escribe el valor contrario.
    if (!isPress) {
        return;
    }
    engine.setValue(targetGroup, key, engine.getValue(targetGroup, key) > 0.5 ? 0 : 1);
};

/**
 * Botón SOURCE: alterna el lado entre U1 y U2 y actualiza LEDs y salidas.
 * Solo actúa en la pulsación (valor 0 es la liberación).
 */
VersaDeck.sourceButton = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: sourceButton ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status);
    if (value === 0) {
        return;
    }
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }
    VersaDeck._source[side] = VersaDeck._source[side] === "u1" ? "u2" : "u1";
    VersaDeck.updateSourceLeds(side);
    VersaDeck.connectOutputs(side);

    // El LED TAP sigue el BPM del deck recién seleccionado.
    if (!VersaDeck._shift[side]) {
        VersaDeck.startTapBlink(side);
    }
};

/**
 * Botón Relay: cicla entre la capa General y la capa Decks.
 * Es un control global (canal del mezclador central).
 */
VersaDeck.relayButton = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: relayButton ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status);
    if (value === 0) {
        return;
    }
    VersaDeck._layer = VersaDeck._layer === "general" ? "decks" : "general";
    VersaDeck.updateRelayLed();
    // Reconectar outputs de ambos lados porque la capa cambia.
    for (var side in VersaDeckConfig.side) {
        VersaDeck.connectOutputs(side);
        // El LED de 0D depende de la capa.
        VersaDeck.updateButton0DLed(side);
    }
    // Reconectar outputs globales (samples ↔ hotcues) según la capa.
    VersaDeck.connectGlobalOutputs();
    VersaDeck.updateAllBankLeds();
};

/**
 * Botón 0D: alterna la página de hotcue (1 <-> 2) del lado correspondiente.
 * Solo actúa en la pulsación y solo en capa Decks.
 */
VersaDeck.button0D = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: button0D ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status + " layer=" + VersaDeck._layer);
    if (value === 0) {
        return;
    }
    if (VersaDeck._layer === "general") {
        // En capa General el botón 0D no se usa.
        return;
    }
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }
    VersaDeck._page[side] = VersaDeck._page[side] === 1 ? 2 : 1;
    VersaDeck.updateButton0DLed(side);
    VersaDeck.connectOutputs(side);
    VersaDeck.updateAllBankLeds();
};

/**
 * Botón Shift (TAP): activa/desactiva el modo shift del lado correspondiente.
 * LED TAP: parpadea al ritmo del deck mientras no está presionado y queda
 * fijo encendido mientras Shift está activo.
 * Placeholder: usa el código TAP (0x21), verificar en unidad física.
 */
VersaDeck.shiftButton = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: shiftButton ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status);
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }
    var isPress = value >= 0x40;
    VersaDeck._shift[side] = isPress;

    var profileName = VersaDeckConfig.side[side].controls;
    var ledStatus = VersaDeckConfig.status[profileName].note;
    var ledControl = VersaDeckConfig.layer.shift;

    if (isPress) {
        // Shift activo: LED TAP fijo encendido, sin seguir el BPM.
        VersaDeck.stopTapBlink(side);
        VersaDeck.sendMidi(ledStatus, ledControl, VersaDeckConfig.led.on);
    } else {
        // Shift suelto: LED TAP parpadea al ritmo del deck activo.
        VersaDeck.startTapBlink(side);
    }

    // Con Shift activo los banks se muestran en rojo; al soltarlo,
    // recuperan su estado normal.
    VersaDeck.updateSideBankLeds(side);
};

/**
 * Botón Bank (08-0B): según la capa activa, dispara un sample global
 * (capa General) o activa/quita un hotcue del deck activo (capa Decks).
 */
VersaDeck.deckBank = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: deckBank ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status + " layer=" + VersaDeck._layer);
    if (value === 0) {
        return;
    }
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    // Identificar qué bank es (1-4) por su código MIDI (mapa inverso O(1)).
    var bankNumber = VersaDeck._bankByControl[control];
    if (bankNumber === undefined) {
        return;
    }

    if (VersaDeck._layer === "general") {
        // Capa General: disparar sample global 1-8 desde el inicio.
        var sampleNum = VersaDeck.sampleNumberForBank(side, bankNumber);
        var samplerGroup = "[Sampler" + sampleNum + "]";
        engine.setValue(samplerGroup, VersaDeckConfig.mixxxKey.sampler.startPlay, 1);
        return;
    }

    // Capa Decks: activar o quitar hotcue del deck activo.
    var page = VersaDeck._page[side];
    var targetGroup = VersaDeck.activeGroup(side);

    if (VersaDeck._shift[side]) {
        // Shift + bank: quitar hotcue.
        var clearKey = VersaDeck.hotcueClearKeyForBank(bankNumber, page);
        engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.hotcue[clearKey], 1);
    } else {
        // Bank normal: activar hotcue.
        var activateKey = VersaDeck.hotcueKeyForBank(bankNumber, page);
        engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.hotcue[activateKey], 1);
    }
};

/**
 * Bank con Shift (TAP) mantenido: el controlador cambia de capa y emite
 * los notes 0x47-0x4A. En capa Decks quita el hotcue del número/página
 * correspondiente; en capa General detiene el sample del bank.
 */
VersaDeck.shiftBank = function (channel, control, value, status, group) {
    VersaDeck.debug("VersaDeck: shiftBank ch=" + channel + " ctrl=" + control + " val=" + value + " status=" + status + " layer=" + VersaDeck._layer);
    if (value === 0) {
        return;
    }
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    // Identificar qué bank es (1-4) por su código MIDI en capa shift
    // (mapa inverso O(1)).
    var bankNumber = VersaDeck._shiftBankByControl[control];
    if (bankNumber === undefined) {
        return;
    }

    if (VersaDeck._layer === "general") {
        // Capa General: detener el sample global del bank.
        var sampleNum = VersaDeck.sampleNumberForBank(side, bankNumber);
        engine.setValue("[Sampler" + sampleNum + "]", VersaDeckConfig.mixxxKey.sampler.stop, 1);
        return;
    }

    // Capa Decks: quitar el hotcue del deck activo.
    var page = VersaDeck._page[side];
    var clearKey = VersaDeck.hotcueClearKeyForBank(bankNumber, page);
    engine.setValue(
        VersaDeck.activeGroup(side),
        VersaDeckConfig.mixxxKey.hotcue[clearKey],
        1
    );
};

// ============================================================================
// Salidas MIDI (feedback de Mixxx al controlador).
// ============================================================================

/**
 * Enciende el LED de la fuente activa y apaga el otro, en un lado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.updateSourceLeds = function (side) {
    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName].note;
    var active = VersaDeck._source[side];
    VersaDeck.sendMidi(
        status,
        VersaDeckConfig.source.ledU1,
        active === "u1" ? VersaDeckConfig.led.on : VersaDeckConfig.led.off
    );
    VersaDeck.sendMidi(
        status,
        VersaDeckConfig.source.ledU2,
        active === "u2" ? VersaDeckConfig.led.on : VersaDeckConfig.led.off
    );
};

/**
 * Enciende/apaga el LED del botón Relay según la capa activa.
 */
VersaDeck.updateRelayLed = function () {
    var status = VersaDeckConfig.status.mixer.note;
    var control = VersaDeckConfig.layer.relay;
    var isDecks = VersaDeck._layer === "decks";
    if (isDecks) {
        // Parpadeo en capa Decks.
        VersaDeck.startBlink(
            status,
            control,
            VersaDeckConfig.behavior.blinkIntervalMs,
            VersaDeckConfig.led.on
        );
    } else {
        // Encendido fijo en capa General.
        VersaDeck.stopBlink(status, control);
        VersaDeck.sendMidi(status, control, VersaDeckConfig.led.on);
    }
};

/**
 * LED del botón 0D de un lado: apagado en capa General; fijo en página 1
 * y parpadeando en página 2 dentro de la capa Decks.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.updateButton0DLed = function (side) {
    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName].note;
    var control = VersaDeckConfig.layer.button0D;

    if (VersaDeck._layer === "general") {
        // En capa General el botón 0D no se usa: LED apagado.
        VersaDeck.stopBlink(status, control);
        return;
    }

    var page = VersaDeck._page[side];
    if (page === 2) {
        // Parpadeo en página 2.
        VersaDeck.startBlink(
            status,
            control,
            VersaDeckConfig.behavior.blinkIntervalMs,
            VersaDeckConfig.led.on
        );
    } else {
        // Encendido fijo en página 1.
        VersaDeck.stopBlink(status, control);
        VersaDeck.sendMidi(status, control, VersaDeckConfig.led.on);
    }
};

/**
 * Actualiza los LEDs de los 4 bancos de un lado según capa, página y estado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.updateSideBankLeds = function (side) {
    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName].note;
    var layer = VersaDeck._layer;
    var page = VersaDeck._page[side];
    var shift = VersaDeck._shift[side];

    for (var bankNumber = 1; bankNumber <= 4; bankNumber++) {
        var midino = VersaDeckConfig.bank["bank" + bankNumber];
        var ledValue = VersaDeckConfig.led.off;

        if (shift) {
            // Shift activo: todos los banks en rojo fijo, sin importar la capa.
            ledValue = VersaDeckConfig.bankLed.red.on;
        } else if (layer === "general") {
            // Capa General: LED verde según si el sample tiene audio cargado.
            var sampleNum = VersaDeck.sampleNumberForBank(side, bankNumber);
            var samplerGroup = "[Sampler" + sampleNum + "]";
            var loaded = engine.getValue(samplerGroup, VersaDeckConfig.mixxxKey.sampler.trackLoaded);
            if (loaded > 0.5) {
                // Si el sample se está reproduciendo, blink; si no, verde fijo.
                var playing = engine.getValue(samplerGroup, VersaDeckConfig.mixxxKey.sampler.playIndicator);
                ledValue = playing > 0.5
                    ? VersaDeckConfig.bankLed.green.blink
                    : VersaDeckConfig.bankLed.green.on;
            }
        } else {
            // Capa Decks: fijo si hay hotcue (0 = vacío, 1/2 = configurado),
            // blink verde/rojo si el hotcue de esa página está vacío.
            var statusKey = VersaDeck.hotcueStatusKeyForBank(bankNumber, page);
            var targetGroup = VersaDeck.activeGroup(side);
            var isSet = engine.getValue(targetGroup, VersaDeckConfig.mixxxKey.hotcue[statusKey]);
            if (isSet > 0.5) {
                ledValue = page === 1
                    ? VersaDeckConfig.bankLed.green.on
                    : VersaDeckConfig.bankLed.red.on;
            } else {
                ledValue = page === 1
                    ? VersaDeckConfig.bankLed.green.blink
                    : VersaDeckConfig.bankLed.red.blink;
            }
        }

        VersaDeck.sendMidi(status, midino, ledValue);
    }
};

/**
 * Actualiza los LEDs de banco de ambos lados.
 */
VersaDeck.updateAllBankLeds = function () {
    for (var side in VersaDeckConfig.side) {
        VersaDeck.updateSideBankLeds(side);
    }
};

/**
 * Conecta los LEDs de un control al deck activo de un lado.
 * @param {string} side         Lado del controlador ("a" o "b").
 * @param {string} group        Grupo de Mixxx activo.
 * @param {number} noteStatus   Byte de estado de nota del lado.
 * @param {string} profileName  Perfil de códigos MIDI del lado.
 * @param {string} functionName Nombre de la función en CONFIG.
 */
VersaDeck.addSideLed = function (side, group, noteStatus, profileName, functionName) {
    var midino = VersaDeckConfig.control[profileName][functionName];
    var key = VersaDeckConfig.mixxxKey.button[functionName];
    VersaDeck.addSideConnection(side, group, key, function (value) {
        VersaDeck.sendMidi(
            noteStatus,
            midino,
            value >= VersaDeckConfig.behavior.ledMinimum
                ? VersaDeckConfig.led.on
                : VersaDeckConfig.led.off
        );
    });
};

/**
 * Desconecta todas las salidas de un lado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.disconnectOutputs = function (side) {
    while (VersaDeck._outputs[side].length > 0) {
        var connection = VersaDeck._outputs[side].pop();
        if (connection && typeof connection.disconnect === "function") {
            connection.disconnect();
        }
    }
};

/**
 * Desconecta todas las salidas globales.
 */
VersaDeck.disconnectGlobalOutputs = function () {
    while (VersaDeck._globalOutputs.length > 0) {
        var connection = VersaDeck._globalOutputs.pop();
        if (connection && typeof connection.disconnect === "function") {
            connection.disconnect();
        }
    }
};

/**
 * Reconecta medidor VU, LEDs de cue/play/kills y LEDs de banco de un lado
 * al deck de Mixxx activo, según la capa y página actuales.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.connectOutputs = function (side) {
    VersaDeck.disconnectOutputs(side);

    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName];
    var group = VersaDeck.activeGroup(side);
    var layer = VersaDeck._layer;
    var page = VersaDeck._page[side];

    // Medidor VU del deck activo.
    VersaDeck.addSideConnection(side, group, "vu_meter", function (value) {
        VersaDeck.sendMidi(
            status.cc,
            VersaDeckConfig.control.vuMeter[profileName],
            VersaDeck.toMidiValue(value)
        );
    });

    // LEDs de cue, play y kills del deck activo.
    for (var i = 0; i < VersaDeckConfig.ledFollowers.length; i++) {
        VersaDeck.addSideLed(side, group, status.note, profileName, VersaDeckConfig.ledFollowers[i]);
    }

    if (layer === "decks") {
        // En capa Decks: conectar hotcue_X_status de cada bank para reflejar en LEDs.
        for (var bankNumber = 1; bankNumber <= 4; bankNumber++) {
            var statusKey = VersaDeck.hotcueStatusKeyForBank(bankNumber, page);
            var mixxxKey = VersaDeckConfig.mixxxKey.hotcue[statusKey];
            VersaDeck.addSideConnection(side, group, mixxxKey, (function (bn, pg) {
                return function (value) {
                    var midino = VersaDeckConfig.bank["bank" + bn];
                    var ledValue;
                    if (VersaDeck._shift[side]) {
                        // Shift activo: rojo fijo.
                        ledValue = VersaDeckConfig.bankLed.red.on;
                    } else if (value > 0.5) {
                        ledValue = pg === 1
                            ? VersaDeckConfig.bankLed.green.on
                            : VersaDeckConfig.bankLed.red.on;
                    } else {
                        // Hotcue vacío: blink verde/rojo según la página.
                        ledValue = pg === 1
                            ? VersaDeckConfig.bankLed.green.blink
                            : VersaDeckConfig.bankLed.red.blink;
                    }
                    VersaDeck.sendMidi(status.note, midino, ledValue);
                };
            })(bankNumber, page));
        }
    }
    // En capa General, los LEDs de banco dependen de los samplers (globales),
    // no de un lado en particular. Se manejan en connectGlobalOutputs().
};

/**
 * Conecta outputs globales: LEDs de banco para samples (capa General)
 * y estado de capa (Relay LED).
 */
VersaDeck.connectGlobalOutputs = function () {
    VersaDeck.disconnectGlobalOutputs();

    if (VersaDeck._layer === "general") {
        // Para cada sample 1-8, conectar track_loaded y play_indicator.
        for (var sampleNum = 1; sampleNum <= 8; sampleNum++) {
            var samplerGroup = "[Sampler" + sampleNum + "]";

            // track_loaded: encender/apagar LED verde del bank correspondiente.
            VersaDeck.addGlobalConnection(
                samplerGroup,
                VersaDeckConfig.mixxxKey.sampler.trackLoaded,
                (function (sn) {
                    return function (value) {
                        // Determinar qué lado y bank corresponde a este sample.
                        var side = sn <= 4 ? "a" : "b";
                        var bankNumber = sn <= 4 ? sn : sn - 4;
                        var profileName = VersaDeckConfig.side[side].controls;
                        var status = VersaDeckConfig.status[profileName].note;
                        var midino = VersaDeckConfig.bank["bank" + bankNumber];
                        if (VersaDeck._shift[side]) {
                            // Shift activo: mantener el bank en rojo fijo.
                            VersaDeck.sendMidi(status, midino, VersaDeckConfig.bankLed.red.on);
                            return;
                        }
                        var ledValue = value > 0.5
                            ? VersaDeckConfig.bankLed.green.on
                            : VersaDeckConfig.led.off;
                        // Si estamos reproduciendo, usar blink en lugar de fijo.
                        if (ledValue !== VersaDeckConfig.led.off) {
                            var playing = engine.getValue(
                                "[Sampler" + sn + "]",
                                VersaDeckConfig.mixxxKey.sampler.playIndicator
                            );
                            if (playing > 0.5) {
                                ledValue = VersaDeckConfig.bankLed.green.blink;
                            }
                        }
                        VersaDeck.sendMidi(status, midino, ledValue);
                    };
                })(sampleNum)
            );

            // play_indicator: actualizar blink del LED del bank correspondiente.
            VersaDeck.addGlobalConnection(
                samplerGroup,
                VersaDeckConfig.mixxxKey.sampler.playIndicator,
                (function (sn) {
                    return function (value) {
                        var side = sn <= 4 ? "a" : "b";
                        var bankNumber = sn <= 4 ? sn : sn - 4;
                        var profileName = VersaDeckConfig.side[side].controls;
                        var status = VersaDeckConfig.status[profileName].note;
                        var midino = VersaDeckConfig.bank["bank" + bankNumber];
                        if (VersaDeck._shift[side]) {
                            // Shift activo: mantener el bank en rojo fijo.
                            VersaDeck.sendMidi(status, midino, VersaDeckConfig.bankLed.red.on);
                            return;
                        }
                        var loaded = engine.getValue(
                            "[Sampler" + sn + "]",
                            VersaDeckConfig.mixxxKey.sampler.trackLoaded
                        );
                        if (loaded > 0.5 && value > 0.5) {
                            VersaDeck.sendMidi(
                                status,
                                midino,
                                VersaDeckConfig.bankLed.green.blink
                            );
                        } else if (loaded > 0.5) {
                            VersaDeck.sendMidi(
                                status,
                                midino,
                                VersaDeckConfig.bankLed.green.on
                            );
                        }
                    };
                })(sampleNum)
            );
        }
    }

};

// ============================================================================
// Inicialización del mapping.
// ============================================================================
VersaDeck.init = function (id, debugging) {
    VersaDeck._debugging = !!debugging;
    VersaDeck.debug("VersaDeck: init (id=" + id + ", debugging=" + debugging + ")");

    VersaDeck.buildControlIndex();
    VersaDeck.buildBankMaps();

    // Estado inicial: cada lado arranca en U1, capa General, página 1.
    VersaDeck._source = { a: "u1", b: "u1" };
    VersaDeck._layer = "general";
    VersaDeck._page = { a: 1, b: 1 };
    VersaDeck._shift = { a: false, b: false };
    VersaDeck._lastParameterValue = { a: {}, b: {} };

    for (var side in VersaDeckConfig.side) {
        VersaDeck.connectOutputs(side);
        VersaDeck.updateSourceLeds(side);
        VersaDeck.updateButton0DLed(side);
        // LED TAP: parpadea al ritmo del deck activo.
        VersaDeck.startTapBlink(side);
    }

    VersaDeck.connectGlobalOutputs();
    VersaDeck.updateRelayLed();
    VersaDeck.updateAllBankLeds();

    VersaDeck.debug("VersaDeck: inicializado.");
};

// ============================================================================
// Cierre del mapping.
// ============================================================================
VersaDeck.shutdown = function () {
    VersaDeck.debug("VersaDeck: shutdown");

    // Detener todos los parpadeos activos antes de apagar LEDs.
    VersaDeck.stopAllBlinks();

    for (var side in VersaDeckConfig.side) {
        VersaDeck.disconnectOutputs(side);
        // Detener el parpadeo del TAP y soltar su conexión al BPM.
        VersaDeck.stopTapBlink(side);

        var profileName = VersaDeckConfig.side[side].controls;
        var status = VersaDeckConfig.status[profileName];

        // Apagar medidor VU y LEDs de fuente del lado.
        VersaDeck.sendMidi(
            status.cc,
            VersaDeckConfig.control.vuMeter[profileName],
            VersaDeckConfig.led.off
        );
        VersaDeck.sendMidi(status.note, VersaDeckConfig.source.ledU1, VersaDeckConfig.led.off);
        VersaDeck.sendMidi(status.note, VersaDeckConfig.source.ledU2, VersaDeckConfig.led.off);
        // Apagar LEDs de banco del lado.
        for (var bankNumber = 1; bankNumber <= 4; bankNumber++) {
            VersaDeck.sendMidi(
                status.note,
                VersaDeckConfig.bank["bank" + bankNumber],
                VersaDeckConfig.led.off
            );
        }
        // Apagar LED de 0D y del TAP.
        VersaDeck.sendMidi(
            status.note,
            VersaDeckConfig.layer.button0D,
            VersaDeckConfig.led.off
        );
        VersaDeck.sendMidi(
            status.note,
            VersaDeckConfig.layer.shift,
            VersaDeckConfig.led.off
        );
    }

    VersaDeck.disconnectGlobalOutputs();

    // Apagar LED de Relay.
    VersaDeck.sendMidi(
        VersaDeckConfig.status.mixer.note,
        VersaDeckConfig.layer.relay,
        VersaDeckConfig.led.off
    );

    VersaDeck.debug("VersaDeck: finalizado.");
};
