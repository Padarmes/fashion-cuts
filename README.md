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
