# Mangux Web Yüzeyleri ve Kapsam Sınırı

Bu belge Mangux’un iki farklı web yüzeyinin amaçlarını, desteklenen sözleşmelerini ve v1 yayın kapsamındaki sınırlarını tanımlar. Ürün kapsamı [plan.md](../plan.md), teknik mimari [architecture.md](../architecture.md) ve aşama takibi [road.md](../road.md) içindedir.

## 1. Herkese açık profil web fallback’i (`supabase/functions/public-profile`)

Mobil uygulama cihazda kurulu değilken paylaşılan profil bağlantılarının okunabilmesi için Edge Function tabanlı salt okunur web fallback yüzeyi sunulur:

- **Profil rotaları**:
  - `https://mangux.app/u/<handle>` (`GET /u/<handle>`): İstek `Accept: text/html` başlığı taşıyorsa SSR HTML fallback sayfası (`renderPublicProfileHtml`), aksi halde JSON döner. Dil seçimi `?lang=tr|en` parametresi veya `Accept-Language` başlığı üzerinden Türkçe/İngilizce çözümlenir.
  - `GET /v1/public-profile/<handle>`: Doğrudan JSON public read model yanıtı döner.
- **Derin bağlantı doğrulama manifestleri (`.well-known`)**:
  - `GET /.well-known/apple-app-site-association`: `supabase/functions/public-profile/well-known.ts` (`buildAppleAppSiteAssociation`) üzerinden iOS Universal Links manifestini (`/u/*`, `/media/*`, `/t/*`, `/templates/*`, `/auth/callback`) sunar.
  - `GET /.well-known/assetlinks.json`: `buildAndroidAssetLinks` üzerinden Android App Links (`delegate_permission/common.handle_all_urls`) doğrulama manifestini sunar.
  - Bu rotalar [app.json](../app.json) içindeki `ios.associatedDomains` (`applinks:mangux.app`), `android.intentFilters` ve `extra.publicProfileBaseUrl` (`https://mangux.app`) yapılandırmasıyla eşleşir. Canlı yayın öncesinde `well-known.ts` içindeki yer tutucu ekip/paket kimlikleri ve SHA-256 sertifika parmak izleri gerçek imzalama kimlikleriyle güncellenmelidir.
- **Gizlilik, sanitizasyon ve güvenlik başlıkları**:
  - `sanitizePublicProfile` yalnızca `visibility !== 'private'` ve `isDeleted !== true` olan profilleri geçirir; gizli, silinmiş, geçersiz veya bulunamayan kullanıcı adları aynı anonim `404` (`PROFILE_NOT_AVAILABLE` / `renderAnonymousNotFoundHtml`) yanıtını alır.
  - Profil açık ve kullanıcı tarafından sabitlenmişse en fazla 3 aktif ve moderasyondan geçerli tier yayını (`pinnedTierBoards`) public profil özetine ve HTML sayfasına eklenir.
  - Elle eklenmiş özel kayıtlar (`isManual === true`) ve kaldırılmış/tombstone öğeler (`isTombstoned === true`) vitrinden çıkarılır; vitrin en fazla 6 izinli eserle sınırlandırılır. Özel notlar, e-posta, iç kullanıcı kimliği, ham aktivite ve bekleyen senkronizasyon işlemleri public yanıta girmez.
  - Tüm `/u/<handle>` ve `/v1/public-profile/<handle>` yanıtları `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff` ve `Referrer-Policy: no-referrer` başlıklarıyla döner; ilk sürümde arama motoru indekslemesine kapalıdır.

## 2. Paylaşılan Tier Listeleri ve Şablonlar (`supabase/functions/public-tiers`)

Paylaşılan tier listeleri ve şablonlar için Edge Function tabanlı salt okunur HTML fallback, mobil JSON ve içerik güvenliği uçları sunulur:

- **Okuma rotaları**:
  - `GET /t/<shareId>`, `GET /templates/<shareId>`: `Accept: text/html` taşırken SSR HTML fallback (`renderPublicTierHtml`), aksi halde JSON döner.
  - `GET /v1/public-tier-lists/<shareId>`, `GET /v1/public-tier-templates/<shareId>`: Doğrudan JSON public projeksiyonu döner.
- **Moderasyon / güvenlik yazma rotaları**:
  - `POST /v1/public-tier-reports`: `shareId`, sınırlı `reasonCode` ve `operationId` ile idempotent içerik bildirimi kaydeder; anonim bildirimlerde istemci ağı SHA-256 ile özetlenir.
  - `POST /v1/public-tier-blocks`: Oturumlu (`Authorization: Bearer <jwt>`) kullanıcı için paylaşım üzerinden yazar engelleme (`tier_author_blocks`) kaydı oluşturur.
