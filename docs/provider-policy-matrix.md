# Mangux Sağlayıcı Veri Kullanım ve İzin Matrisi

Bu matris `research.md` kararlarını ürün yapılandırmasına ve sunucu politika tablosuna (`provider_policy`) bağlar.

| Sağlayıcı | Varsayılan mod | Kapsam | Saklama / TTL | Public profil | Zorunlu koşul ve atıf |
| --- | --- | --- | --- | --- | --- |
| `prototype` | `index` (yalnız geliştirme/test) | Film, dizi, anime, manga, manhwa, manhua kurgusal veri | Yerel prototip | Hayır (üretimde kapalı) | Arayüzde prototip etiketiyle ayrılır |
| `tmdb` | `disabled` (onay + sunucu anahtarı sonrası `cache`/`index`) | Film ve dizi metadata, görsel, değişim uçları, dış kimlikler (`imdb` dahil) | Trend 15 dk, raf 1 sa, detay 24 sa, boş 60 sn; sözleşme daha kısaysa o uygulanır | İzin doğrulaması sonrası yalnız izinli alanlar | TMDB logosu ve zorunlu bildirim Ayarlar > Kaynaklar ve açık profilde gösterilir; ticari kullanım lisansı yayın öncesi onaylanır |
| `anilist` | `disabled` | `anime`, `manga`, `manhwa`, `manhua` (`20261127000009` ile 4 tür tanımlı, `kill_switch = true`) | `live` / `no-store` (toplu depolama yasak) | Hayır | Yazılı takip uygulaması onayı ve ticari koşul doğrulaması gerekir |
| `kitsu` | `live` (`20261127000009` DB politikası; TS varsayılanı fail-closed `disabled`) | `anime`, `manga`, `manhwa`, `manhua` arama, detay (kategoriler ve anime bölümleri) ve keşif | `no-store` (`max_ttl_seconds = 0`, `allow_client_storage = false`, `allow_image_cache = false`) | Hayır | `Cache-Control: no-store` yayılır; indeks ve istemci önbelleğine yazılmaz; atıf: `Catalog metadata provided by Kitsu.` |
| `mal` | `disabled` | İleri aşama kullanıcı aktarım/ek kaynak | İzin netleşene kadar kapalı | Hayır | Geliştirici sözleşmesi ve ticari kullanım onayı gerekir |
| `mangaupdates` | `live` (`20261127000009` DB politikası; `units = disabled`, TS varsayılanı fail-closed `disabled`) | `manga`, `manhwa`, `manhua` arama, keşif (`POST /v1/series/search`), detay (`GET /v1/series/{id}`, `latest_chapter`, temizlenmiş özet, puan ve kapak URL’si) | `no-store` (`max_ttl_seconds = 0`, `allow_client_storage = false`, `allow_image_cache = false`) | Hayır | İndeks, kalıcı istemci depolaması ve public profil kapalı; atıf: `Catalog metadata provided by MangaUpdates.` |
| `manual` | `index` (yalnız sahip kapsamı) | Kullanıcının elle eklediği 6 kategori | Kullanıcı sildiğinde silinir | Kesinlikle hayır | Özeldir; paylaşılan profile veya ortak aramaya girmez |

## Çoklu Kategori Orkestrasyonu ve Live-Ref Takip Çapaları (`20261127000009`)

1. `catalog-api` `/v1/search` (`kind` belirtilmediğinde) ve `/v1/discover` (`all`), yerel indeks sonuçlarıyla canlı sağlayıcı sonuçlarını `interleaveMediaBuckets` ile harmanlar; `/v1/home` 6 kategori (`movie`, `series`, `anime`, `manga`, `manhwa`, `manhua`) raflarını birleştirir ve `/v1/capabilities` her etkin sağlayıcı için `searchKinds`, `detailKinds` ve `discoveryKinds` listelerini döner.
2. `index` (`noStore = false`) ve `live` (`noStore = true`) yanıtları aynı yanıtta birleştiğinde en kısıtlayıcı kural uygulanır (`noStore = true`, `Cache-Control: no-store`); herhangi bir sağlayıcı hatasında `partial = true` ve `failedProviders` döner.
3. `apply_tracking_action` ve `merge_guest_batch`, canlı (`no-store`) sağlayıcılardan eklenen eserler için `public.media` içinde yalnız kişisel takip çapası oluşturur (`is_manual = false`, `owner_user_id = null`, `poster_url = null`, `externalRef` önekinden sağlayıcı veya `'live_ref'` yedeği); `catalog_search` ve `discovery_shelves` tablolarına yazmaz.

## Detay Zenginleştirme Alanları: Fragman (`videos`), Oyuncu/Seslendirme (`credits`) ve Bölüm Puanları (`20261128000010`)

