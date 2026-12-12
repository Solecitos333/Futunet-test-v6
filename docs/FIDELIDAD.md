# Programa de fidelidad (Fase 1)

Tarjeta de puntos para clientes de Futunet. Los clientes la activan en **Mi cuenta → Fidelidad** y la muestran en caja (código de barras Code 128, número `FTN-XXXX-XXXX`).

## Cómo se ganan y se usan los puntos

| Acción | Dónde ocurre | Regla |
| --- | --- | --- |
| Factura pagada a tiempo | Facturación (cobro o abono general), empresa FUTUNETSRL | La factura queda saldada por un cobro hecho hasta el día de vencimiento (hora de RD). No cuenta para ventas de contado ni abonos parciales. El cliente de facturación debe estar vinculado a la tarjeta. |
| Mensualidad de internet a tiempo | Admin → aprobar comprobante de internet | Un premio por mes, según el mes en que se envió el comprobante. No cuenta si el servicio estaba suspendido al aprobar. |
| Visita a la tienda | Facturación → Fidelidad → «Registrar visita» | Una por día (día de RD). |
| Canje de premio | Facturación → Fidelidad | Descuenta el costo del premio. Los canjes no bajan de nivel. |
| Ajuste manual | Facturación → Fidelidad (solo administradores) | Exige un motivo. |

Los puntos por acción, los niveles y los premios se editan en **Facturación → Fidelidad → Configuración del programa** (administradores).

## Seguridad (firestore.rules, sección FIDELIDAD)

- El cliente solo puede activar su tarjeta con saldo 0. Nunca puede mover puntos.
- Cada cambio de saldo va junto a un movimiento inmutable en `loyalty_transactions`, y las reglas comprueban que el saldo y los puntos acumulados cuadren con ese movimiento.
- Las acumulaciones exigen que el programa esté activo, que se usen los puntos configurados y que exista un origen verificable: la factura saldada con su cobro y su cliente vinculado, el comprobante de internet aprobado o la visita del día. Los IDs deterministas impiden duplicados.
- Solo pueden operar el personal de Futunet y el personal de plataforma (sin empresa asignada). El personal de otras empresas del ERP no tiene acceso.

## Puesta en marcha

1. Desplegar las reglas y el índice nuevo: `firebase deploy --only firestore:rules,firestore:indexes`.
2. Desplegar el hosting. Incluye `Permissions-Policy: camera=(self)`, que permite escanear con la cámara del teléfono o la tableta de caja; en Chrome de escritorio con Windows se usa un lector USB o se escribe el número.
3. Un administrador abre **Facturación → Fidelidad** y pulsa **Guardar configuración**. Hasta entonces las reglas no aceptan acumulaciones y el panel muestra el aviso «Falta activar».
4. Para premiar facturas, vincular la tarjeta de cada cliente con su ficha de facturación desde el mismo panel.

## Pruebas

- `node --test tools/test-loyalty-core.cjs` (incluido en `npm test`).
- `npm run test:loyalty:rules` necesita Java en el PATH (por ejemplo el JDK de Android Studio).
- Vista previa local con emuladores: iniciar `npm run preview:support:emulators`, ejecutar `node tools/seed-loyalty-preview.cjs` y abrir `tools/loyalty-preview.html` desde un servidor local.

## Limitaciones conocidas (se resuelven en la Fase 2 con Cloud Functions)

- Los puntos se otorgan desde el navegador del cajero o del administrador justo después del cobro. Si la página se cierra antes, ese premio no se reintenta (se puede compensar con un ajuste manual).
- El comprobante de internet no indica qué mes paga: se usa el mes de envío.
- Los canjes no se validan contra el costo configurado en el servidor (solo el personal puede canjear).
- Google Wallet y Apple Wallet requieren firmar los pases en un servidor (Fase 2 y Fase 3).
