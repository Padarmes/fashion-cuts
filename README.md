# Fashion Cuts
Peluquería y belleza · Garzón, Huila.

## Estado
Primera versión de la interfaz web. Todavía no está habilitado el sistema de citas, la base de datos, el panel privado, ni la integración de Google. No se capturan datos personales. La imagen de portada es ilustrativa y generada; deberá sustituirse por material real del negocio si la dueña lo prefiere.

## Vista local (Ubuntu / WSL)
Con Python 3:
```bash
cd fashion-cuts
python3 -m http.server 8080 --directory public
```
Abrir http://localhost:8080 en el navegador. No es un alojamiento público.

## Cloudflare Workers (plan gratuito)
Instalar Node.js y npm, ejecutar:
```bash
npm install
npm run check
npm run dev
```
Cuando la cuenta de Cloudflare esté configurada, conectar el repositorio GitHub en Workers & Pages o usar `npm run deploy` tras autorizar Wrangler. En esta fase hay una etiqueta noindex para impedir que Google indexe la versión incompleta. Retirarla al publicar la versión definitiva.

## Próximas etapas
1. D1: servicios, horarios, bloqueos de disponibilidad, citas y configuración. Transacciones que impidan solapamientos.
2. Autenticación segura de la propietaria y autorización en el servidor.
3. Panel para servicios, horarios, citas y contenido multimedia.
4. Google Calendar: autorización OAuth de la propietaria, sincronización de eventos y notificaciones a clientes. Persistir IDs de eventos y controlar reintentos.
5. Configurar ubicación exacta, enlaces sociales, precios, duraciones, fotos reales y política de tratamiento de datos.
6. Pruebas, publicación e indexación.

No subir contraseñas, tokens, datos de clientes ni archivos .dev.vars al repositorio. El repositorio puede ser privado. No contratar planes de pago sin autorización.

## Acceso de la dueña
El enlace público «Iniciar» abre el formulario de acceso. El usuario predeterminado es Teya; si se requiere otro usuario, configurar `ADMIN_USER` y, opcionalmente, `ADMIN_EMAIL` como variables del Worker. En Cloudflare > Settings > Variables and Secrets, crear **ADMIN_PASSWORD** como secreto, con una contraseña nueva y fuerte. Nunca guardarla en GitHub ni enviarla por chat. Sin ese secreto, el inicio de sesión permanece deshabilitado.

Las sesiones tienen una duración máxima de ocho horas, utilizan cookies HttpOnly, Secure y SameSite, y se validan en D1. El panel permite cambiar el estado del establecimiento, horarios y servicios; muestra las próximas citas. La reserva en línea permanece pendiente. Google Calendar requiere autorización y prueba real.

Aplicar migraciones pendientes con `npx wrangler d1 migrations apply DB --remote` antes de desplegar. El comando de despliegue de producción configurado en Cloudflare debe conservar ese paso. Pruebas locales: `python3 tests/test_schema.py` y `node tests/test_admin.mjs` (Node 22.13+).

## Agenda de la propietaria
Desde el panel privado se pueden registrar citas manuales, cambiar la fecha y los datos de citas confirmadas, cancelar y bloquear periodos. Los servicios deben tener duración configurada; el servidor conserva la duración y el precio de la cita original al cambiar solo la fecha. Los conflictos se rechazan en D1. Las citas manuales pueden quedar fuera del horario semanal por acuerdo expreso de la propietaria. Tras autorizar Google Calendar, las citas nuevas o modificadas pasan a una cola de sincronización; las invitaciones son enviadas por Google. Sin autorización no se envían correos. La búsqueda de disponibilidad pública permanece cerrada hasta habilitar reservas; aún no se aceptan datos ni reservas públicas.

