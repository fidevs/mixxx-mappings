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
            killLow:      0x26,   // EQ Kill Low
            loopIn:       0x02,   // IN: divide el bucle (loop_halve)
            loopOut:      0x03,   // OUT: duplica el bucle (loop_double)
            reloop:       0x04,   // RELOOP: pulso corto activa; largo entra en HOLD
            folder:       0x17,   // FOLDER encoder: navega sidebar; en HOLD ajusta beatloop_size
            folderSearchPress: 0x05, // Folder Search: pulsación (expande/colapsa sidebar)
            trackSearch:  0x16,   // Track Search: giro (navega la tabla de pistas)
            trackSearchPress: 0x01, // Track Search: pulsación (carga pista en deck activo)
            jog:          0x18    // Jog wheel: navegación por la pista (CC relativo)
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
            killLow:      0x26,
            loopIn:       0x02,   // IN: divide el bucle (loop_halve)
            loopOut:      0x03,   // OUT: duplica el bucle (loop_double)
            reloop:       0x04,   // RELOOP: pulso corto activa; largo entra en HOLD
            folder:       0x27,   // FOLDER encoder: navega sidebar; en HOLD ajusta beatloop_size
            folderSearchPress: 0x05, // Folder Search: pulsación (expande/colapsa sidebar)
            trackSearch:  0x26,   // Track Search: giro (navega la tabla de pistas)
            trackSearchPress: 0x01, // Track Search: pulsación (carga pista en deck activo)
            jog:          0x28    // Jog wheel: navegación por la pista (CC relativo)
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
        },
        // Controles de bucle. No pasan por deckButton: los usan los handlers
        // de loop, que resuelven el grupo activo en tiempo de ejecución.
        loop: {
            beatloopSize:     "beatloop_size",
            loopHalve:        "loop_halve",
            loopDouble:       "loop_double",
            beatloopActivate: "beatloop_activate"
        },
        // Jog: navegación por posición absoluta.
        jog: {
            position: "playposition",
            duration: "duration"
        },
        // Biblioteca: la navegación es global ([Playlist]); la carga apunta
        // al deck activo del lado, resuelto por SOURCE.
        library: {
            selectSidebar:     "SelectPlaylist",
            selectTrack:       "SelectTrackKnob",
            toggleSidebarItem: "ToggleSelectedSidebarItem",
            loadSelectedTrack: "LoadSelectedTrack"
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

    // Jog wheel: navegación por la pista con seek absoluto, sin scratch.
    // La captura MIDI real confirma CC relativo centrado en 0x40:
    //   0x41-0x43 avanzar (+1..+3), 0x3F/0x3E/0x3D retroceder (-1..-3).
    jog: {
        // Invertir el sentido si el hardware lo envía al revés.
        invert: false,

        // Segundos de pista que avanza/retrocede cada unidad de delta.
        // Ajustar tras probar: mayor = navegación más rápida.
        seekSecondsPerDelta: 0.1,

        // Delta máximo aceptado por mensaje (la unidad envía hasta ±3).
        maxDelta: 3,

        // Tiempo sin ticks tras el cual se cierra el gesto y se vuelve a
        // sincronizar con la posición real del deck en el próximo giro.
        gestureTimeoutMs: 250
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

    // LEDs del hardware del VersaDeck que NO están controlados por ningún
    // control definido en el mapping XML ni por una conexión de salida del
    // script. Se encienden al iniciar y el script no los toca después,
    // salvo que se añada un control para ellos. Los LEDs ya controlados
    // (source, bancos, cue, play, kills, TAP, 0D, relay) no se incluyen.
    // Códigos tomados de versadeck/docs/Referencia_Tecnica_MIDI_American_Audio_VersaDeck.md
    // (secciones 3.1/3.2 controles SW/LED y 3.4 LEDs auxiliares).
    // Verificar con captura MIDI real antes de confiar en producción.
    uncontrolledLeds: {
        // Mismos códigos en ambos decks; el canal MIDI lo da el status de nota de cada lado.
        deck: [
            0x02, // IN
            0x03, // OUT
            0x04, // Reloop
            0x07, // Save
            0x0C, // Clear
            0x0E, // Time X / Parameter
            0x0F, // Echo
            0x10, // Flanger
            0x11, // Hold
            0x12, // Filter
            0x13, // Skid
            0x14, // Ratio Y / Parameter
            0x15, // %/16 / Pitch Percentage
            0x18, // A.Cue Scratch
            0x19, // Vinyl
            0x1A, // CDJ
            0x1D, // Símbolo circular / disco
            0x2D, // LED auxiliar "10"
            0x2E  // LED auxiliar "6"
        ]
    },

    // Banderas de comportamiento.
    behavior: {
        // Valor mínimo (escala 0-1 de Mixxx) a partir del cual un LED
        // se considera encendido.
        ledMinimum: 0.5,

        // Intervalo (ms) del parpadeo de LEDs. Se usa para blink de Relay,
        // 0D y cualquier otro LED que parpadee.
        blinkIntervalMs: 500,

        // Tiempo (ms) que hay que mantener RELOOP para entrar en HOLD.
        reloopHoldThresholdMs: 200,

        // Límites del tamaño de bucle ajustable con el knob FOLDER.
        loopSizeMax: 64,
        loopSizeMin: 0.03125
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

// Estado HOLD de RELOOP por lado: mientras está activo, el knob FOLDER
// ajusta beatloop_size en lugar de activar un bucle.
VersaDeck._reloopHold = { a: false, b: false };

// Timer de detección de HOLD de RELOOP por lado (null = sin timer).
VersaDeck._reloopHoldTimer = { a: null, b: null };

// Estado del jog por lado: posición acumulada del gesto y timer de cierre.
VersaDeck._jogTarget = { a: null, b: null };
VersaDeck._jogTimer = { a: null, b: null };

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
        // Solo estas dos ramas se resuelven con lookupFunction; el resto
        // (hotcue, sampler, loop) se maneja aparte.
        var kinds = ["parameter", "button"];
        for (var k = 0; k < kinds.length; k++) {
            var kind = kinds[k];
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
 * Cancela el timer de detección de HOLD de RELOOP de un lado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.stopReloopHoldTimer = function (side) {
    var timerId = VersaDeck._reloopHoldTimer[side];
    if (timerId) {
        engine.stopTimer(timerId);
        VersaDeck._reloopHoldTimer[side] = null;
    }
};

/**
 * Botones de bucle. Actúa solo en la pulsación (salvo RELOOP, que necesita
 * el release para distinguir pulsación corta de HOLD) y sobre el deck activo
 * del lado, ignorando el grupo fijo del XML.
 * Handler declarado con Script-Binding en el XML.
 */
VersaDeck.deckLoop = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];
    var targetGroup = VersaDeck.activeGroup(side);
    var isPress = value >= 0x40;

    if (control === profile.reloop) {
        if (isPress) {
            // Arrancar el timer que decide si la pulsación es HOLD.
            VersaDeck.stopReloopHoldTimer(side);
            VersaDeck._reloopHoldTimer[side] = engine.beginTimer(
                VersaDeckConfig.behavior.reloopHoldThresholdMs,
                function () {
                    VersaDeck._reloopHold[side] = true;
                    VersaDeck._reloopHoldTimer[side] = null;
                },
                true
            );
        } else if (VersaDeck._reloopHold[side]) {
            // Release tras HOLD: cancelar el timer (ya disparado) y salir del
            // modo ajuste, sin activar bucle.
            VersaDeck.stopReloopHoldTimer(side);
            VersaDeck._reloopHold[side] = false;
        } else {
            // Pulsación corta: cancelar el timer y activar el bucle actual.
            VersaDeck.stopReloopHoldTimer(side);
            engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.loop.beatloopActivate, 1);
        }
        return;
    }

    if (!isPress) {
        return;
    }

    if (control === profile.loopIn) {
        // IN sin shift: divide el tamaño del bucle a la mitad.
        engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.loop.loopHalve, 1);
    } else if (control === profile.loopOut) {
        // OUT sin shift: duplica el tamaño del bucle.
        engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.loop.loopDouble, 1);
    }
};

