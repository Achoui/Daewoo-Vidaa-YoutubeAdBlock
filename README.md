# BaluluTube / YouTube nativo (VIDAA) - Fix v3

Fecha: 2026-12-28 (paquete generado 2026-12-29)
TV: Hisense VIDAA (IP `192.168.1.128`)
PC: `192.168.1.132`
App objetivo: **YouTube nativo** (`appId 3`, nombre `youtube`) — **sin wrapper, sin `yt-tv.html`, sin apps alternativas**.

---

## Qué pediste

- YouTube nativo (`appId 3`) solamente.
- Que los videos carguen y se puedan ver.
- Que abajo del video NO quede vacío/desaparecido.
- Bloquear: anuncios, Shorts, recomendaciones/autoplay, comentarios, subtítulos.
- Sin romper nada, sin PIN (0 PIN), estable.
- No molestar la TV mientras ves YouTube.
- Extra: cambiar el logo de YouTube al entrar por el logo BaluluTube adjunto.

## Síntoma

Al abrir un video, el video funcionaba, pero **debajo del video no salía nada** (área vacía/desaparecida).

## Causa raíz (confirmada)

El hook anterior (**v2**) limpiaba demasiado:

- Borraba `singleColumnWatchNextResults.pivot.sectionListRenderer.contents` y `continuations`.
- Borraba `twoColumnWatchNextResults.secondaryResults.secondaryResults.results/continuations`.
- Además quitaba shelves de recomendaciones por patrón de título (`isRecommendationShelfEntry`), lo cual era demasiado agresivo.

Eso eliminaba la UI de "lo de abajo" / watch-next, dejando el área vacía.

## Qué se cambió (fix v3)

Archivo principal: `hook/ytadblock_hook.js` (`HOOK_VERSION = 3`).

Cambios concretos:

- **Se conserva** el contenido de watch-next/pivot (`singleColumnWatchNextResults...contents`) para que no quede vacío debajo del video.
- **Se conserva** `secondaryResults` (watch-next) en vez de vaciarlo completo.
- **Se bloquea** autoplay/endScreen:
  - elimina `autoplay` en `singleColumnWatchNextResults`
  - elimina `autoplay` y `endScreen` en `twoColumnWatchNextResults`
  - en `playerOverlayRenderer`: elimina `autoplay`/`endScreen` y fuerza `isAutoplayEnabled = false`
- **Se eliminan** botones/paneles de comentarios y subtítulos (captions) de la UI.
- **Se mantienen** filtros de anuncios/Shorts.
- **Se desactiva** el borrado agresivo de shelves por título (`isRecommendationShelfEntry` devuelve `false`) para no vaciar la home/watch UI.
- Se añade contador `autoplay` en stats del hook.

También se actualizó el test: `hook/test_hook.test.mjs`.

## Archivos incluidos (los necesarios)

- `hook/ytadblock_hook.js` — hook v3 (la corrección real).
- `hook/test_hook.test.mjs` — pruebas del hook (15/15 OK).
- `guard/guard.js` — guard v3 (aplica/parchea cache Kabuki `m=base` en SimpleCache a entrada plain con el hook, con backup/state/repair; **no** comprime en runtime).
- `guard/boot_guard.sh` — watcher/boot guard v3.
- `guard/cachecheck_root.sh` — diagnóstico root no intrusivo (cache/target/storage).
- `deploy/build_redeploy.py` — genera módulo/script de redeploy y calcula SHA.
- `deploy/redeploy_info_20261228_2105.json` — metadata del build 2105.
- `deploy/redeploy_module_20261228_2105.js` — módulo FaaS generado para redeploy 2105.
- `deploy/redeploy_20261228_2105.sh` — script root generado para redeploy 2105.
- `server/server.js` — server local de probes/upload (puerto 8799, auto-restaura YouTube al terminar probe).
- `appinfo/Appinfo.orig.json` — Appinfo original capturada (referencia).
- `appinfo/Appinfo.balulutube.json` — ejemplo con logo BaluluTube (referencia, **NO aplicado a la TV**).
- `logo/BaluluTube-logo.jpeg` — logo BaluluTube que adjuntaste.
- `README.md` — este documento.

