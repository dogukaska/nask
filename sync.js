import { blankLibrary, readLibrary } from './model.js?v=20261236';

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function mergeLibraries(base, local, remote, decisions = new Map()) {
  const conflicts = [];
  function choose(localRecord, remoteRecord, prior, label, id) {
    if (same(localRecord, remoteRecord) || same(remoteRecord, prior)) return localRecord;
    if (same(localRecord, prior)) return remoteRecord;
    const key = JSON.stringify([id, prior, localRecord, remoteRecord]);
    const decision = decisions.get(key);
    if (decision === 'cloud') return remoteRecord;
    if (!decision) conflicts.push({ key, label });
    return localRecord;
  }

  function mergeBooks(group) {
    const prior = new Map((base[group] ?? []).map(book => [book.id, book]));
    const here = new Map((local[group] ?? []).map(book => [book.id, book]));
    const there = new Map((remote[group] ?? []).map(book => [book.id, book]));
    const order = same(base[group], remote[group])
      ? [...here.keys(), ...there.keys()]
      : [...there.keys(), ...here.keys()];
    const result = [];
    for (const id of new Set(order)) {
      const book = choose(here.get(id), there.get(id), prior.get(id), (here.get(id) ?? there.get(id)).title, [group, id]);
      if (book) result.push(book);
    }
    return result;
  }
  const books = mergeBooks('books');
  const owned = mergeBooks('owned');
  const baseShelves = new Set(base.shelves);
  const localShelves = new Set(local.shelves);
  const remoteShelves = new Set(remote.shelves);
  const shelves = [...new Set([...remoteShelves, ...localShelves])].filter(name =>
    !baseShelves.has(name) || (localShelves.has(name) && remoteShelves.has(name)));

  function mergeGoals(key, label) {
    const here = local[key] ?? {}, there = remote[key] ?? {}, prior = base[key] ?? {};
    const goals = {};
    for (const year of new Set([...Object.keys(there), ...Object.keys(here)])) {
      const target = choose(here[year], there[year], prior[year], year + ' ' + label, [key, year]);
      if (target !== undefined) goals[year] = target;
    }
    return goals;
  }
  const goals = mergeGoals('goals', 'kitap hedefi');
  const pageGoals = mergeGoals('pageGoals', 'sayfa hedefi');
  return { library: readLibrary({ version: 1, books, goals, pageGoals, owned, shelves }), conflicts };
}

class SyncUnavailable extends Error {}
class CloudQuota extends Error {}
function checked(result) {
  if (['42P01', 'PGRST205', '42501'].includes(result.error?.code)) throw new SyncUnavailable();
  if (result.error) throw result.error;
  return result.data;
}

const clientsWithoutPageGoals = new WeakSet();

export async function readCloudLibrary(client, id, signal) {
  if (typeof client.rpc === 'function') {
    if (!clientsWithoutPageGoals.has(client)) {
      const withGoals = await client.rpc('nask_read_library_with_page_goals').abortSignal(signal);
      if (!['PGRST202', '42883'].includes(withGoals.error?.code)) {
        return { row: checked(withGoals), partitioned: true, pageGoalsSupported: true };
      }
      clientsWithoutPageGoals.add(client);
    }
    const response = await client.rpc('nask_read_library').abortSignal(signal);
    if (!['PGRST202', '42883'].includes(response.error?.code)) {
      return { row: checked(response), partitioned: true };
    }
  }
  const row = checked(await client.from('nask_libraries').select('revision,library')
    .eq('user_id', id).abortSignal(signal).maybeSingle());
  return { row, partitioned: false };
}

export async function writeCloudLibrary(client, id, row, revision, library, partitioned, signal, pageGoalsSupported = false) {
  if (partitioned) {
    return checked(await client.rpc(pageGoalsSupported ? 'nask_write_library_with_page_goals' : 'nask_write_library', {
      expected: row?.revision ?? null, next_revision: revision, snapshot: library,
    }).abortSignal(signal));
  }
  if (new Blob([JSON.stringify(library)]).size > 14_000_000) throw new CloudQuota();
  const table = () => client.from('nask_libraries');
  const result = await (row
    ? table().update({ revision, library }).eq('user_id', id).eq('revision', row.revision)
    : table().insert({ user_id: id, revision, library }))
    .select('revision').abortSignal(signal).maybeSingle();
  return result.error?.code === '23505' ? false : Boolean(checked(result));
}

