# Mangux Sürüm, Geri Alma ve Yedekten Dönüş El Kitabı

Bu belge Mangux mobil istemcisi, Supabase veritabanı ve Edge Function servisleri için ortam ayrımı, yedekten dönüş sonrası silme yeniden uygulama (`reapply_post_backup_deletions`), acil durdurma/geri alma tatbikatları, gönüllü beta telemetri kuralları ve sürüm kapılarını tanımlar. İlgili belgeler: [plan.md](../plan.md), [architecture.md](../architecture.md), [Sağlayıcı matrisi](provider-policy-matrix.md), [Web kapsamı](web-scope.md) ve [Ölçüm protokolü](measurement-protocol.md).

## 1. Staging ve Üretim Ortam Ayrımı

| Bileşen | Development (`development`) | Staging (`preview`) | Üretim (`production`) |
| --- | --- | --- | --- |
| EAS profili (`eas.json`) | `development` | `preview` | `production` |
| `EXPO_PUBLIC_APP_ENV` | `development` | `staging` | `production` |
| `EXPO_PUBLIC_CATALOG_MODE` | `prototype` (veya `remote`) | `remote` | `remote` |
| `EXPO_PUBLIC_APP_SCHEME` | `mangux-dev` | `mangux-staging` | `mangux` |
| `EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL` | `https://staging.mangux.app` | `https://staging.mangux.app` | `https://mangux.app` |
| Supabase projesi & Auth redirect | Yerel CLI / dev projesi | Ayrık staging projesi | Ayrık üretim projesi |
| Edge gizli anahtarları | Yerel `.env` | Staging Edge secrets | Üretim Edge secrets |

### Zorunlu ayrım kuralları

1. `staging` ve `production` ortamlarında `EXPO_PUBLIC_CATALOG_MODE=prototype` kullanılamaz; `getRemoteCatalogConfigIssue` bunu `prototype_disallowed_in_env` ile reddeder ve `MisconfiguredCatalogRepository` üzerinden yerel takip dışındaki katalog çağrılarını kapatır.
2. `SUPABASE_SERVICE_ROLE_KEY`, `TMDB_BEARER_TOKEN` ve diğer sağlayıcı gizli anahtarları yalnızca Supabase Edge Function ortamında (`catalog-api`, `catalog-worker`, `account-worker`, `public-profile`) tutulur; istemci bundle’ında yalnızca `EXPO_PUBLIC_*` değişkenleri yer alır.
3. Apple (`APPLE_TEAM_ID`, `IOS_BUNDLE_ID`) ve Google (`ANDROID_PACKAGE_NAME`, `ANDROID_SHA256_CERT_FINGERPRINTS`) imzalama değerleri her ortamın `.well-known` Edge ortam değişkenleriyle eşleştirilir; Maestro testlerinde `-e APP_ID=...` parametresiyle hedef ortam ayrılır.

## 2. Yedekten Dönüş Sonrası Hesap Silme Yeniden Uygulaması (`reapply_post_backup_deletions()`)

Bir Postgres yedeğinden (PITR veya snapshot) geri dönüş yapıldığında, yedek alındıktan sonra tamamlanmış hesap silme işlemlerinin yeniden uygulanması zorunludur. Aksi halde silinmiş kullanıcı verisi veya herkese açık profiller geri gelebilir.

### Ön koşullar

- `public.account_deletion_ledger` tablosu tamamlanan silme işlemlerinin `deleted_user_id` ve `completed_at` kayıtlarını tutar (RLS yalnızca `service_role` erişimine açıktır).
- `public.deletion_status_records` sıfır-PII (`status_token_hash`, `user_id_hash`, `status`, `requested_at`, `completed_at`, `expires_at`) durum kayıtlarını saklar.

### Uygulama adımları

1. Geri yüklenen veritabanına bakım penceresi açın; `catalog-worker` ve `account-worker` zamanlayıcılarını duraklatın.
2. Yedek anından sonra gerçekleşen ve harici arşivde/ledger’da tutulan `account_deletion_ledger` kayıtlarının veritabanında bulunduğunu doğrulayın.
3. Yalnızca `service_role` veya `postgres` rolüyle aşağıdaki RPC’yi çalıştırın:

   ```sql
   select public.reapply_post_backup_deletions();
   ```

