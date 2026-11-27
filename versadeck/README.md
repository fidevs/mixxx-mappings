# American Audio VersaDeck → Mixxx 2.5.6
## Mapping inicial: mezcla básica

**Estado:** primera versión experimental para pruebas físicas  
**Plataforma objetivo:** Mixxx 2.5.6 / Windows 11  
**Controlador:** American Audio VersaDeck

## 1. Alcance de esta versión

Esta primera entrega implementa únicamente:

- Master Volume.
- Gain de los dos canales físicos.
- EQ High, Mid y Low de los dos canales físicos.
- Crossfader.
- Cue.
- Play / Pause.

Por ahora, el lado izquierdo controla `[Channel1]` y el lado derecho `[Channel2]`.
Esta es una base de dos canales físicos; todavía no implementa la selección ni el direccionamiento de Decks 3 y 4.

## 2. Archivos

- `American-Audio-VersaDeck.midi.xml`: mapping MIDI que Mixxx carga.
- `README.md`: alcance, tabla de asignaciones y procedimiento de prueba.

La estructura está organizada por secciones funcionales y por lado físico. Las siguientes funciones podrán añadirse en secciones nuevas sin reescribir las asignaciones existentes, salvo que las pruebas revelen una incompatibilidad.

## 3. Asignaciones MIDI utilizadas

Los números se basan en el capítulo **MIDI MAP** del manual VersaDeck, páginas impresas 37–39.

| Control físico | Destino Mixxx | Canal MIDI | Mensaje | Identificador |
|---|---|---:|---|---:|
| Gain izquierdo | `[Channel1] pregain` | 1 | CC | `0x11` |
| High izquierdo | `[Channel1] filterHigh` | 1 | CC | `0x12` |
| Mid izquierdo | `[Channel1] filterMid` | 1 | CC | `0x13` |
| Low izquierdo | `[Channel1] filterLow` | 1 | CC | `0x14` |
| Cue izquierdo | `[Channel1] cue_default` | 1 | Note | `1F` |
| Play/Pause izquierdo | `[Channel1] play` | 1 | Note | `20` |
| Gain derecho | `[Channel2] pregain` | 3 | CC | `0x21` |
| High derecho | `[Channel2] filterHigh` | 3 | CC | `0x22` |
| Mid derecho | `[Channel2] filterMid` | 3 | CC | `0x23` |
| Low derecho | `[Channel2] filterLow` | 3 | CC | `0x24` |
| Cue derecho | `[Channel2] cue_default` | 3 | Note | `1F` |
| Play/Pause derecho | `[Channel2] play` | 3 | Note | `20` |
| Master Volume | `[Master] gain` | 2 | CC | `0x31` |
| Crossfader | `[Master] crossfader` | 2 | CC | `0x30` |

### Canales MIDI

Según el manual, la configuración predeterminada es:

- Player 1 / Deck A: canal MIDI 1.
- Mixer central: canal MIDI 2.
- Player 2 / Deck B: canal MIDI 3.

En MIDI, los estados usados en este archivo son:

- `0x90`: Note On, canal 1.
- `0x92`: Note On, canal 3.
- `0xB0`: Control Change, canal 1.
- `0xB1`: Control Change, canal 2.
- `0xB2`: Control Change, canal 3.

## 4. Decisiones y límites deliberados

- Los controles físicos de Gain/EQ del lado izquierdo se asignan inicialmente a Deck 1.
- Los controles físicos de Gain/EQ del lado derecho se asignan inicialmente a Deck 2.
- El Master Volume y Crossfader afectan al mezclador global de Mixxx.
- No se han agregado LEDs de salida en esta etapa.
- No se han agregado funciones de Kill, EQ Zero, efectos, filtros por Jog ni controles adicionales.
- No se ha agregado todavía lógica JavaScript. Para este alcance inicial se utiliza el formato XML de asignación directa de Mixxx.
- Esta versión no pretende resolver todavía el uso de cuatro decks.

## 5. Instalación en Windows 11

1. Cierra Mixxx.
2. Abre la carpeta de mappings de controladores de Mixxx. En Windows normalmente se encuentra dentro de `Documents\Mixxx\controllers`.
3. Copia `American-Audio-VersaDeck.midi.xml` en esa carpeta.
4. Conecta y enciende la VersaDeck.
5. Abre Mixxx.
6. Entra a **Preferences → Controllers**.
7. Selecciona **American Audio VersaDeck** y activa el mapping.
8. Comprueba que el dispositivo de entrada esté habilitado. La salida MIDI puede permanecer deshabilitada en esta primera etapa porque todavía no se implementa feedback LED.

Si Mixxx no muestra el nombre del controlador, revisa que el archivo tenga exactamente la extensión `.midi.xml` y esté en la carpeta correcta.

## 6. Plan de pruebas

Realiza las pruebas con el volumen de salida bajo y sin amplificación a niveles altos.

### Prueba A — Mezclador global

- [ ] Mover Master Volume y comprobar que cambia el nivel Master de Mixxx.
- [ ] Mover Crossfader de extremo a extremo.
- [ ] Confirmar que el extremo izquierdo favorece el Deck 1 y el derecho el Deck 2.

### Prueba B — Canal izquierdo / Deck 1

- [ ] Mover Gain izquierdo y confirmar que solo cambia el Gain de Deck 1.
- [ ] Mover High, Mid y Low izquierdos, uno a la vez.
- [ ] Confirmar que cada knob modifica la banda correcta.
- [ ] Presionar Cue izquierdo y verificar su comportamiento.
- [ ] Presionar Play/Pause izquierdo y verificar inicio/pausa.

### Prueba C — Canal derecho / Deck 2

- [ ] Repetir las pruebas anteriores para el lado derecho.
- [ ] Confirmar que ningún control del lado derecho modifica Deck 1.

### Prueba D — Robustez

- [ ] Mover los controles lentamente y luego a lo largo de todo su recorrido.
- [ ] Comprobar que no hay saltos inesperados al iniciar Mixxx.
- [ ] Comprobar que Cue no queda activado al soltar el botón.
- [ ] Comprobar que Play/Pause responde una sola vez por pulsación.

## 7. Cómo diagnosticar un control que no responde

No cambies números MIDI al azar.

1. Activa el registro MIDI de Mixxx (opción de depuración del controlador, si está disponible en la compilación instalada).
2. Acciona un solo control físico.
3. Anota el mensaje recibido: estado, canal, número de nota/CC y valor.
4. Compara el mensaje con la tabla de este README.
5. Corrige únicamente el `<control>` correspondiente en el XML.
6. Guarda el archivo y vuelve a cargar el mapping.

Para botones, registra tanto la pulsación como la liberación. Para knobs/faders, registra el rango completo de valores.

## 8. Próximas ampliaciones

Cada etapa debe mantener este enfoque incremental:

1. Confirmar y corregir las asignaciones de esta versión.
2. Añadir feedback LED para los controles que lo permitan.
3. Incorporar controles adicionales de reproducción.
4. Diseñar el direccionamiento de Decks 1–4 sin romper la mezcla básica.
5. Añadir funciones de biblioteca, Jog Wheel, loops, Hot Cues y Samplers en módulos separados.

No añadir una función nueva hasta que las pruebas de la etapa actual estén documentadas.

## 9. Referencias

- Manual American Audio VersaDeck, capítulo MIDI MAP, páginas impresas 37–39.
- Manual Mixxx 2.5, apartado Mixxx Controls.
- Wiki oficial de Mixxx: MIDI Controller Mapping File Format y MIDI Scripting.
