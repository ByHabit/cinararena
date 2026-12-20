/* Çınar Arena servis çalışanı: HİÇBİR ŞEYİ ÖNBELLEĞE ALMAZ.
   Amaç yalnızca tarayıcının kurulum şartını (kayıtlı fetch dinleyicisi) karşılamak.
   Önbellek olsaydı güncellemelerden sonra kullanıcı eski sürümü görürdü. */
self.addEventListener("install", function () {
    self.skipWaiting();
});

self.addEventListener("activate", function (olay) {
    olay.waitUntil(
        caches.keys().then(function (adlar) {
            return Promise.all(adlar.map(function (a) { return caches.delete(a); }));
        }).then(function () { return self.clients.claim(); })
    );
});

self.addEventListener("fetch", function () {
    /* respondWith cagrilmiyor: istek normal sekilde aga gidiyor. */
});
