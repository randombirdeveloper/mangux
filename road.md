# Mangux geliştirme yol haritası

Bu belge uygulama sırasını ve her aşamada beklenen kanıtı tutar. Ürün kapsamı, iş kuralları ve kabul senaryoları [plan.md](plan.md) içindedir. Teknik kararlar [architecture.md](architecture.md), dış veri koşulları [research.md](research.md) içinde tutulur. Bir aşamanın işi, çıkış koşulu gözlenince tamamlanmış sayılır.

## Aşama 0 · Planlama

- [x] Referans ürün karşılaştırması ve kaynak izin durumları.
- [x] Temel ürün kapsamı, mimari, geliştirme yönergeleri ve depo becerisi.
- [x] Prototip akışı, çevrimdışı ve senkron kuralları, yayın engelleri ve ertelenen işler.
- [x] Geliştirme derlemesi için referans Android ve iOS cihazı, ağ ve açılış ölçüm yöntemini belirlemek. ([Ölçüm protokolü](docs/measurement-protocol.md))

Kurgusal veriyle çalışma canlı kaynak, Supabase projesi, mağaza hesabı ve profil alan adı hazırlıklarından bağımsız başlar.

## Aşama 1 · Mobil iskelet ve tasarım sistemi

- [x] Git ve Expo/TypeScript iskeleti, kök Stack, beş JavaScript Tabs sekmesi, alias, lockfile, lint ve typecheck.
- [x] `bottom-bar` ve `head-bar` modülleri, normal geri ve derin bağlantı girişleri, snake animasyonu, ekran ölçüsü değişimleri ve Reduce Motion.
- [x] Zustand tercih hydration, tema token’ları, siyah/kırmızı varsayılanı, açık/koyu/sistem, zemin ve vurgu seçenekleri.
- [x] Türkçe ve İngilizce sözlükler, tipli anahtarlar, formlar ve ekran okuyucu metinleri. Çeviri ve alias kontrolü CI’ye bağlanır.
- [ ] Yerel bağımlılıkları içeren iOS ve Android geliştirme derlemesiyle temel cihaz denemesi. (`expo-dev-client` ve `assets/` PNG ikon/splash varlıkları eklendi; fiziksel iOS ve Android cihaz derleme doğrulaması bekleniyor.)

Çıkış kanıtı iki platformda beş sekme, geri dönme, dil değişimi, tema ve animasyon davranışını gösteren cihaz kontrolüdür. Ardından cihazda ilk kayıt akışı geliştirilir.

## Aşama 2 · Cihazda çalışan takip prototipi

- [x] Beş kategorili kurgusal katalog, ortak kart ve carousel, Ana Sayfa rafları, Keşfet, detay ve iptal edilebilir Ara.
- [x] SQLite şema sürümü ve repository. Elle eser ekleme, `+1`, özel bölüm, kesirli chapter, bilinmeyen toplam, durum, puan, favori, not ve geri alma.
- [x] Aynı iş kurallarından üretilen misafir istatistikleri. Boş sonuç, kaynak kesintisi, erişilebilirlik ve kayıt hatasında form girdisini koruma.
- [x] Yeniden açılış, çevrimdışı düzenleme ve listeye tekrar ekleme testleri. Film/bölüm/chapter ve süre için kabul fixture’ı.
- [ ] Referans cihazda açılış, alt çubuk ve carousel başlangıç ölçümü. Sadece gözlenen render maliyetinde optimizasyon.

