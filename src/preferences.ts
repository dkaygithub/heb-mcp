import { promises as fs } from 'node:fs';
import { logError } from './utils.js';
import path from 'node:path';

export type Preference = {
  name: string;
  product_id: string;
  brand: string | null;
  notes: string | null;
  search_terms: string[];
  updated_at: string;
};

export type PreferencesFile = {
  version: 1;
  preferences: Preference[];
};

const DEFAULT_PATH = process.env.HEB_PREFERENCES_FILE ?? '/data/preferences.json';

async function readFile(file: string): Promise<PreferencesFile> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw) as PreferencesFile;
    if (parsed.version !== 1 || !Array.isArray(parsed.preferences)) {
      throw new Error(`unexpected schema in ${file}`);
    }
    return parsed;
  } catch (err: any) {
    if (err?.code === 'ENOENT') return { version: 1, preferences: [] };
    throw err;
  }
}

// Direct write (no tmp+rename): the preferences file is a single-file
// bind mount on macOS/virtiofs, where rename-onto-the-mounted-file fails
// with EBUSY because the rename would change the inode of a mount target.
// Torn-write risk is low — preferences.json is ~7 KB (well under typical
// page-size atomicity boundaries) and writes are infrequent. The workspace
// GROCERY_PREFERENCES.md is still in place as a backup of last resort.
async function writeFile(file: string, data: PreferencesFile): Promise<void> {
  await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
}

export async function loadPreferences(file: string = DEFAULT_PATH): Promise<Preference[]> {
  const data = await readFile(file);
  return data.preferences;
}

export async function upsertPreference(
  input: Omit<Preference, 'updated_at'> & { updated_at?: string },
  file: string = DEFAULT_PATH,
): Promise<{ created: boolean; preference: Preference }> {
  const data = await readFile(file);
  const idx = data.preferences.findIndex((p) => p.name.toLowerCase() === input.name.toLowerCase());
  const record: Preference = {
    name: input.name,
    product_id: input.product_id,
    brand: input.brand ?? null,
    notes: input.notes ?? null,
    search_terms: input.search_terms ?? [],
    updated_at: input.updated_at ?? new Date().toISOString(),
  };
  let created: boolean;
  if (idx >= 0) {
    data.preferences[idx] = record;
    created = false;
  } else {
    data.preferences.push(record);
    created = true;
  }
  await writeFile(file, data);
  logError(
    `[prefs] ${created ? 'created' : 'updated'} ${record.name} product_id=${record.product_id} brand=${record.brand ?? '-'}`,
  );
  return { created, preference: record };
}

export async function deletePreference(
  name: string,
  file: string = DEFAULT_PATH,
): Promise<{ deleted: boolean }> {
  const data = await readFile(file);
  const before = data.preferences.length;
  data.preferences = data.preferences.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
  const deleted = data.preferences.length < before;
  if (deleted) {
    await writeFile(file, data);
    logError(`[prefs] deleted ${name}`);
  }
  return { deleted };
}

export async function getPreference(
  name: string,
  file: string = DEFAULT_PATH,
): Promise<Preference | null> {
  const prefs = await loadPreferences(file);
  return prefs.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? null;
}

// Match preferences to a search query using cheap substring rules.
// Returns the subset of preferences considered relevant to this query.
export function matchPreferencesToQuery(query: string, preferences: Preference[]): Preference[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return preferences.filter((p) => {
    const name = p.name.toLowerCase();
    if (name.includes(q) || q.includes(name)) return true;
    for (const term of p.search_terms ?? []) {
      const t = term.toLowerCase();
      if (t && (q.includes(t) || t.includes(q))) return true;
    }
    return false;
  });
}

export type EnrichedSearch = {
  itemAnnotations: Map<string, true>; // product_id → preferred flag
  preferred_out_of_stock: Array<{
    name: string;
    product_id: string;
    brand: string | null;
    notes: string | null;
    preferred_for: string;
    reason: 'matched query but no result with this product_id';
  }>;
};

// Compare matched preferences against search results, return what to annotate
// and what to surface as preferred-out-of-stock.
export function annotateSearchResults(
  query: string,
  preferences: Preference[],
  resultProductIds: Array<string | number | null | undefined>,
): EnrichedSearch {
  const matched = matchPreferencesToQuery(query, preferences);
  const resultIds = new Set(
    resultProductIds.filter((x): x is string | number => x != null).map((x) => String(x)),
  );
  const itemAnnotations = new Map<string, true>();
  const oos: EnrichedSearch['preferred_out_of_stock'] = [];
  for (const p of matched) {
    if (resultIds.has(p.product_id)) {
      itemAnnotations.set(p.product_id, true);
    } else {
      oos.push({
        name: p.name,
        product_id: p.product_id,
        brand: p.brand,
        notes: p.notes,
        preferred_for: p.name,
        reason: 'matched query but no result with this product_id',
      });
    }
  }
  return { itemAnnotations, preferred_out_of_stock: oos };
}
