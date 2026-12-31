<!-- ... existing code ... -->
self.addEventListener('fetch', (event) => {
const url = new URL(event.request.url);
​if (event.request.method === 'POST' && url.pathname.includes('/share-target')) {
event.respondWith((async () => {
let redirectParams = 'shared=1&t=' + Date.now();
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
​if (file) {
const buffer = await file.arrayBuffer();
const cache = await caches.open(SHARE_CACHE_NAME);
const cacheKey = new URL('shared-roster-file', self.registration.scope).href;
const safeName = encodeURIComponent(file.name || 'shared-roster');
await cache.put(
cacheKey,
new Response(buffer, {
status: 200,
headers: {
'Content-Type': file.type || 'application/octet-stream',
'X-File-Name': safeName
}
})
);
} else {
redirectParams = 'shared=empty';
}
} catch (err) {
console.error('Share target error:', err);
redirectParams = 'shared=error&msg=' + encodeURIComponent(err && err.message ? err.message : 'parse');
}
​// Redirect directly without postMessage so an already-open tab doesn't steal & delete the file before navigation
const redirectUrl = new URL('./?' + redirectParams, self.registration.scope).href;
return Response.redirect(redirectUrl, 303);
})());
}
});