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

    // Cada lado físico del controlador y los dos decks de Mixxx a los que
    // puede apuntar. `controls` es el perfil de códigos MIDI de ese lado.
    side: {
        a: { channel: 1, u1: "[Channel1]", u2: "[Channel3]", controls: "deck1" },
        b: { channel: 3, u1: "[Channel2]", u2: "[Channel4]", controls: "deck2" }
    },

    // Botón SOURCE de cada lado y sus LEDs de fuente.
    // U1 es el LED propio del botón SOURCE; U2 es el LED auxiliar del manual.
    // Verificar ambos en la unidad física antes de confiar en ellos.
    source: {
        note: 0x06,
        ledU1: 0x06,
        ledU2: 0x2C
    },

    // Grupos de Mixxx fijos (el mixer central no depende del deck activo).
    group: {
        master: "[Master]"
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
        }
    },

    // Controles con LED que deben seguir al deck activo del lado.
    ledFollowers: ["cueDefault", "play", "killHigh", "killMid", "killLow"],

    // Comportamiento de cada botón al pulsar/liberar:
    //   "toggle"    -> Mixxx alterna con cada escritura de 1 (play).
    //   "switch"    -> el script alterna leyendo el valor actual (kills).
    //   "momentary" -> 1 al pulsar y 0 al soltar (cue, CUP).
    buttonMode: {
        play: "toggle",
        killHigh: "switch",
        killMid: "switch",
        killLow: "switch",
        cueDefault: "momentary",
        cuePlay: "momentary"
    },

    // Valores de LED enviados por MIDI.
    led: {
        off: 0x00,
        on:  0x7F
    },

    // Banderas de comportamiento.
    behavior: {
        // Valor mínimo (escala 0-1 de Mixxx) a partir del cual un LED
        // se considera encendido.
        ledMinimum: 0.5
    }
};

// ============================================================================
// Objeto del controlador.
// ============================================================================
var VersaDeck = {};

// Deck de Mixxx activo por lado del controlador ("u1" o "u2").
VersaDeck._source = { a: "u1", b: "u1" };

// Índice control MIDI -> clave de Mixxx, construido desde CONFIG en init().
VersaDeck._index = {};

// Conexiones de salida por lado, para poder reconectarlas al cambiar de deck.
VersaDeck._outputs = { a: [], b: [] };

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
            for (var fn in VersaDeckConfig.mixxxKey[kind]) {
                index[kind][profile[fn]] = fn;
            }
        }
        VersaDeck._index[side] = index;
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
    engine.setParameter(
        VersaDeck.activeGroup(side),
        VersaDeckConfig.mixxxKey.parameter[fn],
        value / 127
    );
};

/**
 * Botones de transporte y kills. El comportamiento depende de `buttonMode`:
 * "toggle" y "switch" solo actúan al pulsar; "momentary" también al soltar.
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
    var mode = VersaDeckConfig.buttonMode[fn];
    var targetGroup = VersaDeck.activeGroup(side);
    var key = VersaDeckConfig.mixxxKey.button[fn];

    if (mode === "momentary") {
        engine.setValue(targetGroup, key, isPress ? 1 : 0);
        return;
    }

    if (!isPress) {
        return;
    }

    if (mode === "switch") {
        // Mixxx no alterna estos controles: se escribe el valor contrario.
        engine.setValue(targetGroup, key, engine.getValue(targetGroup, key) > 0.5 ? 0 : 1);
    } else {
        engine.setValue(targetGroup, key, 1);
    }
};

/**
 * Botón SOURCE: alterna el lado entre U1 y U2 y actualiza LEDs y salidas.
 * Solo actúa en la pulsación (valor 0 es la liberación).
 */
VersaDeck.sourceButton = function (channel, control, value, status, group) {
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
    // makeConnection no emite el valor actual al conectar: se envía una vez
    // para que VU y LEDs no conserven el estado del deck anterior.
    callback(engine.getValue(group, key));
    return connection;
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
 * Reconecta medidor VU y LEDs de un lado al deck de Mixxx activo.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.connectOutputs = function (side) {
    VersaDeck.disconnectOutputs(side);

    var profileName = VersaDeckConfig.side[side].controls;
    var status = VersaDeckConfig.status[profileName];
    var group = VersaDeck.activeGroup(side);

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
};

// ============================================================================
// Inicialización del mapping.
// ============================================================================
VersaDeck.init = function (id, debugging) {
    console.log("VersaDeck: init (id=" + id + ", debugging=" + debugging + ")");

    VersaDeck.buildControlIndex();

    // Estado inicial: cada lado arranca en U1.
    VersaDeck._source = { a: "u1", b: "u1" };

    for (var side in VersaDeckConfig.side) {
        VersaDeck.connectOutputs(side);
        VersaDeck.updateSourceLeds(side);
    }

    console.log("VersaDeck: inicializado.");
};

// ============================================================================
// Cierre del mapping.
// ============================================================================
VersaDeck.shutdown = function () {
    console.log("VersaDeck: shutdown");

    for (var side in VersaDeckConfig.side) {
        VersaDeck.disconnectOutputs(side);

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
    }

    console.log("VersaDeck: finalizado.");
};