`provider_policy.field_capabilities` matrisi `videos` ve `credits` alan gruplarını bağımsız olarak denetler; `media_units` tablosundaki bölüm puanları (`source_rating_score`, `source_rating_scale`, `source_rating_votes`) ise `ratings` yeteneğine bağlıdır.

| Sağlayıcı | `videos` | `credits` | Bölüm puanı (`units[].sourceRating`) | Uygulama ve saklama notu |
| --- | --- | --- | --- | --- |
| `prototype` | `index` | `index` | İzinli (`ratings = index`) | Yalnız yerel geliştirme/test verisi; `media_videos`, `media_credits` ve `media_units` indeksinden okunur |
| `tmdb` | `disabled` (onay sonrası açılır) | `disabled` (onay sonrası açılır) | `ratings` etkinse sezon/bölüm yanıtından (`append_to_response` + sezon detayları) doldurulur | Varsayılan fail-closed `disabled`; etkinleştirildiğinde fragman/kredi `append_to_response` ile, bölüm puanları sezon uçlarından alınır |
| `kitsu` | `live` (`20261128000010`) | `live` (`20261128000010`) | Yok (`null`; Kitsu bölüm düzeyinde güvenilir puan sunmaz) | `no-store` (`max_ttl_seconds = 0`, `allow_client_storage = false`, `allow_image_cache = false`); fragman ve seslendirme/karakter kredileri yalnızca canlı yanıtta döner, veritabanına veya istemci önbelleğine yazılmaz |
| `anilist` | `disabled` | `disabled` | `disabled` | `kill_switch = true`; yazılı onay olmadan açılmaz |
| `mal` | `disabled` | `disabled` | `disabled` | `kill_switch = true`; sözleşme onayı olmadan açılmaz |
| `mangaupdates` | `disabled` | `disabled` | `disabled` (`units = disabled`) | Manga/manhwa/manhua odaklı; video, kredi ve birim puanı kapalıdır |

1. **Fail-closed alan filtreleme**: `videos = disabled` iken `trailers` boş dizi (`[]`), `credits = disabled` iken `cast` boş dizi (`[]`), `ratings = disabled` iken hem `sourceRating` hem tüm `units[].sourceRating` alanları `null`, `units = disabled` iken `seasons` ve `units` boş dizi (`[]`) döner.
2. **Görsel (`artwork`) soyma kuralı**: `artwork = disabled` olduğunda `posterUrl` ve `backdropUrl` ile birlikte `trailers[].thumbnailUrl` ve `cast[].profileUrl` alanları da `null` olarak soyulur; video anahtarı ve kişi/karakter metinleri yalnızca ilgili `videos`/`credits` yeteneği açıksa taşınır.
3. **No-store ve temizleme (`purge_provider_content` / tombstone)**: `no_store = true` sağlayıcılardan gelen fragman, kredi ve bölüm puanları kalıcı indekse veya istemci önbelleğine yazılmaz. Tombstone veya `purge_provider_content` çalıştığında süresi dolan ya da politika sürümü geride kalan `media_videos` ve `media_credits` satırları silinir, tombstone edilmiş `media_units` satırlarındaki `source_rating_score`, `source_rating_scale` ve `source_rating_votes` alanları `null` yapılır; kullanıcı ilerlemesi korunur.

## IMDb bölüm puanları (OMDb)

`OMDB_API_KEY` yalnız Supabase Edge Function secret olarak tutulur. Anahtar tanımlıysa ve istemci `episodeRatings=imdb` isterse izinli TMDB dizi detaylarının bölüm puanları, doğrulanmış IMDb kimliği ve sezon/bölüm numarasıyla OMDb sezon yanıtlarından alınır. `ratings`, `units` veya `external_ids` alanı kapalıysa OMDb çağrısı yapılmaz. Kullanıcının güncel tercihiyle anahtar eksikliği, kota, zaman aşımı, ağ hatası veya eksik bölüm eşleşmesinde mevcut TMDB bölüm puanı korunur. IMDb yanıtındaki `N/A` puansız kalır. `episodeRatings.status` IMDb erişiminin durumudur; gerçek hücre kaynağı `units[].sourceRating.provider` alanıdır. Tablo gerçek kaynakları ve TMDB'ye dönüş açıklamasını gösterir. IMDb istemeyen eski istemcilerin davranışı korunur.

