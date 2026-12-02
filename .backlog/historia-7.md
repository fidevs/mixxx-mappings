## Historia
Como DJ, quiero 8 hotcues por deck con control por capas (General/Decks) y paginación de Banks, para saltar a puntos guardados y disparar samples globales desde cualquier deck.

## Criterios de aceptación
### Relay y capas
- [ ] Given el mapping cargado, cuando enciendo el controlador, entonces la capa activa es General.
- [ ] Given la capa General activa, cuando presiono el botón Relay, entonces se activa la capa Decks.
- [ ] Given la capa Decks activa, cuando presiono el botón Relay, entonces se activa la capa General.

### Capa General (samples globales)
- [ ] Given la capa General activa, cuando presiono un Bank (1-8), entonces se dispara el sample correspondiente en orden izquierda a derecha, sin importar el deck activo.
- [ ] Given un sample con audio cargado y la capa General activa, entonces el LED verde de su Bank correspondiente está encendido.
- [ ] Given un sample sin audio y la capa General activa, entonces el LED de su Bank correspondiente está apagado.
- [ ] Given un sample reproduciéndose y la capa General activa, entonces el LED de su Bank correspondiente está en Blink.

### Capa Decks (hotcues por deck)
- [ ] Given la capa Decks activa y un deck seleccionado, cuando presiono un Bank en ese deck, entonces se activa el hotcue correspondiente de ese deck.
- [ ] Given la capa Decks activa y la página 1 de hotcues en un deck, cuando presiono un Bank, entonces se activa el hotcue 1-4 de ese deck y su LED verde está encendido si tiene hotcue configurado.
- [ ] Given la capa Decks activa y la página 2 de hotcues en un deck, cuando presiono un Bank, entonces se activa el hotcue 5-8 de ese deck y su LED rojo está encendido si tiene hotcue configurado.
- [ ] Given un Bank sin hotcue configurado en el número correspondiente y la capa Decks activa, entonces su LED está apagado.
- [ ] Given el botón 0D presionado en un deck, entonces se alterna entre página 1 (HotCues 1-4) y página 2 (HotCues 5-8) de ese deck.
- [ ] Given el botón 0D, entonces su LED está siempre encendido.
- [ ] Given cambio de deck activo, entonces los estados y LEDs de los Banks se actualizan para reflejar el nuevo deck.

### Modo Shift (quitar hotcue)
- [ ] Given la capa Shift activada y un Bank con hotcue asignado en el deck activo, cuando se presiona ese Bank, entonces se quita la marca de hotcue de ese número en el deck correspondiente, respetando la paginación actual.

## Plan
- Añadir al XML los controles Bank (códigos 08-0B de cada lado) y el botón Relay (0x37) y botón 0D (0x0D) con `<Script-Binding/>`.
- Extender `VersaDeckConfig` con la capa activa, página de hotcue por lado, códigos de Bank/Relay/0D, y claves de Mixxx para hotcue y sample.
- Implementar handler de Relay que alterne entre capa General y capa Decks.
- Implementar handler de Bank que, según la capa activa, dispare sample global o active/quite hotcue del deck activo.
- Implementar paginación con botón 0D por lado (página 1 = hotcues 1-4, página 2 = hotcues 5-8).
- Conectar LEDs de Bank: verde en página 1, rojo en página 2, siempre encendido el LED de 0D, encendido/apagado/blink según estado de sample o presencia de hotcue.
- Actualizar estados de Banks al cambiar de deck (U1/U2).
- Probar con el controlador físico: cambio de capa, paginación, hotcues por deck, samples globales, shift para quitar hotcue.

## Fuera de alcance
- Crear/guardar hotcues o samples nuevos (solo activar/quitar existentes).
- Bucles, jog wheel, pitch, PFL, biblioteca, crossfader (historias posteriores).
- Verificación de códigos MIDI con captura real del hardware (responsabilidad del usuario).

## Sugerencias (opcional)
- Mantener la capa y la página por lado en `VersaDeck._layer` y `VersaDeck._page`, resueltas en tiempo de ejecución al manejar cada Bank.
