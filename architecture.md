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
| `media`, `media_aliases`, `media_relations` | Kararlı UUID, `movie`, `series`, `anime`, `manga`, `manhwa` ve genişlemeye uygun `manhua`. Yerel ve özgün başlıklar, alternatif yazımlar, köken, dil, tarih kesinliği, biçim, yaş sınıfı ve uyarlama ilişkileri. Anime filmi gibi örneklerde eser kategorisi ve takip biçimi ayrılır. |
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

## İndeksleme, cache ve kota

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

## Yerelleştirme, performans ve işletim

- Namespace’ler `common`, `navigation`, `catalog`, `search`, `library`, `auth`, `profile`, `stats`, `settings`, `errors`, `credits`, `legal`. Başlangıçta ilk ekranın sözlükleri, akış açıldıkça diğerleri yüklenir. Dil fallback’i kayıtlı tercih → cihazın desteklenen dili → `en`. Eser başlığı için içerik dili → özgün başlık → izinli alternatif. UI dili, içerik dili ve bölge bağımsızdır.
- Tipli i18n anahtarları ekran okuyucu, form, boş durum, sayısal birim, auth e-postası, web profili ve paylaşım metinlerini kapsar. `Intl` tarih, sayı ve süre formatını taşır. CI, Türkçe/İngilizce semantik anahtar, interpolation ve dile uygun çoğul varyantlarını sınar. RTL ve metin genişlemesi görsel olarak test edilir.
- Bir ana dikey virtualized liste ve gerektiğinde yatay sanallaştırılmış raflar. Ölçülen alan, uygun görsel boyutu, sabit ID, Expo Image cache politikası, sınırlı ön yükleme. AppState ve bağlantı bilgisiyle refetch davranışı ayarlanır.
- `useMemo` maliyetli sıralama, özet hesaplama veya kararlı prop gereken ölçülmüş bölgelerde kullanılır. `useCallback` memoize satır callback’ini, `memo` tekrar çizilen kartı, Zustand seçicileri store kaynaklı render’ı sınırlar. Performans release derlemesinde ölçülür. [React useMemo](https://react.dev/reference/react/useMemo)
- Geliştirme, staging ve üretim Supabase projeleri, anahtar ve migration geçmişi ayrı. EAS profilleri, rollback, restore provası, kişisel veri hariç hata raporu, crash gözlemi, kaynak kill switch ve ilgili alarmlar aşamalı kurulur. Ölçüm ve yayın ölçütleri [road.md](road.md) içinde.
