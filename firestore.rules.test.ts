/**
 * SST DATASTOCK — Pruebas de Reglas de Seguridad (Phase 0 TDD)
 * Verifica que las 12 cargas maliciosas ("Dirty Dozen") descritas en security_spec.md
 * sean rechazadas con PERMISSION_DENIED cuando se ejecuten contra el emulador de Firestore.
 */

export const DIRTY_DOZEN_CASES = [
  {
    id: 'DD-01',
    name: 'Auto-escalamiento de rol al crear perfil de usuario',
    collection: 'users/attacker_uid',
    operation: 'create',
    payload: {
      uid: 'attacker_uid',
      email: 'attacker@example.com',
      displayName: 'Atacante',
      role: 'ADMINISTRADOR',
      activo: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Auto-modificación de rol o estado activo',
    collection: 'users/consulta_uid',
    operation: 'update',
    payload: { role: 'ADMINISTRADOR', activo: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Lectura de evidencias fotográficas por usuario PENDIENTE',
    collection: 'deliveryEvidences/del_001',
    operation: 'get',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Creación de producto por rol CONSULTA',
    collection: 'products/prod_001',
    operation: 'create',
    payload: { code: 'BOT-999', name: 'Prueba', stock: 10 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Actualización con stock negativo',
    collection: 'products/prod_001',
    operation: 'update',
    payload: { stock: -5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Creación de evidencia sin foto obligatoria',
    collection: 'deliveryEvidences/del_001',
    operation: 'create',
    payload: {
      deliveryId: 'del_001',
      productPhotoDataUrl: '',
      receiverPhotoDataUrl: 'data:image/jpeg;base64,abc',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Actualización con campo fantasma (Shadow Field)',
    collection: 'products/prod_001',
    operation: 'update',
    payload: { name: 'Botas', isShadowAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Suplantación de responsibleUid en movimiento',
    collection: 'movements/mov_001',
    operation: 'create',
    payload: { responsibleUid: 'other_user_uid', quantity: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Eliminación física de trabajador',
    collection: 'workers/worker_001',
    operation: 'delete',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Eliminación de movimiento confirmado',
    collection: 'movements/mov_001',
    operation: 'delete',
    payload: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'ID inválido con caracteres no permitidos',
    collection: 'products/invalid$id!test',
    operation: 'create',
    payload: { id: 'invalid$id!test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Timestamp falsificado distinto de request.time',
    collection: 'auditLogs/log_001',
    operation: 'create',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
] as const;
