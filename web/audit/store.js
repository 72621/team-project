const db =
  typeof indexedDB === 'undefined'
    ? null
    : new Promise((resolve, reject) => {
        const req = indexedDB.open('bzt-audit', 1)
        req.onupgradeneeded = () => req.result.createObjectStore('data')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
export async function asset(id) {
  const tx = (await db).transaction('data', 'readonly')
  const req = tx.objectStore('data').get(id)
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
export async function state(body, key, initial) {
  if (!db) {
    if (typeof window === 'undefined' && !body) return initial()
    throw Error('浏览器无法访问 IndexedDB，请允许本站使用本地存储。')
  }
  if (!body) {
    const saved = await asset('state')
    if (saved) return saved
    const old = localStorage.getItem(key)
    return old ? JSON.parse(old) : initial()
  }
  const snapshot = JSON.parse(JSON.stringify(body))
  const tx = (await db).transaction('data', 'readwrite'),
    store = tx.objectStore('data')
  return new Promise((resolve, reject) => {
    const req = store.get('revision')
    req.onsuccess = () => {
      if (req.result != null && req.result !== snapshot.rev) {
        tx.abort()
        return
      }
      snapshot.rev++
      store.put(snapshot, 'state')
      store.put(snapshot.rev, 'revision')
    }
    tx.onabort = () =>
      reject(Error(tx.error?.message || '其他标签页已更新，请备份当前改动后刷新。'))
    tx.oncomplete = () => resolve({ rev: snapshot.rev })
  })
}