- **Güvenlik, kill-switch ve gizlilik**:
  - `TIER_PUBLIC_SHARING_ENABLED=false|0` iken tüm public tier uçları anonim `404` (`TIER_NOT_AVAILABLE`) döndürür.
  - Geçersiz UUID, yanlış tür (`list` vs `template`), gizliye alınmış, silinmiş, moderasyonla kaldırılmış, engellenmiş veya hesabı silinmekte olan paylaşımlar tek tip anonim `404` döndürür.
  - HTML yanıtları kısıtlı CSP (`default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`), kaçırılmış kullanıcı metni, HTTPS + izinli poster host filtresi ve genel Mangux `<title>` / `og:title` meta etiketleri kullanır (sosyal önizlemeye kullanıcı başlığı, açıklaması veya posteri girmez).
  - Tüm yanıtlar `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` ve hız sınırı aşımlarında `429` + `Retry-After` döndürür.

## 3. Expo Web (`npm run export:web` / `MemorySqliteDriver`)

Mangux’ta Expo Web yüzeyi (`package.json` içindeki `export:web`: `expo export --platform web`, [app.json](../app.json) içinde `web.bundler: "metro"`, `web.output: "single"`), tam kapsamlı bir son kullanıcı web uygulaması **değildir**:

- **Mevcut kullanım amacı**:
  - Geliştirme ve önizleme sırasında UI bileşenlerinin, temaların, yerelleştirmenin ve Expo Router ekran kompozisyonunun tarayıcıda doğrulanması.
  - CI hattında (`.github/workflows/ci.yml` içindeki `verify` işi, `npm run export:web`) Metro web bundle üretiminin (`dist/`) hatasız tamamlandığının doğrulanması.
- **Depolama ve kalıcılık sınırı (`src/app/_layout.tsx`)**:
  - Yerel takip verisi iOS ve Android’de `DeferredNativeSqliteDriver` (`ExpoSqliteDriver` -> `mangux.db`) ile cihaz SQLite veritabanına yazılır.
  - Web ortamında (`Platform.OS !== 'ios' && Platform.OS !== 'android'`) `SqliteLibraryRepository`, kalıcı olmayan bellek içi `MemorySqliteDriver` ile başlatılır. Tarayıcı sekmesi yenilendiğinde veya kapatıldığında yerel takip listesi, misafir kayıtları ve bekleyen outbox işlemleri kalıcı olarak saklanmaz.
- **v1 yayın kararı**:
  - v1 ürünü birincil olarak iOS ve Android mobil uygulamasıdır. Web üzerinde tam çevrimdışı takip kalıcılığı v1 yayın hedefi **değildir**.
  - İleriki bir aşamada kalıcı tarayıcı içi takip desteği hedeflenirse açık bir ürün kararı alınmalı ve `MemorySqliteDriver` yerine `OPFS` veya `IndexedDB` tabanlı kalıcı bir `SqliteDriver` adaptörü uygulanıp doğrulanmalıdır.

## 4. Yüzeyler arası sorumluluk özeti

| Yüzey | Kaynak | Kalıcılık | v1 kapsamındaki rol | Harici doğrulama bağımlılığı |
| --- | --- | --- | --- | --- |
| Herkese açık profil fallback & `.well-known` | `supabase/functions/public-profile` | Sunucu Postgres read model (`no-store`, `noindex`) | Uygulaması olmayan ziyaretçiler için paylaşılan profil görünümü ve Universal/App Links doğrulaması | Canlı alan adı DNS/HTTPS, Apple/Google uygulama kimliği ve sertifika parmak izi |
| Paylaşılan tier listeleri ve şablonlar | `supabase/functions/public-tiers` | Sunucu Postgres yayın projeksiyonu (`no-store`, `noindex`) | Tarayıcı HTML fallback, mobil JSON okuma, bildirim ve yazar engelleme | Canlı alan adı yönlendirmesi ve `TIER_PUBLIC_SHARING_ENABLED` bayrağı |
| Expo Web (`dist/`) | `src/app/` + `npm run export:web` | Yalnızca oturum belleği (`MemorySqliteDriver`) | Geliştirme/önizleme UI kontrolü ve CI bundle doğrulaması; kalıcı çevrimdışı web istemcisi kapsam dışı | — (v1 sonrası `OPFS`/`IndexedDB` kararı gerekirse) |
