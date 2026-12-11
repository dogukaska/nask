# Nask

[Nask’ı aç](https://dogukaska.github.io/nask/)

Kişisel okuma rafı, okuma listesi ve fiziksel kitap koleksiyonu. Türkçe, mobil uyumlu ve bağımlılıksız bir HTML/CSS/JavaScript uygulaması.

## Kullanım

- **Rafım:** Yıl seçimi, sürüklenebilir kitap kapakları, yıllık hedef ve okuma istatistikleri.
- **Okuma Listem:** Kitap adı, yazar veya ISBN ile arama; mevcut kayıtlarından, Open Library ve Google Books’tan seçim; barkod tarama veya elle ekleme. Okuma durumunu, sayfayı ve tarihi kaydet. Birden fazla okumanın bitirme tarihlerini ekleyebilirsin.
- **Kitap ayrıntıları:** Tür, dil, etiket, not, sayfa numaralı alıntı, 1–5 puan ve değerlendirme. Bitmiş veya yarıda bırakılmış kitaplardan yeni okuma oturumu başlatılabilir; eski ilerleme korunur.
- **İstatistikler:** Aylık ve yıllık bitirme/sayfa grafikleri; yazar, yayınevi, tür, dil, etiket ve raf dağılımları.
- **Kütüphanem:** Fiziksel kitaplarını raflara ayır, raf adını değiştir veya rafları birleştir. ISBN ile arama, sayfalama ve CSV aktarımı mevcut.
- **Yedekler:** JSON ile tüm kitaplığını, ilerleme kayıtlarını, hedefleri, rafları ve özel kapakları yedekle. 1000Kitap CSV dosyasından okuma geçmişini aktar.
- **Kapaklar:** Katalog kapağı veya cihazdan özel JPEG kapak. İşlenen fotoğraflar en büyük kenarı 900 piksel olacak şekilde sıkıştırılır.
- **Hesap:** Üyeliksiz kayıtlar bu tarayıcıda, hesaplı kayıtlar ayrı yerel alanda tutulur. Dijital Çakı hesabı ile cihazlar arası eşitleme yapılır. Çakışmalarda yerel veya bulut sürümünü seç.

## Depolama ve çevrimdışı kullanım

IndexedDB, kitaplık için ana yerel depodur. İlk açılış eski LocalStorage verisini kopyalar; eski kaynak kurtarma için olduğu gibi bırakılır. Özel kapakların eski cihaz veritabanındaki kopyaları da uygun kayıtlarla eşleşince kitaplığa taşınır. Yeni kayıtlar eski uygulama sürümünde görünmez; birden fazla sekmede farklı sürümlerle düzenleme yapma. Yedeklerini düzenli indir.

Service worker ilk başarılı çevrimiçi açılıştan sonra Nask’ın kendi uygulama dosyalarını önbelleğe alır. Kullanılabilirse ortak hesap modüllerinin yalnızca herkese açık, sabit JavaScript dosyaları da çevrimdışı açılış için önbelleğe alınır. Katalog sorgusu, harici kapak, giriş ve bulut eşitleme internet gerektirebilir. Ortak hesap modülleri başka bir Dijital Çakı deposundan sunulur; yerel geliştirmede misafir modu çalışır. Hesap modülü erişilemezse giriş yapılamaz, mevcut yerel misafir verisi korunur.

## Geliştirme

Node.js 24 ve Python 3 gerekir.

- `npm test` — iş mantığı testleri
- `npm run check` — JavaScript sözdizimi doğrulaması
- `npm start` — http://127.0.0.1:3211/

Her push ve PR için GitHub Actions test çalıştırır. Yeni dağıtımda değişen dosya URL’leri, `sw.js` önbellek adı ve precache listesi birlikte güncellenmelidir.

## Supabase

Mevcut dağıtım `supabase/nask-libraries.sql` tablosunu kullanabilir. Kullanıcı başına tek satırda 15 MB sınırı vardır. Alternatif `supabase/nask-partitioned.sql`, kayıtları ayrı satırlarda saklayan ve atomik revizyon kontrollü yazma sağlayan iki RPC tanımlar. Yeni istemci RPC yoksa mevcut tabloyu kullanır. Özel kapaklar da veriyle eşitlenir; eski 15 MB sınırına ulaşılırsa yerel kayıtlar kalır, bulut yazımı başarısız olabilir.

**Üretim geçişi:** Önce staging üzerinde iki hesap, eski kayıtlar, eşzamanlı yazma, silme, RLS ve eski istemci davranışı test edilmeli. Yeni istemci yayınlandıktan sonra eski açık istemciler kapatılmalı; ardından SQL uygulanmalı. İlk değişiklik eski kaydı bölümlenmiş tablolara kopyalar; eski tablo silinmez. Eski istemciler bölümlenmiş verileri okuyamaz ve eski satırı değiştirmeleri RLS ile engellenir; güncel uygulamaya geçmeleri gerekir. Geri dönüş için yeni tablolardan güncel verinin yedeği alınmalı; eski tabloya doğrudan dönmek yeni işlem kaybına yol açabilir.

## Gizlilik

Katalog aramaları Open Library ve Google Books’a gider. Hesap ve bulut verileri Supabase üzerinden işlenir. Yerel yedek özel kapaklar dahil kişisel veriler içerir. Service worker özel JSON veya hesap API yanıtlarını önbelleğe almaz.

[Sürüm notları](CHANGELOG.md)


## Film ve diziler (v1.12.0)

Kitap ekranından bağımsız `media.html` arşivi; film, dizi, izleme listesi, sezon/bölüm ve kişisel puanlar. Kayıtlar ayrı IndexedDB anahtarlarında ve oturum açıldığında ayrı `nask_media_archives` tablosunda tutulur. Kitap verileriyle birleşmez. Eşitleme çakışmalarında otomatik veri ezilmez; yerel JSON yedek alınabilir.

Katalog için `supabase/nask-media.sql` ve `supabase/functions/nask-media-catalog/index.ts` kullanılır. Edge Function Secrets ekranına `TMDB_TOKEN` (API Read Access Token) ve `OMDB_API_KEY` eklenir; TVmaze anahtarsızdır. Otomatik arama için kullanıcı oturumu gerekir. Anahtarlar istemciye gönderilmez. Manuel kayıtlar internet olmadan da çalışır. Hikâye görseli 1080×1920 PNG olarak cihazda oluşturulur; paylaşım menüsü uygun cihazlarda açılır, Instagram'a kendiliğinden gönderilmez. CORS nedeniyle afiş indirilemezse sade bir görsel kullanılır.
