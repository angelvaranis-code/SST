# Especificación de Seguridad — SST DATASTOCK

## 1. Invariantes de Datos y Seguridad

1. **Bloqueo de Acceso por Defecto**: Ningún usuario no autenticado o sin correo verificado (`email_verified == true`) puede leer ni escribir en ninguna colección.
2. **Aprobación Obligatoria de Usuarios**: Un usuario autenticado con Google cuyo rol sea `PENDIENTE` o `activo == false` no puede consultar inventario, trabajadores, movimientos, actas ni fotografías privadas. Solo el administrador inicial (`angelvaranis@gmail.com`) u otro administrador autorizado puede asignar roles (`ADMINISTRADOR`, `ENCARGADO`, `CONSULTA`).
3. **Integridad de Identidad y Roles**: Ningún usuario puede autoasignarse un rol privilegiado ni modificar los campos `role` o `activo` de su propio perfil en `users/{uid}`.
4. **Control Transaccional de Stock**: El campo `stock` en `products` jamás puede ser negativo (`stock >= 0`), ni pueden entregarse cantidades `<= 0`.
5. **Unicidad de Códigos**: Los códigos de producto (`BOT-001`) y de personal (`EMP-001`) se bloquean atómicamente mediante `productCodes/{code}` y `workerCodes/{code}`.
6. **Inmutabilidad de Evidencias, Movimientos y Trabajadores**: Los movimientos confirmados, actas de entrega, evidencias fotográficas y registros de auditoría no pueden eliminarse desde el cliente. Los trabajadores nunca se eliminan físicamente; solo cambian a estado `INACTIVO`.
7. **Aislamiento de PII**: La lista completa de `users` y `auditLogs` solo es legible por `ADMINISTRADOR`.
8. **Sellado Temporal del Servidor**: Todo `createdAt` y `updatedAt` debe coincidir con `request.time`.

## 2. "Dirty Dozen" — Cargas Maliciosas de Prueba

1. **Auto-escalamiento de privilegios al registrarse**: `{ uid: "u2", email: "otro@test.com", displayName: "Intruso", role: "ADMINISTRADOR", activo: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }` -> `PERMISSION_DENIED`.
2. **Actualización de rol propio**: Usuario `CONSULTA` intenta `updateDoc(doc(db, 'users/u2'), { role: 'ADMINISTRADOR', activo: true })` -> `PERMISSION_DENIED`.
3. **Lectura de fotografías privadas por usuario PENDIENTE**: Usuario no aprobado intenta `getDoc(doc(db, 'deliveryEvidences/del1'))` -> `PERMISSION_DENIED`.
4. **Escritura de inventario por rol CONSULTA**: Usuario `CONSULTA` intenta crear un producto en `products` -> `PERMISSION_DENIED`.
5. **Stock negativo**: Usuario `ENCARGADO` intenta actualizar `products/p1` con `stock: -3` -> `PERMISSION_DENIED`.
6. **Entrega sin fotografía obligatoria**: Intento de crear `deliveryEvidences/del1` con `productPhotoDataUrl: ""` -> `PERMISSION_DENIED`.
7. **Campo fantasma (Shadow Update)**: Intento de actualizar `products/p1` agregando `{ isVerified: true }` -> `PERMISSION_DENIED`.
8. **Suplantación de responsable**: Intento de crear `movements/m1` con `responsibleUid: "otro_uid"` distinto a `request.auth.uid` -> `PERMISSION_DENIED`.
9. **Eliminación de trabajador**: Intento de `deleteDoc(doc(db, 'workers/w1'))` -> `PERMISSION_DENIED`.
10. **Eliminación de movimiento confirmado**: Intento de `deleteDoc(doc(db, 'movements/m1'))` -> `PERMISSION_DENIED`.
11. **Inyección de ID inválido (Path Poisoning)**: Intento de crear `products/../../evil` o ID > 128 caracteres -> `PERMISSION_DENIED`.
12. **Falsificación de timestamp**: Intento de crear `movements/m1` con `createdAt` distinto a `request.time` -> `PERMISSION_DENIED`.