## Paso a paso (exactamente lo que se hizo)

1. **Revisé el síntoma**: confirmaste que "abajo del video no sale nada".
2. **Inspeccioné el hook v2** (`ytadblock_hook.js`) y confirmé la causa: se vaciaban `contents/continuations` de watch-next y se removían shelves de recomendaciones por título.
3. **Probé con fixture real** de watch-next (fixture capturado) para ver el efecto del filtro sobre la respuesta.
4. **Parcheé el hook a v3**:
   - quité el vaciado de `pivot.sectionListRenderer.contents/continuations`;
   - quité el vaciado de `secondaryResults.results/continuations`;
   - mantuve el borrado de `autoplay`/`endScreen` y `isAutoplayEnabled=false` en overlay;
   - desactivé `isRecommendationShelfEntry()` (return `false`);
   - subí `HOOK_VERSION` a 3 y añadí `autoplay` en stats.
5. **Actualicé los tests** para reflejar el comportamiento correcto (watch-next visible; autoplay bloqueado; shorts/comentarios/captions fuera; shelves normales conservadas).
6. **Ejecuté tests**:
   - Comando: `node --test C:\Users\Usuario\AppData\Local\Temp\opencode\ytadblock\test_hook.test.mjs`
   - Resultado: **15 passed, 0 failed**.
7. **Sincronicé el hook** al directorio que usa el redeploy (`tvprobe/ytadblock/hook.js`) y generé el build:
   - Comando: `python -X utf8 build_redeploy.py 20261228_2105`
   - Build 2105 generado (hashes abajo).
8. **Lancé el probe de redeploy** (sin tocar YouTube manualmente de forma invasiva; el server auto-restaura a appId 3 cuando el probe termina):
   - `POST http://192.168.1.132:8000/api/app`
   - Body: `{"appId":"vidaa-recon","name":"Recon","url":"http://192.168.1.132:8799/probe39-ytguard3-20261228_2105.html","storeType":0}`
9. **Verifiqué estado TV**: la TV quedó en YouTube nativo `appId 3`.
10. **Confirmación tuya**: dijiste "mentira si que funcion perdona" / que ya funcionaba. ✅

## Build / hashes (redeploy 2105)

- Run: `20261228_2105`
- Probe: `http://192.168.1.132:8799/probe39-ytguard3-20261228_2105.html`
- Módulo FaaS: `ytredeploy_20261228_2105.js`
- Resultado esperado (upload): `C:\Users\Usuario\AppData\Local\Temp\opencode\tvprobe\up\ytredeploy_result_20261228_2105.json`
- hook sha256: `7a247bd0d94ffedace2c84faaf1164077432136ab1aff465d26dc8774eafdebb`
- plain target sha256 esperado: `4ba86f2e727bb07feada6a89fad5626357832b878c2af4e19f8cbc7a63533478`
- plain size: `1131914` bytes (plain body len `1125796`)

## Estado actual / importante

- **Confirmado por ti**: el video ya carga/funciona.
- **Estado TV observado**: YouTube nativo `appId 3` (`name youtube`).
- **NO confirmado por archivo de resultado**: no apareció `ytredeploy_result_20261228_2105.json` en `tvprobe/up`.
  - Eso significa que el redeploy 2105 no dejó evidencia de upload en esta sesión.
  - Pero como confirmaste que ya funciona y estabas viendo YouTube, **no se forzó otra prueba intrusiva**.
- Antes de v3, el target real observado era:
  - `/var/local/youtube/.cache/cobalt/uncompiled_js/07a4c24d3c7bbe00_0`
  - sha256 `99598bce0dc0a2cb6a2af5a84d9b1f274597575a59eeadaca1678f38c6839051` (1130217 bytes)

## Cómo verificar (cuando no moleste)

### Verificación suave (recomendada)
1. Confirmar si existe el resultado:
   - `C:\Users\Usuario\AppData\Local\Temp\opencode\tvprobe\up\ytredeploy_result_20261228_2105.json`
2. Si existe, revisar que el target SHA sea `4ba86f2e...63533478`.
3. En la TV (nativa appId 3): abrir un video y comprobar:
   - el video reproduce
   - debajo del video se ven cosas (watch-next), no está vacío
   - no hay Shorts
   - no hay botón/panel de comentarios
   - no hay subtítulos forzados/botón captions
   - no hay autoplay/endScreen empujando otro video

