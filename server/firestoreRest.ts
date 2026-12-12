import crypto from 'node:crypto';
import { getFirebaseProjectInfo } from './authService.ts';

export interface FirestoreRawDoc {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
  createTime?: string;
  updateTime?: string;
}

export function makeServerId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

export function getBoliviaNowParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hour = getPart('hour') === '24' ? '00' : getPart('hour');
  const minute = getPart('minute');
  const second = getPart('second');

  return {
    utcIso: now.toISOString(),
    boliviaIso: `${year}-${month}-${day}T${hour}:${minute}:${second}-04:00`,
    dateIso: `${year}-${month}-${day}`,
    dateDisplay: `${day}/${month}/${year}`,
    timeShort: `${hour}:${minute}`,
    nowMs: now.getTime(),
  };
}

export function boliviaDateTimeToUtcIso(dateIso: string, timeHHmm: string): string {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? dateIso
    : getBoliviaNowParts().dateIso;
  const cleanTime = /^\d{2}:\d{2}$/.test(timeHHmm) ? timeHHmm : '09:00';
  // Bolivia is permanently UTC-04:00 (no DST)
  const parsed = new Date(`${cleanDate}T${cleanTime}:00-04:00`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

export function computeReminderScheduledIso(
  scheduledAtIso: string,
  offsetCode: string,
): string | null {
  const baseMs = new Date(scheduledAtIso).getTime();
  if (Number.isNaN(baseMs)) return null;

  const offsetMap: Record<string, number> = {
    '1_DIA_ANTES': 24 * 60 * 60 * 1000,
    '12_HORAS_ANTES': 12 * 60 * 60 * 1000,
    '3_HORAS_ANTES': 3 * 60 * 60 * 1000,
    '1_HORA_ANTES': 60 * 60 * 1000,
    '30_MIN_ANTES': 30 * 60 * 1000,
    A_LA_HORA: 0,
  };

  if (offsetCode in offsetMap) {
    return new Date(baseMs - offsetMap[offsetCode]).toISOString();
  }

  if (offsetCode.startsWith('CUSTOM_MIN_')) {
    const mins = Number(offsetCode.replace('CUSTOM_MIN_', ''));
    if (Number.isFinite(mins) && mins >= 0 && mins <= 43200) {
      return new Date(baseMs - mins * 60 * 1000).toISOString();
    }
  }

  if (offsetCode.startsWith('CUSTOM_AT_')) {
    const rawIso = offsetCode.replace('CUSTOM_AT_', '');
    const customMs = new Date(rawIso).getTime();
    if (!Number.isNaN(customMs)) {
      return new Date(customMs).toISOString();
    }
  }

  return null;
}

export function fromFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return String(v.stringValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = v.arrayValue as { values?: unknown[] } | undefined;
    return Array.isArray(arr?.values) ? arr.values.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const mp = v.mapValue as { fields?: Record<string, unknown> } | undefined;
    const out: Record<string, unknown> = {};
    if (mp?.fields) {
      for (const [k, fv] of Object.entries(mp.fields)) {
        out[k] = fromFirestoreValue(fv);
      }
    }
    return out;
  }
  return undefined;
}

export function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (val && typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val ?? '') };
}

export function decodeFirestoreDoc<T = Record<string, unknown>>(doc: FirestoreRawDoc): T {
  const out: Record<string, unknown> = {};
  if (doc.fields) {
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = fromFirestoreValue(v);
    }
  }
  if (!out.id && doc.name) {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out as T;
}

export async function listFirestoreCollection<T = Record<string, unknown>>(
  collectionName: string,
  idToken: string,
  pageSize = 500,
): Promise<T[]> {
  const cfg = getFirebaseProjectInfo();
  if (!cfg || !idToken) return [];
  const items: T[] = [];

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          limit: Math.max(1, Math.min(2000, pageSize)),
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return items;
    const rows = (await res.json()) as { document?: FirestoreRawDoc }[];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.document) {
          items.push(decodeFirestoreDoc<T>(row.document));
        }
      }
    }
  } catch {
    return items;
  }

  return items;
}

export async function getFirestoreDoc<T = Record<string, unknown>>(
  collectionName: string,
  docId: string,
  idToken: string,
): Promise<T | null> {
  const cfg = getFirebaseProjectInfo();
  if (!cfg || !idToken || !docId) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/${collectionName}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as FirestoreRawDoc;
    return decodeFirestoreDoc<T>(raw);
  } catch {
    return null;
  }
}

export async function commitFirestoreUpsert(params: {
  collectionName: string;
  docId: string;
  data: Record<string, unknown>;
  idToken: string;
  preserveCreatedAt?: boolean;
  includeCreatedAtServerTime?: boolean;
  includeUpdatedAtServerTime?: boolean;
}): Promise<boolean> {
  const cfg = getFirebaseProjectInfo();
  if (!cfg || !params.idToken || !params.docId) return false;

  const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/${params.collectionName}/${params.docId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;

  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params.data)) {
    if (v !== undefined && k !== 'createdAt' && k !== 'updatedAt') {
      fields[k] = toFirestoreValue(v);
    }
  }

  let existingCreatedAtRaw: unknown = null;
  if (params.preserveCreatedAt) {
    try {
      const checkRes = await fetch(`https://firestore.googleapis.com/v1/${docPath}`, {
        headers: { Authorization: `Bearer ${params.idToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (checkRes.ok) {
        const existingDoc = (await checkRes.json()) as FirestoreRawDoc;
        existingCreatedAtRaw = existingDoc.fields?.createdAt || null;
      }
    } catch {
      existingCreatedAtRaw = null;
    }
  }

  const transforms: Record<string, unknown>[] = [];
  if (params.includeUpdatedAtServerTime !== false) {
    transforms.push({ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' });
  }
  if (existingCreatedAtRaw) {
    fields.createdAt = existingCreatedAtRaw;
  } else if (params.includeCreatedAtServerTime !== false) {
    transforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
  }

  const body = {
    writes: [
      {
        update: {
          name: docPath,
          fields,
        },
        updateTransforms: transforms,
      },
    ],
  };

  try {
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
