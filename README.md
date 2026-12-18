# Validador de Foto — Carné Universitario (SUNEDU)

Aplicación web sin dependencias ni servidor: valida una fotografía según los
requisitos del carné universitario y la convierte a un JPG válido listo para
enviar por correo.

## Archivos

- `index.html` — estructura de la aplicación.
- `styles.css` — estilos.
- `app.js` — validaciones y conversión (todo ocurre en el navegador).
- `dashboard.js` — capa visual del dashboard: indicadores (KPIs), anillo de
  cumplimiento, arrastrar y soltar, estado del flujo. No cambia la lógica de `app.js`.
- `_respaldo_original/` — copia de la versión anterior de la interfaz.
- `README.md` — este archivo.

## Uso

1. Abre `index.html` en el navegador con doble clic (no requiere internet).
2. Escribe tu código de estudiante (ej. `012345678A`).
3. Sube tu foto en cualquier formato (JPG, PNG, WEBP, BMP, GIF), o arrástrala
   sobre la zona de carga.
4. Pulsa **Validar Foto** (si el código ya es válido, se valida sola al cargar).
5. Si falla el tamaño, el peso, los dpi o el fondo, pulsa
   **Convertir a foto válida automáticamente**: recorta centrado a proporción
   5:6, redimensiona a 240×288 px, blanquea el fondo solo si la pared está vacía
   (si hay objetos o personas, la rechaza), graba 300 dpi, ajusta la calidad
   hasta pesar menos de 50 kb y revalida sola.
6. Marca las 4 casillas de verificación visual del punto 3.
7. Cuando todo pase, pulsa **Descargar foto JPG válida**: el archivo se guarda
   como `CODIGO.jpg`, listo para adjuntarlo al correo de actualización.

## Requisitos que verifica

Formato JPG · nombre = código de estudiante · fondo blanco · color 24 bits ·
dimensión 240×288 px · resolución 300 dpi · peso menor a 50 kb · rostro de
frente sin gorra ni gafas oscuras · sin sellos ni enmendaduras · no escaneada.
