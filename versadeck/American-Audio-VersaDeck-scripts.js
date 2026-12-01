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
 * Toda la configuración (códigos MIDI, grupos, canales, valores de LED y
 * banderas de comportamiento) vive en el bloque CONFIG, al principio de este
 * archivo. Corregir o actualizar un código MIDI requiere editar un solo lugar.
 *
 * NOTA: los códigos MIDI abajo están transcritos del manual del VersaDeck y
 * deben verificarse con una captura MIDI real de la unidad física antes de
 * confiar en ellos en producción.
 */

// ============================================================================
// CONFIG — centralice aquí códigos MIDI, grupos, canales, LEDs y banderas.
// ============================================================================
var VersaDeckConfig = {

    // Canales MIDI del VersaDeck (canal 1 = Deck A, canal 3 = Deck B,
    // canal 2 = mezclador central). Verificar en la unidad física.
    channel: {
        deck1: 1,
        deck2: 3,
        mixer: 2
    },

    // Byte de estado MIDI por canal y tipo de mensaje.
    // El nibble bajo codifica el canal menos uno (canal 1 -> 0x0, canal 2 -> 0x1, etc.).
    // 0x9x = nota (botones), 0xBx = control change (faders/perillas).
    status: {
        deck1: { note: 0x90, cc: 0xB0 },
        deck2: { note: 0x92, cc: 0xB2 },
        mixer: { note: 0x91, cc: 0xB1 }
    },

    // Grupos de Mixxx a los que apuntan los controles de cada deck.
    group: {
        deck1: "[Channel1]",
        deck2: "[Channel2]",
        master: "[Master]"
    },

    // Números de control (CC / nota MIDI) por función y deck.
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
        mixer: {
            crossfader:   0x30,   // Crossfader
            masterGain:   0x31,   // Master Volume
            headGain:     0x33,   // Volumen de audífonos
            headMix:      0x34    // Mezcla Cue / Master en audífonos
        },

        // Medidores VU (salida de Mixxx hacia el controlador).
        vuMeter: {
            deck1: 0x01,
            deck2: 0x01
        }
    },

    // Valores de LED enviados por MIDI.
    led: {
        off: 0x00,
        on:  0x7F
    },

    // Banderas de comportamiento.
    behavior: {
        // Valor mínimo (escala 0-1 de Mixxx) a partir del cual un LED Kill
        // se considera encendido. Usado por los outputs del XML.
        killLedMinimum: 0.5
    }
};

// ============================================================================
// Objeto del controlador.
// ============================================================================
var VersaDeck = {};

// Conexiones de salida (feedback de Mixxx al controlador).
// Se guardan para poder desconectarlas en shutdown().
VersaDeck._connections = [];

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
 * Registra una conexión de salida y la guarda para poder desconectarla luego.
 * @param {string}    group    Grupo de Mixxx (ej. "[Channel1]").
 * @param {string}    key      Clave del control (ej. "vu_meter").
 * @param {function}  callback Función invocada con el valor del control.
 * @return {object} Objeto de conexión devuelto por engine.makeConnection.
 */
VersaDeck.addOutputConnection = function (group, key, callback) {
    var connection = engine.makeConnection(group, key, callback);
    VersaDeck._connections.push(connection);
    return connection;
};

// ============================================================================
// Inicialización del mapping.
// ============================================================================
VersaDeck.init = function (id, debugging) {
    console.log("VersaDeck: init (id=" + id + ", debugging=" + debugging + ")");

    // --- Salidas: medidores VU por deck (feedback Mixxx -> controlador) ---

    // Deck 1: canal 1 (CC 0xB0), medidor en CC 0x01.
    VersaDeck.addOutputConnection(
        VersaDeckConfig.group.deck1,
        "vu_meter",
        function (value) {
            VersaDeck.sendMidi(
                VersaDeckConfig.status.deck1.cc,
                VersaDeckConfig.control.vuMeter.deck1,
                VersaDeck.toMidiValue(value)
            );
        }
    );

    // Deck 2: canal 3 (CC 0xB2), medidor en CC 0x01.
    VersaDeck.addOutputConnection(
        VersaDeckConfig.group.deck2,
        "vu_meter",
        function (value) {
            VersaDeck.sendMidi(
                VersaDeckConfig.status.deck2.cc,
                VersaDeckConfig.control.vuMeter.deck2,
                VersaDeck.toMidiValue(value)
            );
        }
    );

    console.log("VersaDeck: inicializado.");
};

// ============================================================================
// Cierre del mapping.
// ============================================================================
VersaDeck.shutdown = function () {
    console.log("VersaDeck: shutdown");

    // Apagar los medidores VU del controlador.
    VersaDeck.sendMidi(
        VersaDeckConfig.status.deck1.cc,
        VersaDeckConfig.control.vuMeter.deck1,
        VersaDeckConfig.led.off
    );
    VersaDeck.sendMidi(
        VersaDeckConfig.status.deck2.cc,
        VersaDeckConfig.control.vuMeter.deck2,
        VersaDeckConfig.led.off
    );

    // Desconectar todas las salidas registradas.
    while (VersaDeck._connections.length > 0) {
        var connection = VersaDeck._connections.pop();
        if (connection && typeof connection.disconnect === "function") {
            connection.disconnect();
        }
    }

    console.log("VersaDeck: finalizado.");
};
