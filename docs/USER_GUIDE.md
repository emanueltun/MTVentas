# Guía de uso — Mostrador (Punto de Venta)

Mostrador es una aplicación de punto de venta rápida, clara y **100% fuera de línea** diseñada para tiendas de abarrotes en México.

## 1. Primer inicio
Al abrir Mostrador por primera vez, el asistente te pedirá elegir cómo operar:
- **Una sola caja (recomendado):** Todo funciona en esta misma computadora sin necesidad de internet ni red local.
- **Varias cajas (multicaja):**
  - Elige **Esta PC es el servidor** en la computadora principal (donde se guardan los datos).
  - Elige **Esta PC es una caja cliente** en las demás computadoras e ingresa la dirección `IP:puerto` y el código de 6 dígitos que muestra el servidor en **Configuración → Cajas**.

> **¿Empezaste con una sola caja y después compraste otra PC?** Ve a **Configuración → Cajas → Activar modo servidor**. No se pierde ningún dato. Para volver a una sola caja, pulsa **Volver a una caja** (las cajas cliente remotas quedan revocadas, conservando el historial).

## 2. Atajos de teclado en Venta
- `Enter` — Agregar producto escaneado o escrito.
- `F12` — Cobrar (`Efectivo`, `Tarjeta`, `Transfer.`, `Crédito`).
- `F10` — Buscar producto por nombre o código.
- `F4` — Aplicar descuento (% o monto).
- `F5` / `F6` — Ver cuentas pendientes / poner ticket actual en espera.
- `F7` / `F8` — Registrar ingreso / retiro de efectivo de caja.
- `INS` — Multiplicar cantidad del artículo seleccionado.
- `Ctrl+P` — Agregar artículo común (sin guardarlo en catálogo).
- `DEL` — Quitar artículo seleccionado.
- `Esc` — Cancelar venta o cerrar ventana.

## 3. Importar datos desde otro punto de venta
Ve a **Configuración → Importar datos**:
1. Elige **Productos** o **Clientes (Crédito)** y selecciona tu archivo `.xlsx`, `.xls` o `.csv` exportado.
2. Revisa el mapeo automático de columnas (puedes guardar perfiles reutilizables como *"Eleventa"*).
3. Revisa la vista previa de las primeras 50 filas con errores y avisos.
4. Elige qué hacer con duplicados (`Omitir`, `Actualizar` o `Crear nuevo`).
5. Confirma. Mostrador crea un **respaldo automático** antes de importar y permite exportar el reporte en CSV.

## 4. Clientes y Crédito
En **Clientes** puedes registrar clientes con límite de crédito, consultar su estado de cuenta (libro inmutable de cargos, abonos y ajustes) y registrar abonos en efectivo, tarjeta o transferencia. **Solo los abonos en efectivo suman al efectivo esperado** del corte de caja.

## 5. Respaldos y seguridad
En **Configuración → Respaldos** puedes:
- Definir la carpeta local y cuántos respaldos conservar.
- Activar el inicio automático al encender la computadora.
- Proteger tus respaldos con contraseña (**cifrado AES-256-GCM**), ideal para resguardar teléfonos y direcciones de clientes.
- Restaurar cualquier respaldo con un clic (siempre se guarda una copia de seguridad previa).