/**
 * Knob Folder Search. Sin RELOOP en HOLD navega la barra lateral de la
 * biblioteca (global, no por deck). Con RELOOP en HOLD, cada paso del
 * encoder relativo ajusta beatloop_size del deck activo.
 * Handler declarado con Script-Binding en el XML.
 */
VersaDeck.folderKnob = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];
    if (control !== profile.folder) {
        return;
    }

    // 0x40 es el centro del encoder relativo: no representa giro.
    if (value === 0x40) {
        return;
    }

    if (!VersaDeck._reloopHold[side]) {
        // Sin HOLD: mueve la selección en la barra lateral de la biblioteca.
        engine.setValue(
            "[Playlist]",
            VersaDeckConfig.mixxxKey.library.selectSidebar,
            value > 0x40 ? 1 : -1
        );
        return;
    }

    var targetGroup = VersaDeck.activeGroup(side);
    var key = VersaDeckConfig.mixxxKey.loop.beatloopSize;
    var current = engine.getValue(targetGroup, key);
    var next;

    if (value > 0x40) {
        // Adelante: por debajo de 1 sube a 1; luego de uno en uno hasta 64.
        next = current < 1
            ? 1
            : Math.min(current + 1, VersaDeckConfig.behavior.loopSizeMax);
    } else if (current > 1) {
        // Atrás por encima de 1: decremento de uno en uno.
        next = current - 1;
    } else {
        // Atrás desde 1: divide entre 2 hasta el mínimo (1/32).
        next = Math.max(current / 2, VersaDeckConfig.behavior.loopSizeMin);
    }

    engine.setValue(targetGroup, key, next);
};

