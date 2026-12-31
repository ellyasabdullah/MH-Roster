const SW_VERSION = 'v5';
const SHARE_CACHE_NAME = 'flight-roster-share-cache-v1';
const SHARE_IDB_NAME = 'mh-roster-share-db';
const SHARE_IDB_STORE = 'files';

let pendingSharedFile = null;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function saveSharedFileToIDB(record) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SHARE_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SHARE_IDB_STORE)) {
          db.createObjectStore(SHARE_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(SHARE_IDB_STORE, 'readwrite');
        tx.objectStore(SHARE_IDB_STORE).put(record, 'latest');
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      };
      req.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. Direct fallback endpoint for index.html to retrieve the shared file from sw.js memory
  if (event.request.method === 'GET' && url.pathname.endsWith('/get-shared-roster')) {
    event.respondWith((async () => {
      if (pendingSharedFile) {
        const { buffer, type, safeName } = pendingSharedFile;
        pendingSharedFile = null;
        return new Response(buffer, {
          status: 200,
          headers: {
            'Content-Type': type,
            'X-File-Name': safeName,
            'X-Shared-Roster': '1'
          }
        });
      }
      const cache = await caches.open(SHARE_CACHE_NAME);
      const cacheKey = new URL('shared-roster-file', self.registration.scope).href;
      const hit = await cache.match(cacheKey);
      if (hit) {
        const buf = await hit.arrayBuffer();
        const headers = new Headers(hit.headers);
        headers.set('X-Shared-Roster', '1');
        await cache.delete(cacheKey);
        return new Response(buf, { status: 200, headers });
      }
      return new Response('', { status: 204 });
    })());
    return;
  }

  // 2. Receive shared PDF / Excel files from Android Web Share Target
  if (event.request.method === 'POST' && url.pathname.includes('/share-target')) {
    event.respondWith((async () => {
      let redirectParams = 'shared=1&sw=' + SW_VERSION + '&t=' + Date.now();
      try {
        const formData = await event.request.formData();
        let file = formData.get('roster_file');
        if (!file || typeof file !== 'object' || typeof file.arrayBuffer !== 'function') {
          file = null;
          for (const val of formData.values()) {
            if (val && typeof val === 'object' && typeof val.arrayBuffer === 'function') {
              file = val;
              break;
            }
          }
        }

        if (file) {
          const buffer = await file.arrayBuffer();
          const name = file.name || 'shared-roster';
          const type = file.type || 'application/octet-stream';
          const safeName = encodeURIComponent(name);

          // Store in IndexedDB (primary), SW memory (secondary), and CacheStorage (tertiary)
          await saveSharedFileToIDB({ buffer: buffer.slice(0), name, type, ts: Date.now() });
          pendingSharedFile = { buffer: buffer.slice(0), type, safeName };

          try {
            const cache = await caches.open(SHARE_CACHE_NAME);
            const cacheKey = new URL('shared-roster-file', self.registration.scope).href;
            await cache.put(
              cacheKey,
              new Response(buffer, {
                status: 200,
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'X-File-Name': safeName
                }
              })
            );
          } catch (_) {}
        } else {
          redirectParams = 'shared=empty&sw=' + SW_VERSION;
        }
      } catch (err) {
        console.error('Share target error:', err);
        redirectParams = 'shared=error&sw=' + SW_VERSION + '&msg=' + encodeURIComponent(err && err.message ? err.message : 'parse');
      }

      const redirectUrl = new URL('./?' + redirectParams, self.registration.scope).href;
      return Response.redirect(redirectUrl, 303);
    })());
  }
});
