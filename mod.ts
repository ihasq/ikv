interface IDBObjectStore {
  openKeyCursor(
    range?: IDBKeyRange | IDBValidKey,
    direction?: IDBCursorDirection,
  ): IDBRequest;
}

export function promisifyRequest<T = undefined>(
  request: IDBRequest<T> | IDBTransaction,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // @ts-ignore
    request.oncomplete = request.onsuccess = () => resolve(request.result);
    // @ts-ignore
    request.onabort = request.onerror = () => reject(request.error);
  });
}

export type UseStore = <T>(
  txMode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T | PromiseLike<T>,
) => Promise<T>;

export function createStore(dbName: string, storeName: string): UseStore {
  let dbp: Promise<IDBDatabase> | undefined;
  
  const getDB = () => {
    if (dbp) return dbp;
    const req = indexedDB.open(dbName);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName);
    dbp = promisifyRequest(req);
    // Safariでの接続断切断時の再接続用ハンドラ
    dbp.then((db) => (db.onclose = () => (dbp = undefined)));
    return dbp;
  };

  return (txMode, callback) =>
    getDB().then((db) =>
      callback(db.transaction(storeName, txMode).objectStore(storeName)),
    );
}

let defaultGetStoreFunc: UseStore | undefined;
function defaultGetStore() {
  if (!defaultGetStoreFunc) defaultGetStoreFunc = createStore('keyval-store', 'keyval');
  return defaultGetStoreFunc;
}

export function get<T = any>(
  key: IDBValidKey,
  customStore = defaultGetStore(),
): Promise<T | undefined> {
  return customStore('readonly', (store) => promisifyRequest(store.get(key)));
}

export function set(
  key: IDBValidKey,
  value: any,
  customStore = defaultGetStore(),
): Promise<void> {
  return customStore('readwrite', (store) => {
    store.put(value, key);
    return promisifyRequest(store.transaction);
  });
}

export function setMany(
  entries: [IDBValidKey, any][],
  customStore = defaultGetStore(),
): Promise<void> {
  return customStore('readwrite', (store) => {
    entries.forEach(([k, v]) => store.put(v, k));
    return promisifyRequest(store.transaction);
  });
}

export function getMany<T = any>(
  keys: IDBValidKey[],
  customStore = defaultGetStore(),
): Promise<T[]> {
  return customStore('readonly', (store) =>
    Promise.all(keys.map((k) => promisifyRequest(store.get(k)))),
  );
}

export function update<T = any>(
  key: IDBValidKey,
  updater: (oldValue: T | undefined) => T,
  customStore = defaultGetStore(),
): Promise<void> {
  return customStore('readwrite', (store) =>
    // トランザクション維持のため、明示的なPromiseとコールバックを使用
    new Promise((resolve, reject) => {
      store.get(key).onsuccess = function () {
        try {
          store.put(updater(this.result), key);
          resolve(promisifyRequest(store.transaction));
        } catch (err) {
          reject(err);
        }
      };
    })
  );
}

export function del(
  key: IDBValidKey,
  customStore = defaultGetStore(),
): Promise<void> {
  return customStore('readwrite', (store) => {
    store.delete(key);
    return promisifyRequest(store.transaction);
  });
}

export function delMany(
  keys: IDBValidKey[],
  customStore = defaultGetStore(),
): Promise<void> {
  return customStore('readwrite', (store) => {
    keys.forEach((k) => store.delete(k));
    return promisifyRequest(store.transaction);
  });
}

export function clear(customStore = defaultGetStore()): Promise<void> {
  return customStore('readwrite', (store) => {
    store.clear();
    return promisifyRequest(store.transaction);
  });
}

export function keys<KeyType extends IDBValidKey>(
  customStore = defaultGetStore(),
): Promise<KeyType[]> {
  return customStore('readonly', (store) =>
    promisifyRequest(store.getAllKeys() as IDBRequest<KeyType[]>),
  );
}

export function values<T = any>(customStore = defaultGetStore()): Promise<T[]> {
  return customStore('readonly', (store) =>
    promisifyRequest(store.getAll() as IDBRequest<T[]>),
  );
}

export function entries<KeyType extends IDBValidKey, ValueType = any>(
  customStore = defaultGetStore(),
): Promise<[KeyType, ValueType][]> {
  return customStore('readonly', (store) =>
    Promise.all([
      promisifyRequest(store.getAllKeys() as IDBRequest<KeyType[]>),
      promisifyRequest(store.getAll() as IDBRequest<ValueType[]>),
    ]).then(([keys, values]) => keys.map((key, i) => [key, values[i]])),
  );
}