/**
 * Knob Track Search. Navega la pista destacada de la tabla de la biblioteca.
 * La navegación es global ([Playlist]); el canal solo identifica el lado.
 * Handler declarado con Script-Binding en el XML.
 */
VersaDeck.trackSearchKnob = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];
    if (control !== profile.trackSearch || value === 0x40) {
        return;
    }

    engine.setValue(
        "[Playlist]",
        VersaDeckConfig.mixxxKey.library.selectTrack,
        value > 0x40 ? 1 : -1
    );
};

/**
 * Pulsación de los knobs Folder Search y Track Search.
 * Folder Search expande/colapsa el ítem seleccionado de la barra lateral.
 * Track Search carga la pista destacada en el deck activo del lado
 * (resuelto por SOURCE), no en el deck inactivo.
 * Handler declarado con Script-Binding en el XML.
 */
VersaDeck.libraryButton = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    // Solo actuar en la pulsación; el release no hace nada.
    if (value < 0x40) {
        return;
    }

    var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];

    if (control === profile.folderSearchPress) {
        engine.setValue(
            "[Playlist]",
            VersaDeckConfig.mixxxKey.library.toggleSidebarItem,
            1
        );
    } else if (control === profile.trackSearchPress) {
        engine.setValue(
            VersaDeck.activeGroup(side),
            VersaDeckConfig.mixxxKey.library.loadSelectedTrack,
            1
        );
    }
};

/**
 * Detiene el timer que cierra el gesto de jog de un lado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.stopJogTimer = function (side) {
    if (VersaDeck._jogTimer[side]) {
        engine.stopTimer(VersaDeck._jogTimer[side]);
        VersaDeck._jogTimer[side] = null;
    }
};

/**
 * Limpia el estado del gesto de jog de un lado.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.clearJogGesture = function (side) {
    VersaDeck._jogTarget[side] = null;
};

/**
 * Cierra el gesto de jog de un lado: para el timer y limpia el acumulador.
 * @param {string} side Lado del controlador ("a" o "b").
 */
VersaDeck.finishJogGesture = function (side) {
    VersaDeck.stopJogTimer(side);
    VersaDeck.clearJogGesture(side);
};

/**
 * Jog wheel: navega por la pista con seek absoluto, sin scratch.
 * La captura real confirma CC relativo centrado en 0x40:
 *   0x41-0x43 avanzar (+1..+3), 0x3F/0x3E/0x3D retroceder (-1..-3).
 * El destino depende de SOURCE, por eso se resuelve el grupo activo del lado.
 * Handler declarado con Script-Binding en el XML.
 */
