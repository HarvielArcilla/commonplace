// What commonBooks keeps on this computer that's too big for settings: how
// long each book is, measured once, and your own paper. Losing it costs
// nothing but doing it again.

const STORE = 'kept'
let opening = null
const db = () => (opening ||= new Promise((resolve, reject) => {
  const ask = indexedDB.open('commonplace-books', 1)
  ask.onupgradeneeded = () => ask.result.createObjectStore(STORE)
  ask.onsuccess = () => resolve(ask.result)
  ask.onerror = () => reject(ask.error)
}))
const done = (ask) => new Promise((resolve, reject) => { ask.onsuccess = () => resolve(ask.result); ask.onerror = () => reject(ask.error) })

const MOST = 200 // books

export async function kept (key) {
  try { return (await done((await db()).transaction(STORE).objectStore(STORE).get(key)))?.value ?? null } catch { return null }
}

export async function keep (key, value) {
  try {
    const store = (await db()).transaction(STORE, 'readwrite').objectStore(STORE)
    await done(store.put({ value, at: Date.now() }, key))
    const [keys, all] = await Promise.all([done(store.getAllKeys()), done(store.count())])
    if (all <= MOST) return
    const ages = await Promise.all(keys.map(async (k) => [k, (await done(store.get(k))).at]))
    for (const [k] of ages.sort((a, b) => a[1] - b[1]).slice(0, all - MOST)) store.delete(k)
  } catch {}
}