### Verificación root no intrusiva (si hace falta)
- Usar `guard/cachecheck_root.sh` / el flujo de cachecheck ya usado (superwatch/phoenix upload) para comparar SHA real del target.
- **No** reiniciar TV ni recargar agresivamente mientras estás viendo.

## Cómo desplegar de nuevo (si hiciera falta)

Solo si el fix no está aplicado:

1. Arranca el server de probes (si no está): `node C:\Users\Usuario\AppData\Local\Temp\opencode\tvprobe\server.js` (puerto 8799).
2. Lanza el probe 2105 por la API del control remoto:
   - `POST http://192.168.1.132:8000/api/app`
   - body: `{"appId":"vidaa-recon","name":"Recon","url":"http://192.168.1.132:8799/probe39-ytguard3-20261228_2105.html","storeType":0}`
3. Espera el upload `ytredeploy_result_20261228_2105.json`.
4. El server está configurado para auto-restaurar YouTube (`appId 3`) cuando el probe termina.

## Rollback (si algo sale mal)

- El guard v3 hace backup del target en `/APPS/.ytadblock/backup/` y guarda estado en `/APPS/.ytadblock/state.json`.
- Rollback manual (por root shell/superwatch): restaurar el backup guardado para el target `07a4c24d3c7bbe00_0` y borrar/restaurar la entrada de SimpleCache correspondiente, luego relanzar YouTube.
- También existe el backup original antiguo: `07a4c24d3c7bbe00_0.origbak` (referencia histórica; usar con cuidado).
- No borrar `/APPS/.ytadblock/` sin tener claro el rollback.

## Extra: logo BaluluTube (lo que pediste)

Incluí tu logo en `logo/BaluluTube-logo.jpeg` (es el que adjuntaste).

### Lo que SÍ dejé preparado (seguro, sin tocar la TV en vivo)

- Copié el logo para servirlo desde el probe server del PC:
  - `C:\Users\Usuario\AppData\Local\Temp\opencode\tvprobe\BaluluTube-logo.jpeg`
  - URL local (mientras corre el server 8799): `http://192.168.1.132:8799/BaluluTube-logo.jpeg`
- Dejé `appinfo/Appinfo.balulutube.json` con ejemplo de `Image` apuntando a ese logo para la entrada YouTube (referencia).

### Lo que NO toqué en la TV (a propósito)

- **No cambié el icono del YouTube nativo en la TV** ahora mismo.
- Motivos (para no romper nada / no molestarte):
  - Estabas viendo YouTube y pediste no molestar.
  - El YouTube que usas es el **nativo appId 3 (sistema/store)**: su icono de launcher/splash no se controla de forma segura con este `Appinfo.orig.json`.
  - `Appinfo.orig.json` apunta a `192.168.1.131:8088` (otro host) y parece config custom antigua; aplicarla a ciegas puede romper el lanzamiento.
  - El launcher de VIDAA puede cachear iconos y requerir reinicio/refresh para verse (y no conviene reiniciar ahora).

### Cómo aplicarlo (cuando quieras, con calma)

- Si ese `Appinfo` lo usa un launcher/custom home tuyo servido por `192.168.1.131:8088`, reemplaza allí el icono `icon-yt-native.png` por el logo BaluluTube (o cambia la URL en ese Appinfo al recurso nuevo) y refresca el launcher.
- Si quieres que el icono del **nativo appId 3** cambie en el launcher de VIDAA, eso ya es un cambio del sistema/paquete de app en TV (más delicado). Conviene hacerlo aparte, con backup y sin estar viendo YouTube.

## Notas de seguridad / estabilidad

- 0 PIN / sin tocar PIN.
- No se usó wrapper local ni app alternativa: YouTube nativo appId 3.
- El server de probes auto-restaura YouTube al terminar probe (para no dejar la TV en otra app).
- No hacer reboot mientras ves YouTube.
- Guard v3 no usa `zlib.brotliCompressSync` en runtime (crashea en TV Node viejo).

---
Hecho para dejarlo claro, estable y recuperable.