VersaDeck.jogWheel = function (channel, control, value, status, group) {
    var side = VersaDeck.sideForChannel(channel);
    if (!side) {
        return;
    }

    var profile = VersaDeckConfig.control[VersaDeckConfig.side[side].controls];
    if (control !== profile.jog) {
        return;
    }

    // Delta relativo centrado en 0x40; 0x40 no representa giro.
    var delta = value - 0x40;
    if (delta === 0) {
        return;
    }
    var maxDelta = VersaDeckConfig.jog.maxDelta;
    delta = Math.max(-maxDelta, Math.min(maxDelta, delta));
    if (VersaDeckConfig.jog.invert) {
        delta = -delta;
    }

    var targetGroup = VersaDeck.activeGroup(side);
    var duration = engine.getValue(targetGroup, VersaDeckConfig.mixxxKey.jog.duration);
    if (duration <= 0) {
        return;
    }

    // Primer tick del gesto: partir de la posición real del deck.
    if (VersaDeck._jogTarget[side] === null) {
        VersaDeck._jogTarget[side] = engine.getValue(
            targetGroup,
            VersaDeckConfig.mixxxKey.jog.position
        );
    }

    // Convertir el delta de ticks a fracción de pista y acumular.
    var step = (delta * VersaDeckConfig.jog.seekSecondsPerDelta) / duration;
    var target = Math.max(0, Math.min(1, VersaDeck._jogTarget[side] + step));
    VersaDeck._jogTarget[side] = target;

    // Escribir la posición. Mixxx solo procesa el último seek encolado por
    // buffer, así que no hace falta limitar la frecuencia de ticks.
    engine.setValue(targetGroup, VersaDeckConfig.mixxxKey.jog.position, target);

    // Reiniciar el timer que cierra el gesto al dejar de girar.
    VersaDeck.stopJogTimer(side);
    VersaDeck._jogTimer[side] = engine.beginTimer(
        VersaDeckConfig.jog.gestureTimeoutMs,
        function () {
            VersaDeck._jogTimer[side] = null;
            VersaDeck.clearJogGesture(side);
        },
        true
    );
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

    // Cerrar un gesto de jog en curso sobre el deck anterior antes de cambiar.
    VersaDeck.finishJogGesture(side);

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
 * Valor de LED de un bank en la capa Decks.
 * Shift activo -> rojo fijo; hotcue definido -> fijo; vacío -> blink.
 * @param {string} side  Lado del controlador ("a" o "b").
 * @param {number} page  Página de hotcue (1 o 2).
 * @param {number} isSet Valor de hotcue_X_status (0 = vacío).
 * @return {number} Valor MIDI del LED.
 */
VersaDeck.decksBankLedValue = function (side, page, isSet) {
    if (VersaDeck._shift[side]) {
        return VersaDeckConfig.bankLed.red.on;
    }
    if (isSet > 0.5) {
        return page === 1
            ? VersaDeckConfig.bankLed.green.on
            : VersaDeckConfig.bankLed.red.on;
    }
    return page === 1
        ? VersaDeckConfig.bankLed.green.blink
        : VersaDeckConfig.bankLed.red.blink;
};

/**
 * Valor de LED de un bank en la capa General (samples).
 * Shift activo -> rojo fijo; sin sample -> apagado; sonando -> blink; si no -> fijo.
 * @param {string} side    Lado del controlador ("a" o "b").
 * @param {number} loaded  Valor de track_loaded (0 = vacío).
 * @param {number} playing Valor de play_indicator (0 = detenido).
 * @return {number} Valor MIDI del LED.
 */
VersaDeck.generalBankLedValue = function (side, loaded, playing) {
    if (VersaDeck._shift[side]) {
        return VersaDeckConfig.bankLed.red.on;
    }
    if (loaded > 0.5) {
        return playing > 0.5
            ? VersaDeckConfig.bankLed.green.blink
            : VersaDeckConfig.bankLed.green.on;
    }
    return VersaDeckConfig.led.off;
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

    for (var bankNumber = 1; bankNumber <= 4; bankNumber++) {
        var midino = VersaDeckConfig.bank["bank" + bankNumber];
        var ledValue;

        if (layer === "general") {
            // Capa General: LED según si el sample tiene audio o se reproduce.
            var sampleNum = VersaDeck.sampleNumberForBank(side, bankNumber);
            var samplerGroup = "[Sampler" + sampleNum + "]";
            var loaded = engine.getValue(samplerGroup, VersaDeckConfig.mixxxKey.sampler.trackLoaded);
            var playing = loaded > 0.5
                ? engine.getValue(samplerGroup, VersaDeckConfig.mixxxKey.sampler.playIndicator)
                : 0;
            ledValue = VersaDeck.generalBankLedValue(side, loaded, playing);
        } else {
            // Capa Decks: LED según el estado del hotcue de la página actual.
            var statusKey = VersaDeck.hotcueStatusKeyForBank(bankNumber, page);
            var targetGroup = VersaDeck.activeGroup(side);
            var isSet = engine.getValue(targetGroup, VersaDeckConfig.mixxxKey.hotcue[statusKey]);
            ledValue = VersaDeck.decksBankLedValue(side, page, isSet);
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
                    VersaDeck.sendMidi(
                        status.note,
                        midino,
                        VersaDeck.decksBankLedValue(side, pg, value)
                    );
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
                        var playing = (!VersaDeck._shift[side] && value > 0.5)
                            ? engine.getValue("[Sampler" + sn + "]", VersaDeckConfig.mixxxKey.sampler.playIndicator)
                            : 0;
                        VersaDeck.sendMidi(
                            status,
                            midino,
                            VersaDeck.generalBankLedValue(side, value, playing)
                        );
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
                        var loaded = engine.getValue(
                            "[Sampler" + sn + "]",
                            VersaDeckConfig.mixxxKey.sampler.trackLoaded
                        );
                        // Sin sample cargado no se envía nada, salvo con Shift activo.
                        if (loaded <= 0.5 && !VersaDeck._shift[side]) {
                            return;
                        }
                        VersaDeck.sendMidi(
                            status,
                            midino,
                            VersaDeck.generalBankLedValue(side, loaded, value)
                        );
                    };
                })(sampleNum)
            );
        }
    }

};

