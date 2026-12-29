# BaluluTube YouTube AdBlock para VIDAA

Hook y guard para modificar la respuesta de la aplicación nativa de YouTube en televisores Hisense VIDAA. El proyecto está orientado a bloquear determinados elementos de la interfaz y mantener la reproducción de vídeos sin sustituir la aplicación oficial por un wrapper.

> Este proyecto modifica archivos de caché y el comportamiento de una aplicación del sistema. Debe utilizarse únicamente en dispositivos propios o administrados con autorización. No se garantiza compatibilidad con todas las versiones de VIDAA o YouTube.

## Qué hace

El hook filtra las respuestas JSON que procesa YouTube y elimina o modifica elementos concretos:

- anuncios y espacios publicitarios;
- Shorts y entradas que abren contenido de tipo Shorts;
- autoplay y pantallas de reproducción automática;
- paneles y botones de comentarios;
- subtítulos y controles de captions;
- determinados elementos publicitarios de la navegación.

El contenido normal de la pantalla de reproducción y de la sección de vídeos relacionados se conserva. Esto evita que la zona situada debajo del vídeo quede vacía mientras se aplican los filtros.

El hook se instala de forma idempotente: si se evalúa más de una vez, no vuelve a envolver las funciones globales ni duplica el filtrado.

## Cómo funciona

El flujo está compuesto por cuatro partes:

1. **Hook de YouTube** (`hook/ytadblock_hook.js`): intercepta y filtra datos recibidos por la aplicación. También expone estadísticas básicas y una API interna para las pruebas.
2. **Guard** (`guard/guard.js`): localiza entradas `m=base` de la caché SimpleCache de Cobalt, conserva una copia de seguridad y crea una versión sin compresión con el hook antepuesto. Solo modifica la caché cuando YouTube no está ejecutándose.
3. **Scripts de arranque y diagnóstico** (`guard/boot_guard.sh` y `guard/cachecheck_root.sh`): ejecutan el guard al iniciar o ayudan a comprobar el estado de la caché sin aplicar cambios innecesarios.
4. **Herramientas de despliegue y servidor de pruebas** (`deploy/` y `server/server.js`): generan paquetes de redeploy y sirven recursos o reciben resultados de sondas dentro de una red local.

El guard evita comprimir datos durante la ejecución en el televisor para reducir problemas de compatibilidad con versiones antiguas del entorno Node disponible en algunos dispositivos VIDAA. Antes de modificar una entrada, guarda una copia original en el directorio de backup configurado en el televisor y valida la estructura de la caché después de escribirla.

## Estructura del repositorio

```text
appinfo/   Ejemplos y referencias de configuración de aplicaciones VIDAA.
deploy/    Generación de módulos y scripts de redeploy.
guard/     Guard de caché, arranque y diagnóstico.
hook/      Hook de YouTube y pruebas automatizadas.
logo/      Logo opcional utilizado por las referencias de Appinfo.
server/    Servidor local para probes, informes y cargas.
```

## Requisitos

- Televisor Hisense VIDAA compatible y acceso autorizado a sus archivos o mecanismos de administración.
- Node.js para ejecutar el hook, el servidor y las pruebas.
- Python 3 para generar artefactos de despliegue.
- Una forma segura de transferir los archivos al dispositivo y restaurarlos si fuera necesario.

Las rutas, direcciones IP, nombres de host y métodos de acceso dependen de cada instalación. No se incluyen valores específicos porque no son universales y pueden exponer información de la red local.

## Pruebas

Desde la raíz del repositorio:

```bash
node --test hook/test_hook.test.mjs
```

Las pruebas cubren, entre otros casos:

- filtrado de anuncios;
- eliminación de Shorts;
- eliminación de comentarios y subtítulos;
- bloqueo del autoplay;
- conservación del contenido de watch-next y de las recomendaciones normales;
- instalación idempotente del hook;
- compilación del hook junto con el bundle de YouTube usado en las fixtures.

El fixture de watch-next utilizado por las pruebas no forma parte de esta copia del repositorio en algunos entornos. Si falta, la prueba que lo necesita fallará hasta que se añada el fixture correspondiente.

## Despliegue y rollback

Los archivos de `deploy/` son artefactos generados para una instalación concreta. Antes de usarlos, hay que revisar sus rutas, nombres de aplicación, versión de VIDAA y método de transferencia. No deben ejecutarse a ciegas en otro televisor.

Recomendaciones generales:

1. Hacer una copia de seguridad de la caché original.
2. Verificar que YouTube no esté en ejecución antes de modificarla.
3. Transferir el hook y el guard respetando permisos y propietario.
4. Ejecutar primero un diagnóstico no destructivo.
5. Probar la reproducción de un vídeo y la interfaz situada debajo.
6. Conservar el backup para poder restaurar la entrada original si la aplicación no inicia o aparecen errores.

El rollback debe restaurar la entrada original desde el backup creado por el guard, limpiar los índices de caché afectados y volver a iniciar YouTube siguiendo el procedimiento específico del dispositivo.

## Logo opcional

`logo/BaluluTube-logo.jpeg` y `appinfo/Appinfo.balulutube.json` son recursos de referencia para personalizar una entrada de launcher compatible. No cambian automáticamente el icono de la aplicación nativa de YouTube: la disponibilidad de esa personalización depende del launcher y de la versión de VIDAA.

## Limitaciones

- YouTube y VIDAA pueden cambiar el formato de sus respuestas o de la caché en cualquier actualización.
- El hook no sustituye el servidor de YouTube ni garantiza el bloqueo de todos los anuncios.
- La compatibilidad depende de la versión del firmware, la aplicación y el entorno JavaScript del televisor.
- Las operaciones sobre la caché del sistema pueden impedir que YouTube arranque si se realizan con rutas, permisos o backups incorrectos.
- El servidor incluido está pensado para una red local de confianza; no debe exponerse directamente a Internet.

## Licencia y responsabilidad

Consulta los archivos del repositorio para conocer las condiciones aplicables. El uso de este proyecto se realiza bajo responsabilidad de quien lo instala y administra.
