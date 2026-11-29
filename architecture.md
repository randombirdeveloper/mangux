# Mangux mimarisi

## Sistem ve teknoloji kararları

```mermaid
flowchart LR
  M[Expo iOS ve Android] --> G[Katalog API]
  M --> A[Supabase Auth]
  M --> U[Takip ve profil API]
  M --> L[(Yerel SQLite)]
  W[HTTPS herkese açık profil] --> P[Profil okuma modeli]
  U --> D[(Supabase Postgres)]
  P --> D
  G --> D
  G --> Q[Görev kuyruğu]
  C[Cron] --> Q
  Q --> J[Katalog işçisi]
  J --> S[İzinli sağlayıcı API]
  J --> D
```

| Katman | Seçim ve sorumluluk |
| --- | --- |
| Mobil | Expo managed, React Native, Expo Router Stack ve özelleştirilebilir JavaScript Tabs, TypeScript. [Expo JavaScript Tabs](https://docs.expo.dev/router/advanced/tabs/) |
| UI | React Native Reusables ile uyumlu headless primitive’ler, semantik token’lar, Reanimated, Expo Image. `Button`, `Dialog`, `Select`, `Sheet`, `Switch`, `Tabs`, ortak kart ve carousel. [React Native Reusables](https://reactnativereusables.com/) · [Expo Image](https://docs.expo.dev/versions/latest/sdk/image/) |
| İstemci durumu | Zustand tema, dil, filtre ve oturumun UI durumunu taşır. TanStack Query sunucu okumasını, istek önbelleğini ve invalidation’ı yönetir. Expo SQLite misafir verisi, hesap kapsamlı çevrimdışı kopya ve outbox sahibidir. [Zustand persist](https://zustand.docs.pmnd.rs/middlewares/persist) · [TanStack Query React Native](https://tanstack.com/query/latest/docs/framework/react/react-native) · [Expo SQLite](https://docs.expo.dev/versions/latest/sdk/sqlite/) |
| Sunucu | Supabase Auth, Postgres, Storage, Edge Functions, Cron ve Queues. RLS hesap verisini sınırlar. İzinli uzun işler gerektiğinde ayrı worker sürecinde yürütülür. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Queues](https://supabase.com/docs/guides/queues) · [Cron](https://supabase.com/docs/guides/cron) · [Edge Function sınırları](https://supabase.com/docs/guides/functions/limits) |
| Sözleşme | Zod çalışma zamanı şeması, Postgres’ten üretilen Supabase tipleri, i18next, react-i18next ve Expo Localization. [i18next TypeScript](https://www.i18next.com/overview/typescript) · [Expo Localization](https://docs.expo.dev/versions/latest/sdk/localization/) |

Expo uyumlu SDK ve paket sürümleri iskelet kurulurken seçilir ve lockfile ile sabitlenir. Tab bar, Reanimated ve oturum adaptörü ilk aşamada gerçek Android ve iOS derlemesinde doğrulanır.

## Klasör ve bağımlılık düzeni

```text
src/
  app/
    _layout.tsx
    (tabs)/
      _layout.tsx
      index.tsx
      discover.tsx
      search.tsx
      library.tsx
      profile.tsx
    media/
      [id].tsx
    auth/
      sign-in.tsx
      sign-up.tsx
      callback.tsx
      reset-password.tsx
    profile/
      settings.tsx
      statistics.tsx
    u/
      [handle].tsx
  components/
    bottom-bar/
      index.tsx
      use-tab-indicator.ts
    head-bar/
      index.tsx
    media-card/
      index.tsx
    media-carousel/
      index.tsx
    ui/
  features/
    auth/
    catalog/
    discover/
    search/
    library/
    stats/
    profile/
    settings/
  theme/
  i18n/
    locales/
      tr/
      en/
  lib/
    config/
    query/
    storage/
    supabase/
supabase/
  functions/
    _shared/
      catalog/
        providers/
    catalog-api/
    catalog-worker/
    public-profile/
  migrations/
  tests/
```

- Alias eşlemesi `@/*` → `src/*`. Örnekler `@/components/bottom-bar` ve `@/features/catalog`. Modüller arası çağrı küçük ve açık giriş noktalarından, modül içi çağrı kısa göreli import’lardan geçer. TypeScript, Metro, lint ve test çözümlemesini birlikte doğrula. Supabase Edge ve mobilin ortak sözleşme ihtiyacı doğduğunda iki ortamın desteklediği küçük bir paket kullan. [Expo TypeScript](https://docs.expo.dev/guides/typescript/)
- Expo rotası → feature ekranı → kullanım senaryosu hook’u → repository arayüzü → yerel ya da uzak adaptör. Küçük ortak UI, tema, i18n ve `lib` katmanları feature’a bağımlı olmaz. Bileşen API çağrısı yapmaz. İş mantığı, I/O ve görsel davranış bağımsız doğrulanabilir.
- Örnek hook’lar `useCatalogSearch`, `useDebouncedValue`, `useMediaDetails`, `useTrackProgress`, `useGuestMerge`, `useProfileStats`, `useThemePreferences`, `useTabIndicator`. Saf hesap, eşleme ve validasyon modül fonksiyonlarında kalır. Hook, React yaşam döngüsü ve kullanım senaryosu orkestrasyonu taşır.
- TS bayrakları `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. Harici payload `unknown` olarak doğrulanır. `MediaKind`, `TrackingStatus`, `AppError` ve ilerleme modeli ayrık birleşimlerle tasarlanır. Film, sezon/bölüm ve chapter/cilt kendi ilerleme birimlerini kullanır. `null`, bilinmeyen toplam, gerçek sıfır, boş değer ve uygulanamaz alan ayrı anlam taşır.

## Postgres veri modeli

| Yapı | Sorumluluk ve bütünlük |
| --- | --- |
| `media`, `media_aliases`, `media_relations` | Kararlı UUID; `movie`, `series`, `anime`, `manga`, `manhwa` ve `manhua` birinci sınıf kategorilerdir. Yerel ve özgün başlıklar, alternatif yazımlar, köken, dil, tarih kesinliği, biçim, yaş sınıfı ve uyarlama ilişkileri. Anime filmi gibi örneklerde eser kategorisi ve takip biçimi ayrılır. |
| `provider_items`, `media_sources` | `(provider, namespace, external_id)` benzersiz. Alan kaynağı, `fetched_at`, `last_checked_at`, `policy_version`, `expires_at`, içerik hash’i ve eşleme güveni. IMDb `tt...` ayrı ad alanında. Ham payload varsayılan olarak bellekte normalize edilir. |
| `media_seasons`, `media_units` | Sezon, bölüm, özel bölüm, chapter ve cilt. Sağlayıcı birim kimliği, okunabilir etiket, sıralama anahtarı ve süre ayrı alanlar. Kesirli chapter için kesin sayısal sıralama veya kaynak sıra anahtarı. Toplam bilinmiyorsa `null`. |
| `user_media`, `user_unit_progress`, `tracking_events` | Kullanıcı–eser benzersizliği, durum, `0..100` veya `null` kullanıcı puanı, özel not, görünürlük ve revision. Tekrar için `run_id`. Tamamlama ve geri alma olayları. `action_id` kullanıcı başına benzersiz ve mutasyon transaction içinde. |
| `profiles`, `user_preferences`, `profile_highlights`, `user_stats` | UID ve handle, avatar, bio, görünürlük, sıralı vitrin ve türe göre hesaplanmış sayaç. Kullanıcı tercihleri ve public profil farklı erişim kurallarıyla okunur. |
| `catalog_search`, `discovery_shelves`, `provider_policy`, `provider_checkpoints`, `merge_candidates` | Arama ve keşif izdüşümü, kaynak kuralları, cursor’lar, yenileme işleri ve eşleşme inceleme kuyruğu. |

Elle eklenen eser sahibine özel kapsamlanır. Kaynaktan geri çekilen içerikte kaynak alanları temizlenir. İzinli iç referans ve kullanıcının kendi ilerlemesi bir tombstone ile korunur. Hesap silme kişisel veri, avatar, dış hesap bağlantıları, kamuya açık izdüşüm, istatistik ve cihaz kopyalarını kapsar. Yedeklerin saklama süresi tanımlanır ve restore sonrası silme ile kaynak temizliği tekrar uygulanır.

## Katalog sözleşmesi ve eşleme

- Sağlayıcı portları `search`, `getDetails`, `getDiscoverPage`, `getChanges` ve desteklenirse `importUserList`. Sağlayıcıdan gelen DTO → doğrulama → normalize aday → alan politikası → canonical model. Desteklenmeyen operasyonlar tipli hata üretir. Anahtarlar ve istek yetkileri sunucu tarafında kalır.
- `GET /v1/home`, `GET /v1/discover`, `GET /v1/search`, `GET /v1/media/{id}` filtre, locale, region, max page size, güvenli arama ve çıktı şemasını doğrular. Liste yanıtında `items`, `nextCursor`, `freshness` ve gerektiğinde `partial` bulunur. Opaque cursor filtre, kaynak, sıralama ve snapshot sürümüne bağlıdır.
- İzinli indeks sorgusu tam kimlik ve başlık, önek, PostgreSQL FTS ve `pg_trgm` benzerlik sırasını kullanır. UUID kararlı eşitlik sonlandırıcısıdır. Türkçe `I/İ/ı/i`, diakritik, Latin olmayan özgün başlık ve içerik dili test edilir. `EXPLAIN ANALYZE` ve yük profiliyle ayrı arama motoru ihtiyacı değerlendirilir. [PostgreSQL tam metin araması](https://www.postgresql.org/docs/current/textsearch.html) · [pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html)
- Yerel sonuç azsa ve canlı erişim izni, kategori ve kota uygunsa, ilk sürümde sorgu en fazla bir sağlayıcıya gider. Kalan süre ve sorgu başına çağrı bütçesi üst sınırdır. Sağlayıcı sonuçları saklama izni varsa indekse girer. Salt canlı sonuç takip için izinli canonical referansa sahip olmalıdır. Referans çözülemezse kullanıcı başlık ve ilerlemesini elle ekleyebilir.
- Eşleme önce izinli doğrulanmış dış ID veya mevcut eşleme üzerinden yapılır. Ad, biçim, yıl ve köken benzerliği aday üretir. Remake, farklı uyarlama, aynı adlı eser, sezon ve film/TV id çakışması inceleme senaryolarıdır. Birleşme sonrası eski iç ID alias olur, kullanıcı ilerlemesi korunur ve karar geri alınabilir.
- Sağlayıcı puanı kaynak, ölçek ve varsa oy sayısıyla gösterilir. Kullanıcı puanı kendi ölçeğindedir. Popülerlik/puan/trend raflarında sıralama ölçütü, zaman penceresi, kaynak ve bölge belirgindir. IMDb dış bağlantısı ile lisanslı IMDb puanı ayrı yeteneklerdir.
- Bölüm puan tablosu kaynağı her bölümün `sourceRating.provider` alanından alır; eser kimliğindeki dış bağlantı puan kaynağı sayılmaz. Kaynak ve 10 üzerinden gösterim tabloda, bölümün kaynağı ile oy sayısı seçim ayrıntısında görünür. Bölüm ortalaması yalnız puanlı bölümlerin aritmetik ortalamasıdır; eser genel puanı değildir. Farklı kaynaklar ve farklı tarihlerde alınan görseller aynı değerleri vermek zorunda değildir.

## İndeksleme, cache ve kota

IMDb bölüm puanları, katalog sağlayıcısından ayrı bir puan kaynağıdır. `OMDB_API_KEY` tanımlıyken `handleCatalogRequest`, izinli TMDB dizi detayını metadata akışı ve önbelleği tamamlandıktan sonra `OmdbEpisodeRatings` ile zenginleştirir. Katalog kimliği, TMDB sezon/bölüm kimlikleri ve kullanıcı ilerlemesi değişmez. IMDb puanları kalıcı katalog indeksine girmez; istemci yanıtı `no-store` döner. IMDb alınamazsa veya bölüm eşleşmezse mevcut TMDB puanı korunur; IMDb'nin `N/A` puanı `null` kalır. `episodeRatings` IMDb erişiminin durumunu, aracıyı ve alınma zamanını taşır. Tablo ve bölüm ayrıntıları gerçek `sourceRating.provider` değerini gösterir; genel eser puanı mevcut katalog kaynağında kalır.

`PostgresCatalogCache`, `catalog_response_cache` tablosunda izinli detay yanıtlarını en fazla 24 saat, OMDb sezon puanlarını 1 saat ve başarısız sezon sonuçlarını 60 saniye tutar. Süre kaynak başlığı ve güncel sağlayıcı politikasıyla sınırlanır. Detay anahtarı eser, dil, bölge, güvenli mod ve başlık tercihini; sezon anahtarı IMDb kimliği, sezon ve politika sürümünü kapsar. Edge süreci yeniden başladığında da aynı içerik dış API'den tekrar alınmaz. `service_role` dışındaki roller tabloya ve okuma/yazma RPC'lerine erişemez. Kaynak kapatma, politika değişimi ve tombstone kayıtları geçersiz kılar; süresi dolmuş kayıtlar sunulmaz. Daha eski yanıtın yeni kaydı ezmesi SQL düzeyinde engellenir. Veritabanı hatası canlı sorguya düşer; `no-store` sağlayıcıları kalıcı cache'e yazılmaz. Aynı süreçte eşzamanlı istekler birleşir; farklı soğuk Edge süreçleri ilk yüklemede paralel dış istek gönderebilir.

Oyuncu detayı `/people/[provider]/[id]` rotası, `usePersonDetails` ve katalog repository'sinin `getPersonDetails` sözleşmesi üzerinden açılır. `GET /v1/people/{provider}/{id}` TMDB/Kitsu kişi kimliğini, dil/bölge ve sayfayı doğrular; kaynak anahtarı sunucuda kalır. TMDB kişi detayı ve birleşik oyunculuk kredileri, Kitsu kişi detayı ve sayfalı seslendirme kredileri normalize edilir. Aynı eserin farklı rolleri tek kartta birleşir. Sağlayıcı kapanması ve `core`/`titles`/`credits` izinleri kontrol edilir; biyografi `overview`, fotoğraflar `artwork`, yapım alanları mevcut alan politikalarına bağlıdır. Kişi yanıtları her zaman `no-store`; kişi ve filmografi için yeni DB/SQLite tablosu yoktur. Query verisi yalnız etkin ekran ömründe kalır, fotoğraflar diskte önbelleğe alınmaz. Eksik filmografi `partial`, devam sayfası `nextPage` ile bildirilir; isim benzerliğiyle başka sağlayıcının oyuncusuna geçilmez.

1. Cron ilk olarak izinli popüler ve keşfet dilimlerini iş kuyruğuna alır. İş anahtarı sağlayıcı, operasyon, dil, bölge, sayfa veya cursor içerir. Her işte timeout, maksimum paralellik ve politika kontrolü yapılır.
2. Değişiklik uçlarında örtüşen cursor penceresi, checksum ve idempotent upsert kullanılır. Veri yazımı ile checkpoint aynı transaction’da ilerler. Kalıcı hata dead-letter kuyruğuna düşer. Geçici hata sınırlı üstel bekleme ve jitter ile yeniden denenir. `429` ve `Retry-After` kaynağa göre uygulanır.
3. TMDB için ilk seed popüler ve keşfet uçlarıdır. İzin verildiğinde değişen kimliklerden sıcak kayıtlar güncellenir. Günlük ID export’u ancak ihtiyaç ve sözleşme kapsamı doğrulandığında etkinleşir. Eski cursor pencereyi aşarsa kontrollü yeniden doğrulama başlar. [TMDB değişiklik takibi](https://developer.themoviedb.org/docs/tracking-content-changes) · [TMDB kota notları](https://developer.themoviedb.org/docs/rate-limiting)
4. Ortak cache anahtarı `provider + endpoint + locale + region + params + safeMode + policyVersion`. Kişisel yanıtlar kullanıcı kapsamındadır. İzinli alanlar için önerilen ilk tazelik hedefleri trend 15 dk, raf 1 saat, detay 24 saat ve boş sonuç 60 sn. Sözleşme, başlıklar ve mutlak geçerlilik daha kısa sınır koyabilir. `stale-while-revalidate` yalnız izinli ve süresi dolmamış içerikte kullanılır. `no-store` verisi etkin görüntüleme için geçici bellekte kalır. Yeniden kullanılabilir Query cache, CDN, görsel cache ve SQLite bu veriyi saklamaz.
5. `live` geçici istek ve gösterim, `cache` izinli geçici saklama, `index` alan düzeyinde arama ve yenileme takibidir. Kaynak kapanırsa yeni istekler durdurulur. Arama, raf, CDN, cihaz cache’i ve kopyalanmış görsel, politika sürümü ve silme işleri ile temizlenir.
6. Paylaşılan limit belirleyici, tek uçuş birleştirme ve circuit breaker kaynağı korur. Canlı sorgu bütçesi ile arka plan yenileme bütçesi ayrılır. Sağlayıcı çağrıları, cache hit, partial, stale, kuyruk yaşı, dead-letter ve temizleme gecikmesi ölçülür.

Örnek kapasite hesabı bir varsayımdır. Günde 10.000 katalog isteğinin %80’i cache’ten, kalan 2.000 isteğin %75’i yerel indeksten karşılanırsa, istek başına en fazla bir çağrıyla 500 canlı sağlayıcı çağrısı oluşur. Buna cron, sayfalama ve sınırlı yeniden denemeler eklenir. Her kaynak için günlük ve anlık bütçe, veritabanı/indeks büyümesi, depolama ve görsel veri transferi ayrı izlenir. Bütçe aşılırken önce düşük öncelikli yenileme ve fallback azaltılır.

## Oturum ve yerel senkronizasyon

- Supabase email/parola, doğrulama, parola sıfırlama, çıkış ve yeniden kimlik doğrulama. Zustand `booting`, `guest`, `authenticated`, `reauthRequired` UI durumunu taşır. AppState değişiminde auth refresh yaşam döngüsü yönetilir. Callback rotaları izinli dönüş adresine ve işlem türüne bağlanır. [Supabase React Native Auth](https://supabase.com/docs/guides/auth/quickstarts/react-native)
- İleri aşamada Supabase hesabına sosyal OAuth veya katalog sağlayıcısı hesabı bağlanabilir. Katalog bağlantısı ayrı izin ve kapsam ister. Sağlayıcının desteklediği tarayıcı tabanlı akışta dönüş adresi ve `state` doğrulanır, destekleniyorsa PKCE kullanılır. Sağlayıcı tokenları sunucuda kullanıcı kapsamlı ve şifreli saklanır. Hesap bağlantısını kaldırma gelecekteki eşitlemeyi durdurur ve bağlantı materyalini temizler.
- Beni Hatırla açıkken oturum güvenli native storage adaptöründe kalır. Kapalıyken adaptör bellek modundadır ve önceki disk oturumu temizlenir. Parola kaydedilmez. Cihaz restart, işleme son verme, SecureStore değer boyutu ve uninstall davranışı fiziksel cihazda sınanır. Gerekirse anahtarı SecureStore’da tutan doğrulanmış şifreli depo kullanılır. Kilitli/okunamayan storage yeniden giriş durumu üretir. [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/)
- Misafir kimliği ve liste cihaz SQLite’ında çalışır. Girişte kayıt, eşleşme ve çakışma önizlemesi sunulur. Boş hesap alanları tamamlanır, tamamlanan tekil birimler birleştirilir. Puan, durum, not ve çelişen düzeltmeler kullanıcı seçimine bırakılır. Aynı eserin olay geçmişi olmayan iki ilerleme özeti birleştirilirken aynı birim toplam süreye bir kez girer.
- Guest merge RPC oturum UID’si, batch kimliği, boyut ve revision doğrular. Mutasyon atomik ve tekrar çalıştırılabilir. Onay gelene kadar yerel misafir verisi korunur. Vazgeçme, bağlantı kopması ve başka hesaba geçme senaryoları veri kapsamını değiştirmez.
- Hesap takibi outbox olayı ile SQLite snapshot değişikliğini yerel transaction’da yazar. Uzak RPC çağıranın UID’sini ve eylem içeriğini doğrular. Kabul edilmiş aynı `action_id` ve içerik yeni bir revision üretmeden önceki sonucu döndürür. Aynı kimliğin farklı içerikle tekrarında hata verilir. Yeni mutasyonda beklenen revision ve hedef birim doğrulanır. Sunucu onayı ile yerel revision, snapshot ve kuyruk atomik güncellenir. Aynı tur ve birimin eş tamamlaması tek katkıdır. Bağımsız ilerlemeler birleştirilebilir, aynı alandaki farklı yazılar güncel durum ve kullanıcı seçimiyle çözülür.
- Çıkışta eski hesaba ait Query, store, istek ve medya cache kapsamı temizlenir. Bekleyen outbox varsa kullanıcıya görünür ve mevcut hesap alanında kalır. Yeni hesap, ağ isteği ve yerel veriyle farklı scope altında başlar.
- RLS kişisel satır ve Storage yazımlarını `auth.uid()` ile sınırlar. Katalog yazma yetkisi worker rolündedir. Herkese açık uçlar izinli sütunlu modele ve istek limitine sahiptir. İstemci publishable key kullanır. Service-role, dış kaynak anahtarları ve özel tokenlar sunucuda tutulur. Log’lar kişisel bilgi, token, özel not ve tam arama metni içermez. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Profil ve istatistik akışı

- İlk sürümde profil gizli veya herkese açıktır. Normalleştirilmiş handle için benzersiz DB kısıtı ve ayrılmış adlar kullanılır. Yeniden adlandırmada eski adres başka hesaba atanmaz. Gizlilik değişikliği, silme ve yeniden adlandırma sunucuda onaylandığında eski adres anonim istekleri karşılamayı bırakır.
- `https://<domain>/u/<handle>` Expo Router derin bağlantısıdır. Alan adı, AASA ve `assetlinks.json` ile gerçek uygulama kimliği üzerinden doğrulanır. Uygulama kurulu değilse minimal HTTPS profil fallback’i çalışır. Kullanıcıya ait seçilen alan, atıf ve erişilebilir metin mobil ile uyumludur. [Expo linking](https://docs.expo.dev/linking/overview/) · [Android App Links](https://docs.expo.dev/linking/android-app-links/) · [iOS Universal Links](https://docs.expo.dev/linking/ios-universal-links/)
- Public read model kullanıcı seçimiyle açılan ad, avatar, izinli vitrin ve toplu sayaçlardan oluşur. Özel not, email, UID ve ham aktivite kişisel modelde kalır. Web ve uygulama aynı sunucu kuralını kullanır. Profil ve avatar erişimi güncel görünürlüğe bağlıdır. Açık profil cevabı `no-store` ve web görünümü `noindex` kullanır.
- İzleme toplamı kullanıcının işaretlediği birimlerin metadatasındaki izinli süreyi toplar. Film ilgili turda bir kez, dizi/anime için her benzersiz bölüm kendi süresiyle sayılır. İzinli ortalama süre varsa tahmin olarak işaretlenir. Süresi bilinmeyen olay kapsam oranında görünür. Tekrar izleme `run_id` ile artar ve geri alma aynı katkıyı tersine çevirir. Manga/manhwa için chapter sayısı ayrı hesaplanır.
- İlk sürümde tek toplam ve temel sayaçlar olaylardan hesaplanır. Hesaplama ayrı bir izdüşüme taşınırsa aynı revision veya işlem sınırı ile korunur ve kaynak olaylardan yeniden üretilebilir. Olaylar UTC saklanır. Hesaplamanın kabul örnekleri [plan.md](plan.md#istatistik-sözleşmesi) içinde.

## Tier listesi mimarisi

Bu bölüm [ürün kapsamındaki](plan.md#tier-listeleri-ve-şablonlar) Expo, SQLite, Supabase ve HTTPS işlerini tanımlar. Yerel düzenleme ve senkron kullanılabilir olduğunda, paylaşım ayrı sunucu bayrağıyla devreye alınır.

### Rotalar ve katmanlar

| Rota veya modül | Sorumluluk |
| --- | --- |
| `src/app/tier-lists/` altında `index.tsx`, `new.tsx`, `[id]/index.tsx`, `[id]/edit.tsx` | Sahip listesi, oluşturma, ayrıntı ve düzenleme. İlgili Stack ekranları kök layout’a eklenir. `id` yerel ve uzak kayıtta aynı UUID’dir. |
| `src/app/tier-templates/[id]/edit.tsx` | Sahip şablon editörü. Şablon oluşturma, listeden üretme ve önizleme feature işlevleridir. |
| `src/app/t/[shareId].tsx`, `src/app/templates/[shareId].tsx` | Paylaşılan liste ve şablonun salt okunur girişleri. Tekil UUID parametreleri doğrulanır. Şablon için auth dönüş listesi yalnız doğrulanmış iç rotayı kabul eder ve dönüşte erişimi yeniden kontrol eder. |
| `src/features/tier-lists/` | Zod şemaları, saf pano komutları, yerel ve uzak repository, senkron, editör, seçim ve paylaşım hook’ları. `index.ts` rota ve diğer feature’ların kullandığı arayüzü açar. |
| Katalog, kitaplık ve profil | `useCatalogSearch` ve `LibraryRepository` eser seçiminde kullanılır. Eser ayrıntısındaki ekleme aynı pano komutunu çağırır. Profilde gösterim seçilen yayımlara bağlanır. |
| `supabase/functions/public-tiers/` | Alan adı yönlendirmesi üzerinden mobil JSON ve erişilebilir HTML. Mevcut HTTPS/`.well-known` altyapısı ortak kullanılır. |

Rotalar doğrulama, gezinme ve ekran kompozisyonundan sorumludur. Ekranlar feature hook’larını, hook’lar repository’leri çağırır. SQLite yerel pano ve kuyruğun sahibidir. TanStack Query uzak sahip verisi ve ekran ömrüyle sınırlı public okuma için kullanılır. Tutamaç konumu Reanimated shared value, aktif form React ekran durumu olarak tutulur. Zustand’a pano, sıra ve bekleyen değişiklik yazılmaz.

Öğe seçici katalog ve **Kitaplığımdan** görünümleri sunar. Katalog tarafı yaklaşık 300 ms debounce, kategori, normalleştirilmiş sorgu, cursor, içerik dili, bölge ve `AbortSignal` sözleşmesini kullanır. Filtre değişimi ve sheet kapanması bekleyen isteği iptal eder. Kimlik bazlı seçim sayfalama ve filtre değişiminde korunur. `429`, kısmi sonuç ve çevrimdışı durumlarda kitaplık ile cihazda mevcut, saklama izni süren sonuçlar kullanılabilir. Seçim işlemi idempotent toplu ekleme komutudur ve sonuç eklenen, zaten olan ve artık eklenemeyen öğeleri gösterir.

### Pano, kimlik ve doğrulama

| Alan | Başlangıç kuralı |
| --- | --- |
| Pano ve renk | `kind=list\|template`, `visibility=private\|public`. Liste ve şablon adı 1–80, açıklama en çok 500, katman adı 1–24 Unicode kod noktası. NFC, baştaki ve sondaki boşlukların temizlenmesi ve kontrol karakteri doğrulaması TS ile SQL test fixture’larında eşlenir. Aynı isimli katmanlara izin verilir. `colorKey` açık/koyu ve yüksek kontrast karşılığı olan sınırlı tema anahtarıdır. |
| Sınırlar | Pano başına 1–20 katman, 0–150 eser. Kullanıcı başına 50 etkin liste ve 20 etkin şablon. Yazma gövdesi en çok 64 KiB. Başlangıç limitleri cihaz ve staging ölçümlerinde yeniden değerlendirilir. |
| Kimlik | Pano, katman, yerleştirme ve işlem için ayrı istemci UUID’leri. Paylaşım için bağımsız, sunucuda üretilen rastgele `shareId`. Kart React anahtarı `itemId`; eser tekrar kontrolü canonical `mediaId` üzerinden. Aynı eser farklı listelerde bulunabilir. |
| Sıralama | Katman sırası ve her grubun (katman veya havuz) eser sırası 0 tabanlı, boşluksuz tam sayılar. Öğe komutu hedef grubu ve `beforeItemId`, katman komutu `beforeTierId` taşır. `null` sona ekler. Hedef kimlik bulunamazsa komut iptal edilir ve pano yenilenir. Aynı grup içinde kaynak öğe çıkarıldıktan sonra hedef belirlenir. |
| Şablon | Bütün başlangıç öğelerinin `tierId=null` olması gerekir. Listeden şablon üretilirken katmanların UUID’leri yenilenir, seçilen uygun eserler havuza taşınır. Şablon kullanımında yeni pano, katman ve yerleştirme UUID’leri üretilir. Kaynağa kalıcı kişisel referans tutulmaz. |
| Katalog ve elle kayıt | Sunucu `public.media.id` kullanır ve canonical eşlemenin güncel hedefini doğrular. Kurgusal katalog kimlikleri yerel test/prototip moduyla sınırlıdır. Kitaplıktaki manuel referans SQLite’ta mevcut scope’a, hesap senkronunda `media.is_manual` ve `owner_user_id` ile aynı hesaba bağlanır. |

Pano aşağıdaki yerel komutlardan üretilir. `create`, `renameBoard`, `setDescription`, `addTier`, `renameTier`, `setTierColor`, `moveTier`, `removeTier`, `addItems`, `moveItem`, `removeItem`, `duplicate` ve `delete`. Yayımlama/gizliye alma ayrı sunucu işlemleridir. Her komut mevcut belgeyi doğrulayıp tek yeni belge üretir. Grup sırası değiştiğinde etkilenen gruplar yeniden numaralanır. Son katman silinemez. Son geri alma işlemi pano değişikliği olarak kaydedilir ve araya başka düzenleme girdiyse uygulanmaz. Canonical birleştirme sonucu çakışan eserlerde en üst sıralı ilk yerleşim korunur, havuz sıralı katmanlardan sonra değerlendirilir. Sunucudan gelen canonical düzeltme editörde ve senkron durumunda gösterilir.

### Sürükle-bırak ve erişilebilirlik

1. Expo kökündeki `GestureHandlerRootView`, mevcut `react-native-gesture-handler` 2.x, Reanimated 4.x ve Worklets kullanılır. `Gesture.Pan` ve `activateAfterLongPress` ile kart ve katman tutamaçları kendi hareketini başlatır. Kart hareketinde panonun tek dikey scroller’ı ölçü ve koordinat kaynağıdır. Parmak önceden hareket ederse normal kaydırma akışı çalışır. İlk prototipte katman içi kartlar satıra sarılır ve boş katmanlar görünür bırakma hedefi taşır. [Gesture Handler Pan](https://docs.swmansion.com/react-native-gesture-handler/docs/legacy-gestures/pan-gesture/)
2. Tutulduğunda üst katmandaki kart kopyası parmağı takip eder. Ekran koordinatları `absoluteX/Y`, scroller orijini ve anlık offset üzerinden içerik koordinatlarına çevrilir. Satır ve kart dikdörtgenleri layout’tan alınır. Görünür bölgede katman ve kart merkeziyle ekleme noktası bulunur. Boş grup sona ekler. Üst ve alt kenarda hız mesafeyle artar ve Reanimated UI iş parçacığında kaydırma sınırlarına sıkıştırılır. Aday yerleşim değiştiğinde gösterge güncellenir. [Reanimated scrollTo](https://docs.swmansion.com/react-native-reanimated/docs/scroll/scrollTo/)
3. Hareket boyunca React state, SQLite ve ağ güncellenmez. Geçerli bırakmada UI iş parçacığından JS’ye bir komut geçer. Komut aktif scope, pano kimliği ve drag başlangıcındaki yerel düzenleme sayacıyla yeniden doğrulanır. İptal, aynı konum, dışarı bırakma, arka plana geçme, layout değişimi veya hesap değişimi overlay’i temizler ve yazı oluşturmaz. Kaydetme hatasında son commit edilen sıra korunur ve yeniden deneme sunulur.
4. Kart menüsünde **Katmana taşı**, **Bir sıra önce**, **Bir sıra sonra**, **Sıralanmayanlara al** ve **Kaldır** eylemleri vardır. Katman menüsü yukarı/aşağı taşır. VoiceOver/TalkBack eylemden sonra odağı taşınan karta döndürür ve grup adı ile sıra bilgisini okur. Klavye ve ekran okuyucu aynı komutları kullanır. Reduce Motion animasyon ve haptikleri kapatır. Tema token’ları odak, bırakma hedefi, renk ve büyük metin davranışını kapsar. Renk yanında ad ve sıra görünür kalır.
5. Önce 20 katman ve 150 öğe ile sınırda ölçüm alınır. Tek dikey scroller gerekirse katman bazında sanallaştırılır. Yerleşim yalnız ölçülmüş bölgede hesaplanır; otomatik kaydırma hedefi görünür kıldığında yeni ölçü kullanılır. İzinli küçük poster varyantı ve başlık yedeği kullanılır. Memoization yalnız ölçülen maliyet için eklenir. TR/EN `tierLists` namespace’i, Edge çevirileri, çoğullar ve erişilebilirlik dizeleri CI’da doğrulanır.

### Postgres şeması ve erişim

| Tablo | Kolonlar ve kısıtlar |
| --- | --- |
| `tier_boards` | `id`, `owner_id → auth.users` (`ON DELETE CASCADE`), `kind`, `title`, `description`, `revision`, `draft_revision`, `created_at`, `updated_at`, `deleted_at`. Silinmiş satır kimlik ve revizyon mezar taşı olarak kalır, metin ve çocuklar temizlenir. Etkin sahip listesi indeksi `(owner_id, kind, updated_at DESC, id) WHERE deleted_at IS NULL`. |
| `tier_rows` | `(board_id, id)` PK, `board_id → tier_boards` (`CASCADE`), `label`, `color_key`, `position`. `(board_id, position)` benzersiz. |
| `tier_items` | `(board_id, id)` PK, `board_id → tier_boards` (`CASCADE`), nullable `tier_id` ve kompozit FK `(board_id, tier_id) → tier_rows`, `position`, `media_id → media` (`ON DELETE SET NULL`). `(board_id, media_id)` benzersiz; havuz ve katman sıraları ayrı kısmi benzersiz indekslerle korunur. `media_id` ters indeksi kaldırma ve kaynak temizliğini destekler. Kalıcı silinen eserde öğe, başlık/görsel içermeyen yer tutucuya dönüşür. Nullable referansı olan mevcut yer tutucu yalnız aynı pano ve öğe kimliğiyle korunabilir. |
| `tier_publications` | `board_id` PK ve FK, `share_id` benzersiz, `version`, `draft_revision`, `published_at`, `snapshot jsonb`. Snapshot sadece yayımlanmış ad/açıklama, katman etiketi/renk/sıra ve kullanılmasına izin verilen medya referanslarından oluşur. Yayımlanmış satırın varlığı sunucudaki `public` durumu verir. Kaynak temizleme işinin snapshot içinde kimliğe göre araması indekslenir. |
| `tier_mutation_receipts` | `(owner_id, operation_id)` PK, `board_id`, canonical istek hash’i, işlem tipi, uygulanan revizyon ve zaman. Metin, yayımlanan belge ve erişim URL’si saklanmaz. Hesap silinmesiyle temizlenir. |
| `tier_profile_pins` | `(owner_id, board_id)` PK, `position`, sahip ve pano FK’leri. Sahip başına üç benzersiz sıra. Sahiplik ve profil yetkisi aynı sunucu işlemiyle doğrulanır. |
| `tier_reports`, `tier_author_blocks`, `tier_moderation` | Bildirim `board_id`, yayın sürümü, neden kodu ve durum taşır. Engelleme eşsiz `(blocker_id, blocked_id)` ilişkisidir. Pano düzeyinde moderasyon durumu, karar zamanı ve denetim kaydı ayrı tutulur. Bildirim içerik metnini kopyalamaz. |

JSON ve DB doğrulaması katman ve eser limitleri, aynı pano ilişkisi, eser sahipliği, kesintisiz sıralar, tür, silinmiş pano ve metin kurallarını kapsar. Üst satırı kilitleyen snapshot mutasyonunda çocuklar transaction içinde yeniden yazılır. Son durum kısıtları commit öncesinde kontrol edilir. Silinen pano UUID’si yeniden oluşturulamaz. Hesap başına kota veya sıralı mutasyon gerektiren işlemler ortak sahip kilidini alır. İşlemler sahip kilidi → pano kilidi sırasını takip eder. Başka kullanıcının şablonundan kopyalamada hedef sahip kilidinden sonra kaynak pano kilitlenir. Kaynak görünürlüğü, engel durumu ve sürümü kilit sonrasında tekrar doğrulanır. `draft_revision` içerik kaydıyla ilerler. Yayımlanmamış değişiklik durumu bu değer ile yayındaki `draft_revision` ve sıradaki yerel komutlardan hesaplanır.

Bütün tablolarda RLS etkinleşir. Anonim rol tablolara erişemez. Kimliği doğrulanmış rol için pano, katman ve öğe okumaları `auth.uid()`, aktif hesap ve etkin pano ile sınırlandırılır. Yayım, makbuz ve moderasyon tabloları yetkili işlevler üzerinden okunur. İstemci rollerinin doğrudan yazma yetkileri kaldırılır. Yazma RPC’leri her çağrıda `auth.uid()`, `is_active_account`, sahiplik ve işlemin izinlerini doğrular. Ayrıcalıklı işlevler dar yetkili, API’ye açılmayan şemada ve `SET search_path = ''` ile çalışır. API’ye açık girişler gerekli rol için `EXECUTE` alır ve yalnız doğrulanmış kullanımı geçirir. Servis rolü public projeksiyon, moderasyon ve hesap yaşam döngüsü işlemleri için Edge’de kalır. `src/lib/supabase/database.types.ts` migration’dan üretilir ve CI drift kontrolünden geçer. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Veritabanı işlevleri ve yetkiler](https://supabase.com/docs/guides/database/functions)

### RPC ve paylaşım sözleşmesi

İstek ve yanıtlar `schemaVersion: 1` taşır. İstemciye gelen SQL JSON, Edge yanıtı ve SQLite JSON `unknown` olarak başlar ve Zod ile doğrulanır. Sahip yazılarına `operationId`, güncellemelerde `expectedRevision` eklenir. Aktif hesap ve sahiplik belirlenmeden işlem makbuzu okunmaz. Aynı kimlik ve canonical içerik önceki işlem sonucunu tekrar uygulatmaz. Farklı içerikle aynı kimlik `IDEMPOTENCY_MISMATCH` verir. Başarı makbuzu uygulanan revizyonu tanımlar. Görünürlük ve bağlantı gibi güncel alanlar yetkili sahip okumasından alınır.

| Giriş | Veri ve davranış |
| --- | --- |
| `get_tier_board_manifest`, `get_tier_board` | Manifest sahibin etkin pano kimliği, türü, revizyonu ve yayın durumunu tek sorgu anında verir. Ayrıntı tek revizyona ait belge ve doğrulanmış yayın özetini (`shareId`, yayın sürümü ve yayımlanmış taslak revizyonu) verir. Tam manifest en fazla 70 kayıttır, istemci yalnız değişen ayrıntıları çeker. |
| `save_tier_board` | Belge `kind`, `title`, `description`, sıralı `tiers` ve `items` taşır. Öğe `id`, `mediaId`, nullable `tierId`, `position` içerir. Yeni kayıt `expectedRevision=0` ile gizli açılır. Güncelleme yetkili revizyonu bir artırır. Kaynak adı, kapak, puan ve kullanıcı bilgisi gövdeden kabul edilmez. |
| `preview_tier_publication`, `publish_tier_board` | Sunucu kaydedilmiş taslaktan gösterilecek belgeyi, uyarıları ve önizleme parmak izini hesaplar. Yayım aynı pano revizyonu ve hesaplanmış önizlemeyi yeniden doğrular. İlk yayım `shareId` üretir. Açık kayıt yeniden yayımlandığında aynı bağlantının `version` değeri ilerler. Pano revizyonu da artırılır. Özel öğeler her iki türde elenir. Listenin sıralanmamış öğeleri yayına girmez ve en az bir uygun sıralı eser gerekir. Şablon, izinli başlangıç havuzuyla veya yalnız katman tanımlarıyla yayımlanabilir. |
| `unpublish_tier_board`, `delete_tier_board` | Gizliye alma `expectedShareId` ile açık yayının kimliğini doğrular, yayını atomik siler ve pano revizyonunu artırır. Silme `expectedRevision` ile pano, çocuklar ve yayın üzerinde atomik çalışır ve revizyon mezar taşını bırakır. Public silme çevrimiçi onay ister. Yeniden yayımlanan kayıt için yeni UUID oluşturulur. |
| `clone_public_tier_template` | `shareId`, `copyVersion`, yeni pano UUID’si ve `operationId` alır. Sunucu `copyVersion`ı yayım sürümü ve sıralı, kopyalanabilir referanslardan üretir. Erişim ve kaynak uygunluğu değiştiyse yeni önizleme ister. Sunucu kopyayı aynı işlemde hedef hesaba gizli liste olarak yazar. Tekrar, daha önce oluşturulmuş aynı pano kimliğine döner. |
| `import_guest_tier_boards` | Onaylanan yerel belgeler pano bazında idempotent olarak özel kopyaya çevrilir. Kapsamlar arasında manuel referans aktarımı için kitaplık aktarımının doğrulanmış kimlik eşlemesi kullanılır. Eksik eşleşme aktarım önizlemesinde gösterilir ve ilgili pano cihazda kalır. |
| `GET /t/<shareId>`, `GET /templates/<shareId>` | HTTPS tarayıcıda HTML döndürür. Mobil JSON için `GET /v1/public-tier-lists/<shareId>` ve `GET /v1/public-tier-templates/<shareId>` kullanılır. Her iki yüzey aynı sunucu projeksiyonunu kullanır. |

Sahip hataları `INVALID_INPUT`, `LIMIT_REACHED`, `INELIGIBLE_MEDIA`, `REVISION_CONFLICT`, `PREVIEW_CHANGED`, `AUTH_REQUIRED`, `NOT_FOUND`, `IDEMPOTENCY_MISMATCH` ve `UNAVAILABLE` olarak tiplenir. Public okumada yanlış türde, engellenmiş, gizli, silinmiş veya bulunamayan UUID aynı genel `404` döndürür. `429` yanıtı `Retry-After` taşır. Zaman aşımı ve `5xx` tipli geçici hata olur. `409` sahip çatışması veya önizleme değişiminde güncel yetkili durumu yeniden okumayı gerektirir. HTTP olmayan RPC’ler eşdeğer tipli sonuç verir. Kullanıcı metni i18n anahtarından üretilir.

### SQLite, çevrimdışı düzenleme ve senkron

- Mevcut `mangux.db` sürümüne ek migration yapılır. `local_tier_boards(scope_id, board_id, draft_json, server_snapshot_json, server_revision, local_revision, updated_at, sync_status)` ve `local_tier_outbox(scope_id, operation_id, board_id, sequence, expected_revision, payload_json, state, attempt_count, next_attempt_at)` kullanılır. Pano sorgusu `(scope_id, updated_at)`, kuyruk `(scope_id, state, next_attempt_at, sequence)` üzerinden indekslenir. Yayım durumu ve varsa `shareId` yalnız doğrulanmış sunucu snapshot’ında tutulur. Offline silme yerel mezar taşı ve silme olayı oluşturur. Expo Web önizleme, mevcut bellek içi sürücünün oturum kapsamını kullanır.
- Yerel komut, SQLite belge ve hesap kuyruğunu aynı transaction’da yazar. Misafir için yalnız yerel belge yazılır. Kök layout aynı SQLite sürücüsünü ve migration başlangıcını repository’lere verir. Native sürücünün mevcut `withTransactionAsync` sözleşmesi eşzamanlı dış sorguları kendiliğinden ayırmaz. Kitaplık ve tier liste işlemleri aynı sürücüden geçtiğinde transaction sınırı ortak sürücü kapısında ayrıştırılır. Tek durumlu native bağlantıda bütün dış erişimler seri geçer ve transaction içi sorgular kapsama bağlı executor ile çalışır. Yabancı anahtar denetimi etkin kalır. Başlatma, rollback ve iki repository arasında eşzamanlılık fiziksel SQLite’ta sınanır. [Expo SDK 55 SQLite](https://docs.expo.dev/versions/v55.0.0/sdk/sqlite/)
- Kuyruk pano başına sırayla işlenir. Sunucuya gönderilmemiş son belge kompakt edilebilir. İlk gönderimden sonra işlem kimliği, gövde ve beklenen revizyon sabit kalır. Uçuş sırasında yapılan düzenlemeler ayrı sıraya yazılır. Başarı alındığında uzak snapshot, revizyon ve bekleyen sıranın tabanı SQLite’ta birlikte güncellenir. Uzak normalizasyon daha yeni yerel taslağı ezmez. Reddedilen doğrulamada editör girdisi kalır ve sorunlu seçim düzeltilir. Ağ kesintisi, kayıp yanıt ve yeniden açılış aynı işlemle devam eder. `429`, `Retry-After` veya jitter’lı artan bekleme ile yönetilir. Oturum reddi yeniden giriş bekler.
- Senkron uygulama öne gelince, ağ geri gelince, hesap açılışında ve sahibi yenileyince aynı hesap kapsamında çalışır. Manifest ve değişen ayrıntılar tamamlanınca kapsam, yerel nesil ve belge revizyonu yeniden doğrulanır. Ayrıntı revizyonu manifestten farklıysa yeniden çekilir. Başarılı tam manifestte bulunmayan daha önce eşitlenmiş kayıt, bekleyen yerel değişiklik yoksa kaldırılır. Yerel kaydı henüz sunucuya ulaşmamış yeni pano ve bekleyen taslak korunur. Yarım veya başarısız manifest hiçbir yerel silme üretmez.
- `REVISION_CONFLICT` veya uzakta silme algılanırsa ilgili pano kuyruğu durur. Güncel sunucu belgesi ve yerel taslak saklanır. Kullanıcı **Sunucu sürümünü kullan**, **Yerel taslağı yeni gizli liste/şablon olarak kaydet** veya güncel belge üzerinde elle düzenle seçeneklerinden birini seçer. Kopya başarıyla yerelde yazıldıktan sonra çatışma çözülür. Public sürüm ve yayın linki kopyaya taşınmaz.
- Paylaşım ve gizliye alma online komutlarıdır. Yayımlamadan önce ilgili pano kuyruğu tamamlanır ve güncel önizleme alınır. Gizliye alma sıradaki taslak yazısına ihtiyaç duymaz. Cevap kaybolursa UI sonucu belirsiz gösterir ve yalnız başlatılmış işlem aynı `operationId` ile doğrulanır. Sunucu gizliye almayı veya silmeyi onaylayana kadar UI kapanmış durumu göstermez. Gizliye alma diğer cihazlardan gelen geç yanıtlarla tersine çevrilmez.
- Hesap değişiminde eski scope istekleri iptal edilir, Query cache ve editör durumu temizlenir. Ağ yanıtları uygulanmadan önce scope ve oturum nesli doğrulanır. Eski hesabın kuyruğu aynı hesap yeniden açılana kadar kapalı kalır. Hesap silindiğinde yerel pano, kuyruk ve Query verisi silinir. Misafir aktarımı için önizleme sadece etkin hedef hesabı gösterir. Her pano sunucu onayından sonra misafir kapsamından temizlenir ve yarım kalan aktarım tekrar edilebilir.

### Public görünüm, katalog izinleri ve bağlantılar

- Public DTO yalnız `shareId`, `kind`, yayımlanan `version`, `title`, `description`, sıralı katmanlar, izinli eser kartları ve atıfları taşır. Şablon DTO’sunda başlangıç havuzu ve `copyVersion` vardır. Sıra ve katman eşlemesi sunucuda ordinal olarak üretilir. API dışına sahip UID’si, iç pano/katman/yerleştirme kimliği, takip durumu, ilerleme, puan, özel not, e-posta, taslak ve işlem kuyruğu çıkmaz. Profil açık ve ilgili yayın ayrıca seçiliyse profil DTO’sunda yayımlanan başlık, tür ve bağlantı bulunabilir. Public profil gizliyse bağlantı yine pano görünürlüğünü izler.
- `provider_policy` ve [sağlayıcı matrisi](docs/provider-policy-matrix.md) tier listesi yerel/uzak referans saklama, public metin, poster, atıf ve şablon kopyalama yetenekleriyle genişletilir. Profil izin alanı tier listesi iznini kendiliğinden açmaz. İzin kaydı hazırlanırken yüzey, alan, saklama süresi ve yeniden dağıtım koşulu ayrı doğrulanır. Yeni yüze izin verilene kadar ilgili alan kapalı kalır. Özel pano için bile kaynak verisinin `no-store`, sona erme, cihaz saklama ve görsel cache kuralları uygulanır. Pano belgesi sağlayıcı metni ve görsel URL’si kopyalamaz. Kart bilgisi mevcut izinli katalog izdüşümünden alınır.
- Yayım önizlemesi, publish, public okuma ve clone aynı merkezi erişim ve alan filtresinden geçer. Kaynak sürümü, `expires_at`, kill switch, tombstone, manual, yaş/içerik kuralı ve ilgili alan izinleri her okumada uygulanır. Kapak izni yoksa izinli başlıkla görsel yedeği gösterilir. Referans uygunluğu kalkarsa public kart ve kopyalama girdisi çıkar. Kaynak temizleme işi ilgili yayın snapshot’ından referansı kaldırır, gerekiyorsa sürümünü artırır ve ilgili cache’i geçersiz kılar. Sahibin sıralaması izinli iç referans veya kimliksiz yer tutucuyla korunur. Bir listenin bütün public kartları kaldırılmışsa ziyaretçiye genel içerik durumu ve mevcut katman adları gösterilir.
- Link üretilirken mevcut paylaşım alan adı konfigürasyonu ve açık HTTPS adresi kullanılır. `app.config.ts` Android `autoVerify` filtrelerine `/t/` ve `/templates/`, `well-known.ts` iOS AASA bileşenlerine `/t/*` ile `/templates/*` eklenir. Android `assetlinks.json` gerçek imza ve paketle, iOS `associatedDomains` ve AASA gerçek ekip/bundle kimliğiyle doğrulanır. Domain gateway bu yolları Expo Web SPA’dan önce Edge’e yönlendirir. Soğuk ve sıcak açılış, uygulama kurulu olmayan tarayıcı ve giriş sonrası şablona dönüş denenir. Tarayıcıda salt okunur pano, yerelleştirilmiş durum ve uygulamayı aç eylemi vardır. [Android App Links](https://docs.expo.dev/linking/android-app-links/) · [iOS Universal Links](https://docs.expo.dev/linking/ios-universal-links/) · [Mangux web kapsamı](docs/web-scope.md)
- Edge HTML kullanıcı metnini kaçırır, görselleri HTTPS ve izinli host listesiyle sınırlar. JSON/HTML `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff` ve `Referrer-Policy: no-referrer` döndürür. HTML için kısıtlı CSP uygulanır. Sosyal önizleme genel Mangux başlığı kullanır ve pano metni veya poster içermez. Public JSON disk cache’e yazılmaz. Mobil aktif ekranda açılışta, öne dönüşte ve en geç 30 saniyede bir çevrimiçiyken yeniden doğrulanır. `404`, oturum/engel değişimi veya bağlantı kaybı görüntüyü ve Query verisini kaldırır. Daha önce ziyaretçinin dışarıda kaydettiği kopyalar kendi cihazında kalabilir.
- Açık profilin seçkisi pano kimliğini saklar ve public profili üretirken güncel `tier_publications` ile birleştirir. Kullanıcı en çok üç yayını seçer. Gizliye alma, silme ve moderasyon yoluyla yayından kaldırma mevcut pano seçimini kaldırır. Yeni yayın profile ayrıca eklenir. Profil gizliliği ve moderasyon durumları her profil isteğinde yeniden uygulanır. Sahip için profil önizlemesi aynı sunucu projeksiyonunu kullanır.

### Moderasyon, veri yaşam döngüsü ve işletim

- Açık yayın öncesi kullanıcı içerik koşulları onayı ve başlık/açıklama/katman adlarının sunucu filtresi. Public ekranda **Bildir** ve oturumlu kullanıcı için **Yazarı engelle**. Bildirim, `shareId` üzerinden çözümlenen pano ve yayın sürümüne, sınırlı neden koduna ve idempotent kayıt kimliğine bağlanır. Engelleme `blocker_id/blocked_id` olarak sunucuda saklanır, oturumlu public okuma, profil seçkisi ve şablon kullanımı bu ilişkiyi uygular. Anonim web ziyareti public erişim kurallarını izler. Destek iletişim bilgisi ve triage sorumlusu yayın öncesinde hazır olur. [Apple kullanıcı içeriği kuralları](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) · [Google Play kullanıcı içeriği kuralları](https://support.google.com/googleplay/android-developer/answer/9876937)
- Moderasyon kayıtlarına çalışan yetkisiyle erişilir. Kaldırma pano düzeyinde public okumayı, profili, yeniden yayımı ve clone’u durdurur. Sahip yerel ve hesap taslağında düzenleyip itiraz yolunu görebilir. Çalışan kararı, neden kodu ve zaman denetim kaydına girer. Public GET, clone, publish ve şikâyet uçları ayrı istek bütçesine sahiptir. Anonim okumada ağ temelli, yazılarda hesap temelli limit uygulanır. Şikâyet spam’i tekrar kimliği ve bütçeyle sınırlandırılır.
- `get_user_export_snapshot` ve cihaz dışa aktarma sürümü pano, katman, yerleşim, sahip metni ve izinli iç referansları kapsayacak şekilde genişletilir. Cihaz dışa aktarımı yetkili yerel scope’u ve bekleyen düzenleme durumunu belirtir. Sunucu dışa aktarımı yalnız işlenmiş sahip verisini alır. Hesap silme isteği `is_active_account` kuralıyla public erişimi ilk adımda kapatır. Ardından panolar, yayımlar, seçimler, makbuzlar ve ilgili yerel veriler temizlenir. Başkasının geçmişte oluşturduğu gizli şablon kopyası kendi verisi olarak kalır. Restore sırasında hesap silme kaydı, pano mezar taşları, geri çekilen paylaşımlar ve moderasyon kararları public trafik açılmadan önce uygulanır. Güncel yayım durumu doğrulanamayan bağlantı kapalı tutulur ve sahipten yeniden yayın onayı alınır.
- Teknik telemetri yalnız sonuç kodu, gecikme, kuyruk yaşı, çatışma oranı, public `404`/`429` oranları ve sürükleme karelerini toplar. Pano metni, eser seçimleri, tam URL, paylaşım UUID’si, UID ve e-posta loglanmaz. Sunucu tarafında önce migration ve generated types, sonra geriye uyumlu RPC/Edge, ardından mobil bayrak açılır. Public okuma/yazma kapatma anahtarı kapanınca bağlantılar genel `404` verir ve yerel özel düzenleme çalışır. Geri alma ve restore provası [yayın el kitabını](docs/release-and-restore-runbook.md) izler.

### Doğrulama ve kabul

| Katman | Kabul kanıtı |
| --- | --- |
| Saf komut ve şema | Aynı grupta ve katmanlar arasında taşıma, havuz, boş hedef, öncesine/sona ekleme, son katman, yinelenen eser, canonical birleşme, isim ve renk sınırları. Bir taşıma kaynak grupta tam bir eser eksiltir, hedefe bir tane ekler. Kalıcı sıralarda boşluk ve tekrar oluşmaz. |
| SQLite ve senkron | Misafir uçak modunda oluşturur ve süreç sonlandıktan sonra aynı sırayı görür. Yerel yazı/kuyruk rollback’i atomiktir. İki cihaz aynı panoyu değiştirir, kayıp cevap aynı revizyonu iki kere artırmaz, çatışma iki sürümü korur. Askıdaki aktif istek hesap değişince yeni hesabın cache’ine düşmez. |
| pgTAP | Sahip, farklı hesap, anonim, silinmekte olan hesap ve servis rolleri sınanır. Çapraz pano katmanı ve manuel medya sahipliği, doğrudan DML, tekrar kimliği, kota, yayım/clone yarışı, eşzamanlı ilk yayın, gizliye alma ile yeni yayın kuşağı ve mezar taşı test edilir. |
| Edge | JSON/HTML sözleşme eşliği, anonim `404` ve cache başlıkları. Gizliye alındıktan sonraki ilk istek kapanır. Katalog yetkisi, tombstone, manual, zararlı HTML, poster host’u, şablon sürümü, içerik bildirimi ve engelleme doğrulanır. |
| Cihaz ve web | Maestro akışları Listeler → yeni pano → seç → sürükle/menüyle taşı → yeniden aç ve paylaşım → anonim aç → şablondan oluştur → gizliye al adımlarını kapsar. iOS/Android fiziksel cihazda hareket, VoiceOver/TalkBack, büyük yazı, yüksek kontrast, Reduce Motion ve klavye. Mobil kurulu/kurulu olmayan tarayıcıda aynı yayın ve kapanma. |
| Performans | [Referans ölçüm protokolü](docs/measurement-protocol.md) ile release derlemede 150 eser ve 20 katman. 60 Hz’de sürükleme karelerinin ≥ %95’i 16,7 ms içinde, geçerli bırakmadan yerel commit’e p95 ≤ 100 ms, public Edge sunucu yanıtı için başlangıç hedefi p95 ≤ 500 ms. Bekleyen işleri ve tekrarlı editör aç/kapa döngülerinde bellek artışını ölç. |

CI’da `npm run verify`, `npm run db:test` ve `npm run export:web` çalışır. Üretilen şema tipleri ve iki dilde anahtar/çoğul uyumu kontrol edilir. Gizli veri sızıntısı, işlem kaybı, yanlış hesap erişimi, geri çekilmiş linkin tekrar açılması ve kaynak izni ihlali yayın engelidir. Aşamalar [road.md](road.md#planlanan-teslim--tier-listeleri) içinde izlenir.

## Yerelleştirme, performans ve işletim

- Namespace’ler `common`, `navigation`, `catalog`, `search`, `library`, `auth`, `profile`, `stats`, `settings`, `errors`, `credits`, `legal`. Başlangıçta ilk ekranın sözlükleri, akış açıldıkça diğerleri yüklenir. Dil fallback’i kayıtlı tercih → cihazın desteklenen dili → `en`. Eser başlığı için içerik dili → özgün başlık → izinli alternatif. UI dili, içerik dili ve bölge bağımsızdır.
- Tipli i18n anahtarları ekran okuyucu, form, boş durum, sayısal birim, auth e-postası, web profili ve paylaşım metinlerini kapsar. `Intl` tarih, sayı ve süre formatını taşır. CI, Türkçe/İngilizce semantik anahtar, interpolation ve dile uygun çoğul varyantlarını sınar. RTL ve metin genişlemesi görsel olarak test edilir.
- Bir ana dikey virtualized liste ve gerektiğinde yatay sanallaştırılmış raflar. Ölçülen alan, uygun görsel boyutu, sabit ID, Expo Image cache politikası, sınırlı ön yükleme. AppState ve bağlantı bilgisiyle refetch davranışı ayarlanır.
- `useMemo` maliyetli sıralama, özet hesaplama veya kararlı prop gereken ölçülmüş bölgelerde kullanılır. `useCallback` memoize satır callback’ini, `memo` tekrar çizilen kartı, Zustand seçicileri store kaynaklı render’ı sınırlar. Performans release derlemesinde ölçülür. [React useMemo](https://react.dev/reference/react/useMemo)
- Geliştirme, staging ve üretim Supabase projeleri, anahtar ve migration geçmişi ayrı. EAS profilleri, rollback, restore provası, kişisel veri hariç hata raporu, crash gözlemi, kaynak kill switch ve ilgili alarmlar aşamalı kurulur. Ölçüm ve yayın ölçütleri [road.md](road.md) içinde.
