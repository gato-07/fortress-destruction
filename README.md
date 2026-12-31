# FORTRESS DESTRUCTION

Juego web 2D en pixel art. Dos equipos, una fortaleza en cada extremo del mapa y un objetivo: destruir el núcleo rival. Todo el terreno se destruye píxel a píxel, los edificios se derrumban si pierden su apoyo y los soldados son ragdolls que se pueden desmembrar.

TypeScript + Canvas 2D + Vite. La física es propia y el audio se sintetiza con Web Audio, así que no hay imágenes ni sonidos externos.

## Ejecutar

Necesita Node 22.18 o posterior, y teclado y ratón para jugar.

```bash
npm install
npm run dev      # desarrollo
npm test
npm run build && npm start   # producción en http://localhost:8080
```

Es una web estática: basta con publicar `dist/` (en Vercel, la configuración por defecto de Vite). No hay servidor propio.

## Jugar online

Un jugador crea la sala y comparte el código de 4 letras; los demás se unen con él. La partida va directamente entre navegadores (WebRTC) y la sala vive en la pestaña del anfitrión: si la cierra, se acaba para todos.

Para que los navegadores se encuentren se usa el servicio público y gratuito de [PeerJS](https://peerjs.com); la partida no pasa por él. Algunas redes (empresas, universidades, ciertos datos móviles) bloquean las conexiones directas; ahí haría falta un servidor TURN propio.

Cada equipo elige su fortaleza en la sala, y cualquiera de sus jugadores puede cambiarla antes de cada partida. El anfitrión solo decide la del rival si allí no hay personas.

## Controles

| Acción | Tecla |
| --- | --- |
| Moverse / saltar / bajar | `A` `D` / `W` o `Espacio` / `S` |
| Escaleras de mano | `W` sube, `S` baja; dirección y salto para soltarse |
| Mochila cohete (se compra) | Mantener salto en el aire |
| Disparar / cavar | Clic izquierdo / clic derecho o `Mayús` |
| Armas | `1`–`0`, rueda, `Q` |
| Recargar, granada, detonar C4 | `R`, `G`, `E` |
| Construir | `C`; clic coloca, rueda o números eligen, `T` gira |
| Usar una máquina o un vehículo, y salir | `F` |
| Mandar a los bots | `V`; `1`–`4` eligen la orden, la rueda a quién, y un clic (también en el minimapa) el sitio |
| Dejarse caer | `X` |
| Tienda, zoom, marcador, pausa | `B`, `Z`, `Tab`, `Esc` |

## Reglas

- **Núcleo**: si cae, pierdes. Con los dos generadores en pie solo recibe el 20 % del daño; con uno, el 50 %.
- **Bóveda**: +3 de oro por segundo; si la destruyen, cada rival cobra 250. **Cuartel**: acorta la reaparición. **Torretas**: se pueden reconstruir.
- **Oro**: ingreso pasivo, bajas, demolición, vetas del subsuelo y cajas en paracaídas.
- **Tienda**: dentro de tu fortaleza o mientras esperas a reaparecer. Lo comprado se conserva al morir, salvo casco y chaleco.
- **Munición**: las armas especiales tienen una reserva limitada. El arma nunca se pierde: cuando se agota, la tienda la rellena por el 30 % de su precio. Las armas básicas tienen munición infinita.
- **Mochila cohete**: cuesta 2000 de oro. Los disparos por la espalda, las explosiones y el fuego la dañan; si revienta, hay que comprar otra. Morir no la quita.
- **Ruinas**: entre las fortalezas hay torres, casas, un torreón con puentes y una galería subterránea con oro. No son de nadie y dan altura y cobertura.
- **Muerte súbita** a los 8 minutos: caen los escudos, los núcleos se desgastan y llueven meteoritos.

## Construcción

Se construye en cualquier sitio, a menos de 130 px del soldado y con apoyo. Las estructuras son terreno: se rompen, arden y se derrumban igual que las fortalezas, y el kit de reparación las rehace.

- **Estructuras**: muros de madera, hormigón y acero, pasarela, losa, rampa, escalera de mano, pilar, puerta y fortín.
- **Máquinas** (con máximo por equipo): cañón de bala humana, mortero fijo, ametralladora fija, torreta automática, extractor de oro y trampolín. Se pueden desmontar por la mitad de su precio.
- **Cañón y mortero**: el cursor marca dirección y fuerza, y se ve la trayectoria. En vuelo, `A`/`D` corrigen y el salto corta.

## Vehículos

Se compran con `C`, como las máquinas. Protegen a quien va dentro: los golpes se los lleva el vehículo y, si revienta, el piloto sale despedido y malherido. En territorio propio se rearman y, si llevan un rato sin recibir daño, se reparan.

| | Precio | Vida | Máximo | |
| --- | --- | --- | --- | --- |
| Helicóptero | 4500 | 900 | 2 | Rápido. Ametralladora con clic izquierdo y 8 cohetes con el derecho |
| Zepelín bombardero | 6500 | 1800 | 1 | Lento. 12 bombas con clic izquierdo y ametralladora con el derecho |
| Topo mecánico | 3000 | 1400 | 2 | Excava hacia donde lo lleves, varias veces más rápido que el taladro |

## Órdenes a los bots

- **Atacar**: va a por la máquina enemiga más cercana al clic.
- **Construir**: levanta un fortín, una torreta, una ametralladora, un extractor y un mortero en ese sitio con su propio oro, y luego lo defiende.
- **Defender**: va al sitio y lo mantiene.
- **Libre**: vuelve a actuar por su cuenta.

Las órdenes siguen en pie aunque el bot muera, y valen también para los mercenarios.

## Velocidad de excavado

En píxeles por segundo, medida con `tests/dig.prueba.ts` como guardia:

| | Tierra | Piedra | Ladrillo | Hormigón | Acero |
| --- | --- | --- | --- | --- | --- |
| Pico | 24 | 8 | 10 | 6 | 5 |
| Taladro | 43 | 16 | 18 | 12 | 9 |

## Cómo está hecho

| Carpeta | Contenido |
| --- | --- |
| `src/sim` | Simulación pura y determinista: terreno, estructura, ragdolls, armas, vehículos, bots |
| `src/client` | Render, partículas, audio, controles, interfaz |
| `src/net` | Conexión entre navegadores y sala del anfitrión |

- **Estructura** (`terrain.ts`): el apoyo se propaga desde la roca madre en bloques de 4×4. Avanzar en horizontal gasta presupuesto según el material y cada bloque soporta un peso máximo. Lo que queda sin apoyo se parte en trozos grandes que caen, dañan y se quedan donde aterrizan con su forma, agrietados y con los bordes hechos polvo. La tierra aguanta sobre túneles de hasta 40 px.
- **Online**: la sala del anfitrión no simula, solo ordena las entradas de cada turno (30 por segundo) y las reparte. Los turnos van en binario y solo llevan lo que cambia (`net/wire.ts`). Cada cliente ejecuta la misma partida. Por eso `src/sim` no puede usar `Math.random`, `Math.sin` ni similares; hay una prueba que lo vigila, y los clientes comparan una huella del estado cada 10 segundos.

- **Rendimiento**: el apoyo solo se recalcula en los bloques tocados, las partículas se pintan por software en un único búfer y el terreno se rehace por trozos con un presupuesto por fotograma. En «Opciones» se elige el nivel de efectos; en automático baja solo si el equipo no da para más.

Para añadir un arma basta una entrada en `weapons.ts` y su sprite en `sprites.ts`. Para una fortaleza, una función en `fortress.ts` (los planos van a escala 1 y `FORT_SCALE` los agranda). Para una pieza de construcción, una entrada en `build.ts`.