Zenginleştirme TMDB metadata önbelleğinden sonra uygulanır; IMDb içeren istemci yanıtı `Cache-Control: no-store`, `freshness.noStore = true` taşır. Kullanıcının süreli Supabase saklama talebiyle `20261128000011` migration'ı yalnız sunucunun erişebildiği `catalog_response_cache` tablosunu ekler. İzinli film/dizi detayları en fazla 24 saat, OMDb sezon puanları en fazla 1 saat, başarısız OMDb sezon isteklerinin boş sonucu 60 saniye saklanır. Kaynak ve politika daha kısa süre veriyorsa o uygulanır. IMDb puanları katalog indeksine, kullanıcı kaydına veya SQLite'a yazılmaz. Kitsu ve diğer `no-store` politikaları kalıcı cache'e giremez. Eşzamanlı aynı süreç istekleri birleşir; geç gelen eski yanıt yeni cache kaydını ezmez. Süre dolumu, politika değişikliği, tombstone ve kaynak kapatma kayıtları geçersiz kılar. Sezon eşleşmesi, tekil bölüm numarası, IMDb bölüm kimliği ve 0–10 aralığı doğrulanır. Bölüm başına ayrı istek gönderilmez. Görsel veya dışa aktarma için ayrı yeniden dağıtım izni açılmaz.

Atıf: IMDb puanları [OMDb API](https://www.omdbapi.com/) üzerinden sağlanır. OMDb içeriği CC BY-NC 4.0 lisanslıdır; ticari yayın bu anahtarın varlığıyla onaylanmış sayılmaz. Ücretsiz plan günlük 1.000 istek sınırı taşır; bu sınır abonelik veya ücretli hizmet açılarak aşılmaz. Anahtarı kaldırmak OMDb zenginleştirmesini kapatır.

## Oyuncu detay yüzeyi

`GET /v1/people/{provider}/{id}` yalnız zaten etkin TMDB/Kitsu adaptörleriyle çalışır; `core`, `titles` ve `credits` kapalıysa sağlayıcıya istek göndermez. Kişi biyografisi `overview`, kişi fotoğrafı `artwork`; filmografi kartları mevcut eser alan politikalarıyla filtrelenir. Yeni sağlayıcı, alan izni veya kalıcı indeks açılmaz. Tüm kişi yanıtları, hatalar ve sayfalı krediler `Cache-Control: no-store` döner; istemcide `staleTime = 0`, `gcTime = 0`, fotoğraflarda `cachePolicy = none` uygulanır. Kurgusal prototip kişiler mevcut kurgusal oyuncu/katalog eşlemesinden türetilir; eksik kişisel bilgiler uydurulmaz.

Kişi ayrıntısı ve filmografi uçlarının izin kapsamı yayın değerlendirmesine dahildir: [TMDB kişi detayı](https://developer.themoviedb.org/reference/person-details), [birleşik krediler](https://developer.themoviedb.org/reference/person-combined-credits), [Kitsu JSON:API](https://hummingbird-me.github.io/api-docs/). Bu uygulama mevcut sağlayıcı onay koşullarını kaldırmaz.

## Kapatma (Kill Switch) ve Silme Kuralları

1. Bir sağlayıcı `disabled` durumuna alındığında veya `policy_version` artırıldığında yeni canlı istekler derhal durdurulur.
2. Süresi dolan veya kapatılan kaynak alanları, görsel referansları, keşif rafları ve public profil vitrin girişleri temizlenir.
3. Kullanıcının kendi ilerlemesi, puanı ve özel notu izinli iç referans (`tombstone`) üzerinden korunur.

## Tier Listeleri ve Şablon Yetenekleri (`provider_policy`)

`allow_public_profile` alanı tier listeleri için otomatik izin vermez. Her sağlayıcı satırı aşağıdaki beş bağımsız bayrağı taşır:

| Kolon | Anlamı | `prototype` | Dış sağlayıcılar | `manual` |
| --- | --- | --- | --- | --- |
| `allow_tier_local_ref` | Yerel cihaz panosunda referans saklama | `true` | `false` (onay sonrası açılır) | Sahip kapsamıyla sınırlı |
| `allow_tier_remote_ref` | Hesap panosunda uzak referans saklama | `true` | `false` (onay sonrası açılır) | Yalnız sahip hesabı |
| `allow_tier_public_text` | Paylaşılan liste/şablonda yerelleştirilmiş başlık ve tür gösterimi | `true` | `false` | `false` (asla paylaşılmaz) |
| `allow_tier_public_poster` | Paylaşılan liste/şablonda kapak URL’si gösterimi | `true` | `false` | `false` |
| `allow_tier_template_clone` | Paylaşılan şablondan kopyalama sırasında eser referansını yeni listeye taşıma | `true` | `false` | `false` |

`purge_provider_content` çalıştığında kapatılan veya süresi dolan eserler `tier_publications` anlık görüntülerinden ve `media_ids` dizininden çıkarılır, yayın sürümü artırılır; kullanıcının özel panolarındaki sıralama iç referans / yer tutucu üzerinden korunur.
