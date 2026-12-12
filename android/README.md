# Módulo Android Nativo — SST DATASTOCK by MOVELPRO

Este directorio contiene la implementación nativa en Kotlin para dispositivos Android que complementa la aplicación web progresiva (PWA) **SST DATASTOCK by MOVELPRO**.

## Permisos configurados (`AndroidManifest.xml`)
Se declaran únicamente los permisos estrictamente necesarios:
- `INTERNET`: comunicación HTTPS con el servidor y Firestore.
- `RECORD_AUDIO`: captura de voz para SST AI cuando el usuario activa explícitamente el micrófono.
- `POST_NOTIFICATIONS` (Android 13+): alertas automáticas de stock bajo, agotado, entregas insuficientes, recordatorios y notificación persistente del servicio de voz.
- `FOREGROUND_SERVICE` y `FOREGROUND_SERVICE_MICROPHONE` (Android 14+): exigidos por el sistema operativo para mostrar una notificación permanente cuando el usuario habilita la escucha por voz `"Hola SST"` / `"Oye SST"`.

## Comportamiento con pantalla bloqueada y seguridad del sistema
- Esta implementación **respeta íntegramente las políticas de seguridad de Android**. No utiliza mecanismos para evadir, desactivar ni omitir la pantalla de bloqueo del teléfono.
- Con la app cerrada o la pantalla apagada:
  - Las **alertas de stock bajo, productos agotados y recordatorios de entrega** llegan mediante **notificaciones push / sistema** (`POST_NOTIFICATIONS`) sin consumir batería ni micrófono en segundo plano.
  - La **escucha activa de voz (`SstVoiceForegroundService`)** solo se inicia tras una acción explícita del usuario en `CONFIGURACIÓN DE SST AI` o el botón de micrófono, y muestra una **notificación persistente con botón "Detener escucha"** en todo momento mientras el micrófono esté activo.

## Integración con la app web
1. Configura `BuildConfig.APP_WEB_URL` con la URL HTTPS oficial desplegada de SST DATASTOCK (y actualiza `allowedHost` en `MainActivity.kt`).
2. `SstAndroidBridge` conecta el botón de voz de la interfaz React (`window.SstAndroidBridge`) con `SstVoiceForegroundService` y envía los comandos transcritos a `window.onSstAndroidVoiceCommand(...)`.