// ============================================================================
// LEDs no controlados por el mapping.
// ============================================================================

/**
 * Enciende o apaga los LEDs del hardware que no están controlados por
 * ningún control definido en el mapping ni por una conexión de salida.
 * Los LEDs ya controlados (source, bancos, cue, play, kills, TAP, 0D,
 * relay) no se tocan.
 * @param {number} value Valor MIDI (0x00 off, 0x7F on).
 */
VersaDeck.setUncontrolledLeds = function (value) {
    var i;

    // LEDs de cada deck (mismo código, distinto canal de nota por lado).
    for (var side in VersaDeckConfig.side) {
        var profileName = VersaDeckConfig.side[side].controls;
        var status = VersaDeckConfig.status[profileName].note;
        var leds = VersaDeckConfig.uncontrolledLeds.deck;
        for (i = 0; i < leds.length; i++) {
            VersaDeck.sendMidi(status, leds[i], value);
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
    VersaDeck._reloopHold = { a: false, b: false };
    VersaDeck._reloopHoldTimer = { a: null, b: null };
    VersaDeck._lastParameterValue = { a: {}, b: {} };
    VersaDeck._jogTarget = { a: null, b: null };
    VersaDeck._jogTimer = { a: null, b: null };

    for (var side in VersaDeckConfig.side) {
        // Tamaño de bucle inicial de 2 pulsaciones en los 4 decks, aunque
        // todavía no estén seleccionados con SOURCE.
        engine.setValue(
            VersaDeckConfig.side[side].u1,
            VersaDeckConfig.mixxxKey.loop.beatloopSize,
            2
        );
        engine.setValue(
            VersaDeckConfig.side[side].u2,
            VersaDeckConfig.mixxxKey.loop.beatloopSize,
            2
        );

        VersaDeck.connectOutputs(side);
        VersaDeck.updateSourceLeds(side);
        VersaDeck.updateButton0DLed(side);
        // LED TAP: parpadea al ritmo del deck activo.
        VersaDeck.startTapBlink(side);
    }

    VersaDeck.connectGlobalOutputs();
    VersaDeck.updateRelayLed();
    VersaDeck.updateAllBankLeds();

    // Encender los LEDs del hardware que el mapping aún no controla.
    VersaDeck.setUncontrolledLeds(VersaDeckConfig.led.on);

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
        // Detener el timer de HOLD de RELOOP y salir del modo ajuste.
        VersaDeck.stopReloopHoldTimer(side);
        VersaDeck._reloopHold[side] = false;

        // Cerrar cualquier gesto de jog en curso.
        VersaDeck.finishJogGesture(side);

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

    // Apagar los LEDs no controlados que se encendieron en init().
    VersaDeck.setUncontrolledLeds(VersaDeckConfig.led.off);

    VersaDeck.debug("VersaDeck: finalizado.");
};
