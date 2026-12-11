# Nask

[Nask’ı aç](https://dogukaska.github.io/nask/)

Türkçe, mobil uyumlu kişisel kitap, film ve dizi arşivi. HTML, CSS ve JavaScript ile geliştirilmiştir.

## Özellikler

- Kitap rafı, okuma listesi, fiziksel kütüphane ve koleksiyonlar.
- Kitap arama, ISBN tarama, okuma ilerlemesi, hedefler, alıntılar ve yıldız puanı.
- Film ve dizi arşivi, izleme listesi, sezon ve bölüm takibi.
- Katalog araması: Open Library, Google Books, TMDB, OMDb ve TVmaze.
- Grafikler, takvim, zaman çizelgesi, yıllık özet ve dağılımlar.
- JSON yedekleri, kitap CSV aktarımı, çevrimdışı manuel kayıt ve hesap eşitlemesi.
- Açık/koyu tema ve cihazda oluşturulan paylaşılabilir hikâye görselleri.

## Geliştirme

Node.js 24 ve Python 3 gerekir.

- `npm test` — birim testleri
- `npm run check` — JavaScript sözdizimi kontrolü
- `npm start` — yerel uygulama (http://127.0.0.1:3211/)

GitHub Actions, birim, tarayıcı ve veritabanı testlerini çalıştırır. Dağıtımda değişen varlıkların sürümleri ve service worker önbellek listesi birlikte güncellenmelidir.
Hesap ve katalog entegrasyonları harici hizmetler gerektirir; yerel geliştirmede manuel kayıt kullanılabilir. Sunucu tarafı katalog anahtarları ortam değişkenlerinden alınır; istemci koduna eklenmemelidir.

## Gizlilik

Kitap ve film/dizi kayıtları ayrı yerel arşivlerde tutulur. Oturum açıldığında eşitleme Supabase üzerinden yapılır. Katalog aramaları ilgili harici hizmetlere iletilir. JSON yedekleri kişisel veri içerir; paylaşmadan önce içeriğini kontrol et. Service worker yalnızca uygulamanın herkese açık dosyalarını önbelleğe alır, özel hesap API yanıtlarını saklamaz.

[Sürüm notları](CHANGELOG.md)