4. Fonksiyonun döndürdüğü `reappliedCount` ve `affectedUserIds` çıktısını denetim günlüğüne kaydedin:
   - İlgili kullanıcıların `profiles.visibility = 'private'`, `public_avatar_url = null`, `is_deleted = true` durumuna getirildiğini,
   - `retired_handles` tablosuna kullanıcı adlarının eklendiğini (eski handle’ın başka kullanıcı tarafından alınmasının engellendiğini),
   - `profile_highlights`, `user_unit_progress`, `tracking_events`, `user_media`, `user_preferences`, `user_stats`, `guest_merge_batches`, `account_export_requests` ve kullanıcıya ait `media` (`is_manual = true`) satırlarının temizlendiğini,
   - `account_deletion_ledger.reapplied_after_restore_at` zaman damgasının güncellendiğini doğrulayın.
5. `account-exports` ve `avatars` Storage kovalarında `affectedUserIds` klasörlerine ait nesne kalmadığını kontrol edin.
6. Herhangi bir silinmiş hesap için `GET /v1/public-profile/<handle>` isteğinin `404` (`PROFILE_NOT_AVAILABLE`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`) döndüğünü doğrulayın.
7. İstemci ikinci cihazda senkronizasyon başlattığında `get_account_sync_snapshot_meta` yanıtının `isDeleted: true` / `ACCOUNT_DELETED` döndürdüğünü ve `LibrarySyncOrchestrator`’ın yerel veriyi güvenli biçimde temizlediğini doğrulayın.

## 3. Acil Durdurma ve Geri Alma Tatbikatları

### A. Mobil İstemci Durdurma (Mobile Halt)

1. App Store Connect (TestFlight / Phased Release) ve Google Play Console üzerinden aktif dağıtımı duraklatın (`Pause rollout`).
2. Acil hata bir OTA/web bundle kaynaklıysa önceki doğrulanmış sürüme geri alın veya yeni binary hotfix çıkın.
3. İstemci açılışında kritik yerel veritabanı arızası varsa `StorageErrorBanner` kullanıcının yeniden denemesine izin verir ve sessiz veri kaybını önler.

### B. Edge Function Geri Alma (Edge Rollback)

28 Kasım 2026 kalıcı katalog önbelleği: `20261128000011_catalog_response_cache.sql` yalnız yeni cache tablosu, servis RPC'leri ve geçersiz kılma trigger'ları eklenerek `hxhgmeembvxzzjlunyba` üretim projesine uygulandı. `catalog-api` sürüm 18 `ACTIVE`. Önceki sürümün sunucu kaynakları `.expo/deploy-backups/catalog-api-before-persistent-cache` altında saklandı. Geri almada bu yedek kaynaklar dağıtılabilir; yeni tabloyu kaldırmak zorunlu değildir, eski sürüm tabloyu kullanmaz. Cache temizliği yalnız `catalog_response_cache` içeriğini etkiler; kişisel takip verisine dokunmaz. Detay TTL en fazla 24 saat, OMDb sezonu 1 saat, başarısız sezon sonucu 60 saniyedir. Anahtar eksikliği, kota veya ağ hatasında mevcut TMDB puanı kullanılır; UI gerçek kaynağı gösterir. IMDb içeren istemci yanıtları `no-store` kalır. Canlı kontrolde Fight Club'ın ikinci çağrısı ve yeni dağıtımla boşalan Edge belleğinde ilk çağrısı `cache` döndü; Breaking Bad IMDb sezonları önceki `fetchedAt` zamanını korudu. DB'deki 3 TMDB detay ve 6 OMDb sezon kaydının zamanları yeni dağıtım sonrasında değişmedi. Anonim doğrudan cache erişimi `401` ile reddedildi. Yerelde `npm run verify` 368 testle geçti; Docker bulunmadığından pgTAP komutu yerine ek PostgreSQL/PGlite migration ve yetki doğrulaması çalıştırıldı.

28 Kasım 2026 IMDb bölüm puanı dağıtımı: `catalog-api` sürüm 16 `ACTIVE`. `OMDB_API_KEY` Supabase Secrets üzerinden kullanıcı tarafından eklendi; değer okunmadı veya kaynak koda yazılmadı. Dağıtım mevcut `--use-api --import-map supabase/functions/deno.json` komutuyla yapıldı. IMDb puanı yalnız `episodeRatings=imdb` isteyen güncel istemcilere döner; eski istemci sözleşmesi korunur. Güncel istemcinin detay Query anahtarı `imdb-episodes` sürüm bileşeniyle eski TMDB tablo önbelleğinden ayrılır. Kod değişiminden önceki sunucu kaynağı `.expo/deploy-backups/catalog-api-v14-20261128` altında tutulur; geri alma için aşağıdaki komutta bu dizin seçilir. Anahtar kaldırıldığında sonraki sunucu istekleri OMDb zenginleştirmesi yapmaz.

Canlı kontrol: 62 bölüm `ready` / `no-store`; One Minute 9,6, Face Off 9,9, Ozymandias 10,0. OMDb sezon yanıtı Pilot için 9,0 verir; IMDb sitesindeki veya eski görseldeki puanla güncelleme farkı olabilir. Masaüstü/mobil tarayıcıda gerçek yeni API, kaynak etiketi, tüm bölümleri açma ve hücre değerleri doğrulandı; OMDb'ye tarayıcıdan doğrudan istek yoktur. Genel eser puanı TMDB kaynağında kalır.

28 Kasım 2026 oyuncu detayı dağıtımı: `mangux` / `hxhgmeembvxzzjlunyba` üretim projesinde `catalog-api` sürüm 13'ten 14'e yükseltildi. CLI 3.4.0 ile sunucuda paketlemede `zod` çözümlemesi için import map açıkça verilmelidir:

```powershell
supabase functions deploy catalog-api --remote=hxhgmeembvxzzjlunyba --use-api --import-map supabase/functions/deno.json --yes
```

Yalnız `catalog-api` dağıtıldı; mevcut `verify_jwt = false` ayarı korundu. Veritabanı migration'ı veya gizli anahtar değişikliği uygulanmadı. Sürüm 13'ün indirilen kaynakları ve Supabase konfigürasyonu yerel `.expo/deploy-backups/catalog-api-v13-20261128` dizinindedir; bu dizin Git'e alınmaz. Bu yedekten geri dağıtmak için:

```powershell
$backupDirectory = (Resolve-Path -LiteralPath '.expo/deploy-backups/catalog-api-v13-20261128').Path
supabase functions deploy catalog-api --remote=hxhgmeembvxzzjlunyba --use-api --workdir $backupDirectory --import-map (Join-Path $backupDirectory 'supabase/functions/deno.json') --yes
```

Canlı kabul: `/v1/people/tmdb/17419` TR/EN `200`, biyografi ve 216 yapım, `Cache-Control: no-store`; mevcut Breaking Bad detayında 62 bölüm korundu. Kitsu kişi `455` yanıtı `200`, filmografi uçlarındaki kaynak `500` nedeniyle `partial = true`. Güncel Expo istemcisinde gerçek canlı API üzerinden oyuncu kartı → kişi detayı → film filtresi → Drive detayı, mobil taşma ve tarayıcı hatası kontrolü geçti.

1. Hatalı Edge Function (`catalog-api`, `catalog-worker`, `account-worker`, `public-profile`) için son başarılı Git etiketindeki sürümü yeniden dağıtın:

   ```bash
   supabase functions deploy catalog-api --project-ref <PROJECT_REF>
   supabase functions deploy public-profile --project-ref <PROJECT_REF>
   ```

2. `catalog-api` veya `public-profile` ortam değişkeni eksikse `createServiceMisconfiguredResponse` otomatik olarak `503` döndürür; gizli anahtarları doğrulayın.
3. Veritabanı şema değişikliği geriye uyumlu değilse yeni migration ile geri sarın; yayınlanmış `20261126000001_initial_schema.sql` ve `20261126000002_rls_and_rpcs.sql` dosyalarını düzenlemeyin.

### C. Sağlayıcı Acil Kapatma (Provider Kill-Switch & Policy Purge)

Bir üçüncü taraf sağlayıcının (ör. TMDB) koşulları, kota sınırı veya telif/silme talebi ihlal riski doğduğunda:

1. `public.provider_policy` tablosunda ilgili sağlayıcı için `kill_switch = true`, `default_mode = 'disabled'`, `allow_public_profile = false`, `no_store = true` ayarlayın ve `policy_version` değerini artırın.
2. İndekslenmiş veriyi temizlemek için `catalog-worker` üzerinden `policy_purge` işini çalıştırın (`provider`, `minPolicyVersion`).
3. `catalog-api` `POLICY_CACHE_TTL_MS` (60 sn) içinde yeni politikayı alır, önbelleği geçersiz kılar (`sharedCache.invalidateProvider`) ve kapanan sağlayıcıyı `503 providerDisabled` veya kısmi sonuçla (`partial: true`) sınırlar.
4. Kullanıcının kişisel takip kayıtları (`user_media`, `user_unit_progress`, `score`, `private_note`) tombstone üzerinden korunur; yalnızca sağlayıcı alanları (özet, görsel, vitrin görünürlüğü) kaldırılır.

## 4. Gönüllü Beta Telemetri Kuralları (`src/lib/observability/telemetry.ts`)

1. **Varsayılan kapalı (Opt-in only)**: `betaTelemetryOptedIn` başlangıçta `false` değerindedir. Kullanıcı **Ayarlar > Gizlilik ve veri > Gönüllü beta ölçümü** (`settings-beta-telemetry`) anahtarını açıkça açmadıkça `reportBetaProductEvent` ve `reportTechnicalHealthEvent` hiçbir sinyal göndermez.
2. **Dönen anonim kimlik (`BETA_ID_TTL_MS`)**: Onay verildiğinde `getOrRotateBetaId` 24 saat geçerli geçici `beta_<uuid>` kimliği üretir; onay kapatıldığında `betaIdState = null` ile hemen sıfırlanır.
3. **Sıfır PII ve içerik temizleme (`sanitizer.ts`)**: Arama sorguları, eser başlıkları, e-posta adresleri, oturum token’ları ve özel notlar telemetriye asla yazılmaz. Yalnızca izin verilen ürün kilometre taşları (`first_track`, `first_local_progress`, `repeat_progress_day_bucket`) ve teknik sağlık alanları (`sync`, `catalog`, `storage`, `auth`) iletilir.

## 5. Sürüm Kapıları (Release Gates)

Her staging ve üretim adayı sürüm öncesi aşağıdaki kapılar eksiksiz geçilmelidir:

1. **Kod ve şema bütünlüğü**:
   - `npm.cmd run typecheck`
   - `npm.cmd run typecheck:edge`
   - `npm.cmd run lint`
   - `npm.cmd run check:rules` (sıfır yorum, sıfır tip zorlama, katman sınırları)
   - `npm.cmd run check:i18n` (12 ad alanında TR/EN tam eşitliği)
   - `npm.cmd test` (tüm birim, entegrasyon ve `e2e-acceptance.test.ts` senaryoları)
   - `npm.cmd run export:web`
   - CI `supabase-db` işi: `supabase test db` (pgTAP RLS/RPC testleri) + `supabase gen types typescript --local` çıktısının `src/lib/supabase/database.types.ts` ile `diff --strip-trailing-cr` kontrolü.
2. **Staging ve mobil doğrulama**:
   - Maestro E2E paketi (`.maestro/01`–`06`) hedef `APP_ID` ve staging test kullanıcısıyla çalıştırılmış olmalı.
   - Referans iOS ve Android cihazlarda [Ölçüm protokolü](measurement-protocol.md) kayıtları (TTI, alt çubuk/carousel FPS, bellek) alınmış olmalı.
   - Staging yedekten dönüşte `reapply_post_backup_deletions()` tatbikatı, export indirme/paylaşma ve hesap silme `statusToken` sorgusu doğrulanmış olmalı.
3. **Sağlayıcı ve alan adı doğrulaması**:
   - Açık olan her katalog sağlayıcısı için [Sağlayıcı matrisi](provider-policy-matrix.md) üzerinde ticari kullanım izni, atıf ve saklama TTL’i onaylanmış olmalı.
   - `https://<domain>/.well-known/apple-app-site-association` ve `assetlinks.json` canlı alan adında doğrulanmış olmalı.
