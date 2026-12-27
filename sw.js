const CACHE="vtube-first-vt-logo-v5";
const ASSETS=["./","./index.html","./manifest.webmanifest","./vtube-master-logo.png","./vtube-icon-192.png","./vtube-icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener("fetch",e=>{if(e.request.method==="GET")e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request)))});