## Integración con Google Calendar (en preparación)
1. Crear un proyecto de Google Cloud, habilitar Google Calendar API y configurar Google Auth Platform. Crear un cliente OAuth de tipo Web application.
2. Registrar el redirect URI exacto: `https://fashion-cuts.padarmes.workers.dev/api/google/callback`. El único permiso solicitado es `https://www.googleapis.com/auth/calendar.app.created` para crear y administrar un calendario secundario propio de la aplicación. No se pide acceso a otros calendarios.
3. En el Worker, configurar `GOOGLE_CLIENT_ID`, el secreto `GOOGLE_CLIENT_SECRET` y el secreto `CALENDAR_TOKEN_KEY` (valor aleatorio de 32 o más caracteres, por ejemplo generado localmente con `openssl rand -base64 32`). No guardar las credenciales en GitHub.
4. Cerrar e iniciar sesión otra vez para que el navegador utilice la cookie SameSite=Lax, necesaria en el retorno desde Google. Pulsar «Conectar Google Calendar» en el panel y elegir la cuenta del negocio. Se creará un calendario secundario Fashion Cuts; las reconexiones conservan el calendario. En Google Auth Platform, el modo Testing limita la autorización a 7 días para este permiso; antes de habilitar reservas reales se requiere revisar el estado Production y los requisitos de verificación.
5. Probar una cita con una dirección de correo propia autorizada. El calendario se sincroniza cada cinco minutos o al pulsar «Sincronizar pendientes». La cola conserva reintentos; se utilizan identificadores deterministas para evitar eventos duplicados. Las citas ya existentes solo se importan cuando la dueña lo solicita explícitamente. No se garantiza la aceptación automática de invitaciones por parte del cliente.

Las pruebas de OAuth y eventos son simuladas; no confirman la conexión real ni el envío de emails. La reserva pública sigue deshabilitada.

## Reservas desde la web
- Inicia sesión como Teya, configura al menos un servicio con duración y un intervalo semanal, y usa «Probar como cliente». Se puede elegir servicio, fecha y hora; la prueba se guarda en la agenda privada con el indicador `is_test=1` y datos ficticios. Cancélala para liberar la franja. Nunca entra a la cola de Google Calendar.
- Para recibir reservas reales, conecta y prueba Google Calendar, configura un correo real de contacto para datos y activa «Abrir reservas reales a clientes» en el panel. Mantén cerrada la agenda hasta revisar los avisos de tratamiento de datos y la autorización real de Google. El formulario solicita nombre, correo, teléfono opcional y consentimiento. El correo de invitación queda pendiente de la cola de Google; el registro no equivale a que el correo se haya entregado.
- El servidor valida el estado de la agenda, la duración, el horario semanal y los bloqueos en el mismo registro de la cita mediante reglas D1; el identificador de solicitud evita duplicados si se repite un envío.

### Calendario semanal público

La sección Reservas permite recorrer las próximas semanas y consultar la ocupación en intervalos de 15 minutos, en hora de Colombia. El servicio elegido determina los espacios donde cabe su duración completa. Los recuadros rojos indican ocupación o bloqueo, sin mostrar datos de clientes; los grises corresponden a horas no disponibles y los ámbar a espacios demasiado cortos para el servicio. La consulta no requiere Google Calendar, pero las reservas públicas siguen sujetas a su configuración y habilitación por la dueña. En la sesión de Teya es posible seleccionar un horario y reservar una cita de prueba.

La reserva pública se inicia desde el calendario: los botones de cita desplazan al usuario a la cuadrícula, el usuario elige el servicio y pulsa la hora de inicio; se resalta el intervalo completo y aparece la confirmación debajo del calendario, sin selectores duplicados de fecha/hora. En el panel privado, cada cita tiene una duración propia (5–720 minutos) y hora de término calculada. Cambiarla no altera el catálogo; D1 impide solapamientos y, si procede, la cola de sincronización actualiza el evento de Google Calendar.

### Agenda privada semanal

En Mi salón, Teya dispone de una única agenda semanal para citas y bloqueos. Pulsar una hora libre permite elegir entre crear una cita o bloquear ese intervalo; pulsar una cita o bloqueo muestra sus detalles y permite editar o cancelar/quitar. Los encabezados de los días permiten bloquear un día completo (hoy, solo el tiempo restante), y se puede mostrar el día completo de 24 horas. La navegación incluye 90 días anteriores y hasta 366 días futuros; los intervalos de creación están sujetos a los límites del servidor. El endpoint privado requiere sesión de la dueña; el público no devuelve nombres, correos ni motivos.

Las duraciones de servicios y citas individuales se muestran y editan en formato horas:minutos (h:mm), por ejemplo 0:30, 1:30 o 2:30. También se admite escribir una hora entera (2 se convierte en 2:00). Internamente se conservan los minutos enteros en D1, sin migraciones ni modificaciones a citas existentes. El rango admitido es 0:05–12:00.