Çıkış kanıtı kaynak anahtarı veya hesap olmadan kurgusal bir eseri bulup takibe ekleme ve bağlantı kapalıyken film, dizi, manhwa ilerlemesini yeniden açılışta görmedir. [Takip kuralları](plan.md#takip-kuralları)

## Aşama 3 · Supabase hesap ve senkron

- [ ] Supabase geliştirme ortamı, sırlar, migration, üretilen tipler ve RLS. Giriş, kayıt, doğrulama, parola sıfırlama, Beni Hatırla ve çıkış. Auth geri dönüş adresleri staging’de doğrulanır. (`supabase/config.toml`, `supabase/seed.sql`, 67 doğrulamalı pgTAP `rls_and_rpcs.test.sql`, CI `supabase-db` işi, `SupabaseOutboxSyncAdapter`, `SupabaseGuestMergeAdapter`, `SupabaseLibraryPullAdapter`, `LibrarySyncOrchestrator` (`NetInfo` + `AppState`), `SupabaseAccountDataRemoteAdapter` (`request_account_export` / `request_account_deletion`) ve `DeferredNativeSqliteDriver` hata yüzeyi birim/entegrasyon testleriyle doğrulandı; canlı staging ortamı, auth redirect ve iki cihazlı senkron doğrulaması harici Supabase projeleri gerektirir.)
- [x] Misafir aktarım önizlemesi, atlama ve atomik aktarım. Tekrar edilen batch, bağlantı kesilmesi ve hesabın değişmesiyle kayıt kaybı oluşmaz.
- [x] Hesap kapsamlı outbox ve idempotent sunucu yazısı. Aynı bölüm, ayrı bölüm ve farklı değer çakışmalarını ilgili kural çözer. Kişisel istatistik aynı olaylardan hesaplanır.
- [x] Veri dışa aktarma, hesap silme ve kullanıcı izolasyonu. RLS doğrulaması kullanıcı, başka hesap ve anonim rollerle yapılır.

Çıkış kanıtı iki cihaz ve iki hesapta oturum yeniden açılışı, kayıp sunucu cevabı, misafir aktarımı ve eşzamanlı ilerleme testleridir. [Oturum ve senkron](plan.md#oturum-ve-cihazlar-arası-senkron)

## Aşama 4 · İzinli katalog ve API bütçesi

Bu aşamanın sözleşme ve kurgusal katalog işleri aşama 2 ile yürüyebilir. Canlı trafik ilgili sağlayıcı ve alan için izin kaydı hazır olduğunda açılır.

- [ ] TMDB için alan/kapak/indeks/cache/public profil izin matrisi ve kabul edilen kullanım koşulları. Sunucu anahtarı, şema doğrulama, canonical kimlik ve kaynak kapatma. ([Sağlayıcı matrisi](docs/provider-policy-matrix.md), TMDB adaptörü, Zod doğrulama ve kill-switch hazır; canlı trafik ticari lisans ve sunucu anahtarı onayına kadar `disabled` tutulur.)
- [x] Tipli katalog API’si, Postgres FTS/trigram, cursor ve izinli sıcak raflarla başlangıç indeksi. Dil/bölge, TTL, silme, sınırlı kuyruğa alma ve `429` davranışı.
- [x] Yerel indeks sonucu ve tek sağlayıcılı fallback, atıf ve kısmi yanıt. Kaynak kapanmasında uygulama izinli kalan veriyi ve özel takip kaydını açar.
- [ ] Kataloglu her ek kategori için aday ve veri örneklemi. Anime, manga ve manhwa kapak, başlık, kategori ve bölüm bilgisinin izinli ve yeterli olduğu yerlerde canlı keşfi açmak.

Çıkış kanıtı açık kategorilerin izinli verisi, kota/askıya alma/silme testleri ve sağlayıcı çağrısı ölçümüdür. Kaynak hazır değilse kategori geçici olarak özel takip kapsamındadır. Film ve dizi kataloglarının yayın durumu [ürün yayın kararına](plan.md#yayın-kararı) göre belirlenir.

## Aşama 5 · Paylaşılan profil ve yayın doğrulaması

Profil geliştirmesi, hesap kimliği ve izinli public veri modeli hazır olduğunda başlayabilir. Alan adı ve mobil uygulama kimlikleri paylaşım linkini doğrulamak için gerekir.

- [x] Gizli/açık profil, düzenlenebilir vitrin, toplam süre ve kategori sayaçları. Açık görünüm önizlemesi, benzersiz handle ve izinli alan sözleşmesi.
- [ ] HTTPS profil fallback, mobil `App Links` ve `Universal Links`, paylaşım, adres değişimi ve gizliye alma. Web ve mobilin aynı görünürlük kuralını kullandığını doğrulamak. (Edge `public-profile` JSON/HTML fallback, `noindex`/`no-store` ve `.well-known` manifest şablonları uygulandı ve test edildi; bkz. [Web kapsamı](docs/web-scope.md); canlı alan adı ve mağaza kimliği ilişkilendirmesi harici ortam gerektirir.)
- [ ] TestFlight ve Android kapalı dağıtım, TR/EN ve erişilebilirlik, profil/RLS, kaynak kesintisi, offline outbox ve gerçek cihaz testleri. Sayısal hedeflere ilişkin ölçüm kaydı. (`.maestro/` E2E akışları ve birim/entegrasyon testleri hazır; TestFlight/Android kapalı dağıtım ve fiziksel cihaz testleri harici hesap ve cihaz gerektirir.)
- [ ] Uygulama ve sunucu dağıtım konfigürasyonu, staging restore provası, gizlilik ve veri silme doğrulaması. Sürüm kapsamını ve açık katalog kategorilerini belgelemek. (`eas.json`, `.github/workflows/ci.yml` ve [Web kapsamı](docs/web-scope.md) hazır; canlı staging restore provası ve mağaza/sunucu dağıtım doğrulaması harici ortam gerektirir.)

Çıkış kanıtı [uçtan uca senaryoların](plan.md#uçtan-uca-kabul-senaryoları) kanıtı ve [yayın kararının](plan.md#yayın-kararı) verilmesidir.

## Açık bağımlılıklar

| Karar | Etkilediği iş | Doğrulama |
| --- | --- | --- |
| Referans cihaz ve OS kapsamı | Fiziksel cihaz ve performans kabulü | Android/iOS için kullanılabilir cihaz ve derleme profili kaydı |
| Supabase geliştirme ve staging ortamı | Hesap, senkron ve RLS | Ortam ayrımı, redirect, test hesabı ve sır erişimi |
| TMDB koşulları ve yayın biçimi | Film ve dizi canlı katalog | API kullanım kategorisi, atıf, indeks, kapak ve yayın yüzeyi |
| Anime/manga/manhwa kaynağı | İlgili kategoride canlı keşif | Kaynak kullanım izni, veri örneklemi ve başarısızlık davranışı |
| Profil alan adı ve uygulama kimlikleri | Herkese açık URL ve mobil bağlantı | HTTPS, web fallback, Android/iOS ilişkilendirme doğrulaması |
| Mağaza hesapları | Kapalı dağıtım ve yayın | Yayın yetkisi, dağıtım derlemesi ve gerekli mağaza içeriği |

Sonraki sürüm fikirlerinin durumu [kapsam ve öncelik tablosunda](plan.md#kapsam-ve-öncelik) tutulur. Somut ihtiyaç ve kabul ölçütü oluştuğunda ayrı planlanır.
