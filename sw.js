const CACHE="vtube-cloud-v39";
const ASSETS=["./","./index.html","./app.css","./app.js","./supabase-client.js","./manifest.webmanifest","./vtube-share-card.jpg","./vtube-logo-transparent.png","./vtube-icon-192-transparent.png","./vtube-icon-512-transparent.png","./vtube-master-logo.png","./vtube-icon-192.png","./vtube-icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET")return;
  const url=new URL(e.request.url);
  if(url.pathname.startsWith("/api/")||url.pathname.endsWith("/supabase-config.js"))return;
  const isCode=e.request.mode==="navigate"||/\.(html|css|js|webmanifest)$/.test(url.pathname)||url.pathname.endsWith("/");
  if(isCode){
    e.respondWith(
      fetch(e.request).then(res=>{
        const copy=res.clone();
        caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});
        return res;
      }).catch(()=>caches.match(e.request))
    );
    return;
  }
  e.respondWith(caches.match(e.request).then(cached=>cached||fetch(e.request)));
});