export function createSync({ read, store, ready, report, showConflicts }) {
  let account;
  let controller;
  let queued = false;
  let conflicts = [];
  const decisions = new Map();

  async function request() {
    if (!account || controller || !queued || !ready() || navigator.onLine === false) return;
    queued = false;
    const active = account;
    const current = controller = new AbortController();
    const { signal } = current;
    const timeout = setTimeout(() => current.abort(), 20_000);
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const { row, partitioned, pageGoalsSupported } = await readCloudLibrary(active.client, active.id, signal);
        signal.throwIfAborted();
        if (!ready()) { queued = true; return; }
        const snapshot = read();
        const cloudView = library => {
          if (pageGoalsSupported || !library.pageGoals) return library;
          const { pageGoals, ...withoutPageGoals } = library;
          return withoutPageGoals;
        };
        const remote = row ? readLibrary(pageGoalsSupported ? row.library
          : { ...row.library, pageGoals: snapshot.base.pageGoals }) : snapshot.base;
        const merged = mergeLibraries(snapshot.base, snapshot.library, remote, decisions);
        conflicts = merged.conflicts;
        showConflicts(conflicts);
        if (conflicts.length) {
          report('Bazı kayıtlar iki cihazda da değişti.');
          return;
        }
        if (!await store(snapshot, merged.library, remote)) continue;
        signal.throwIfAborted();
        const cloudLibrary = cloudView(merged.library);
        const synced = () => report(!pageGoalsSupported && (merged.library.pageGoals || remote.pageGoals)
          ? 'Sayfa hedefleri bu cihazda saklanıyor.' : 'Kayıtlar hesabınla eşitlendi.');
        if (same(cloudLibrary, cloudView(row ? remote : blankLibrary()))) {
          decisions.clear();
          synced();
          return;
        }

        const revision = crypto.randomUUID();
        if (!await writeCloudLibrary(active.client, active.id, row, revision, cloudLibrary, partitioned, signal, pageGoalsSupported)) continue;
        signal.throwIfAborted();

        const latest = read();
        const syncedBase = pageGoalsSupported ? merged.library
          : readLibrary({ ...cloudLibrary, pageGoals: remote.pageGoals });
        if (!same(latest.base, remote) || !await store(latest, latest.library, syncedBase)) continue;
        signal.throwIfAborted();
        if (!same(latest.library, merged.library)) { queued = true; return; }
        decisions.clear();
        synced();
        return;
      }
      report('Diğer cihazda kayıt değişti. Eşitleme yeniden denenecek.');
    } catch (error) {
      if (account !== active) return;
      report(error instanceof CloudQuota ? 'Bulut kitaplık sınırına ulaşıldı. Yerel kayıtlar korundu; yedeğini indir.'
        : error instanceof SyncUnavailable ? 'Bulut eşitleme henüz hazır değil.'
        : 'Eşitleme bekliyor. Bu cihazdaki kayıtların güvende.');
    } finally {
      clearTimeout(timeout);
      if (controller === current) {
        controller = undefined;
        if (queued) void request();
      }
    }
  }

  return {
    connect(id, client) {
      controller?.abort();
      controller = undefined;
      account = id ? { id, client } : undefined;
      queued = false;
      conflicts = [];
      decisions.clear();
      showConflicts(conflicts);
      report(id ? 'Kayıtlar eşitleme bekliyor…' : 'Kayıtlar bu cihazda saklanır.');
      queued = Boolean(account);
      setTimeout(request, 0);
    },
    refresh(changed = false) {
      if (!account) return;
      if (changed || navigator.onLine === false) report('Kayıtlar eşitleme bekliyor…');
      queued = true;
      void request();
    },
    resolve(choice) {
      for (const { key } of conflicts) decisions.set(key, choice);
      this.refresh(true);
    },
  };
}
