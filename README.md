<div align="center">
  <img src="assets/icon.png" alt="Mangux Logo" width="96" height="96" />
  <h1>Mangux</h1>
  <p>
    <strong>Film, dizi, anime, manga, manhwa ve manhua için ortak keşif, fragman/kadro/bölüm puan tablosu, çevrimdışı-öncelikli kişisel takip, tier listeleri ve paylaşılabilir profil sunan mobil uygulama.</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Expo-SDK%2055-000020?style=flat-square&logo=expo&logoColor=white" alt="Expo SDK 55" />
    <img src="https://img.shields.io/badge/React%20Native-0.83-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React Native 0.83" />
    <img src="https://img.shields.io/badge/TypeScript-5.8%20Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
    <img src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20Edge-3FCF8E?style=flat-square&logo=supabase&logoColor=black" alt="Supabase" />
    <img src="https://img.shields.io/badge/SQLite-Offline--First-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite Offline-First" />
    <img src="https://img.shields.io/badge/i18n-TR%20%7C%20EN-E11D48?style=flat-square" alt="i18n TR / EN" />
    <img src="https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square" alt="GPL-3.0 License" />
  </p>
  <p>
    <a href="#uygulamadan-görüntüler">Ekran Görüntüleri</a> ·
    <a href="#öne-çıkan-özellikler">Özellikler</a> ·
    <a href="#teknoloji-yığını">Teknoloji Yığını</a> ·
    <a href="#mimari">Mimari</a> ·
    <a href="#kurulum-ve-geliştirme">Kurulum</a> ·
    <a href="#android-buildleri">Android Buildleri</a> ·
    <a href="#doğrulama-ve-testler">Testler</a> ·
    <a href="#belgeler">Belgeler</a>
  </p>
</div>

---

## Genel Bakış

**Mangux**, farklı medya türlerindeki izleme ve okuma alışkanlıklarını tek bir yerel-öncelikli (*offline-first*) Expo uygulamasında birleştirir. Kullanıcılar hesap oluşturmadan cihaz içi **SQLite** veritabanıyla anında takip başlatabilir; **Supabase** hesabı açtıklarında yerel kayıtlarını önizleyerek buluta aktarabilir, cihazlar arasında senkronize edebilir, kişisel **tier listeleri / şablonlar** oluşturabilir ve herkese açık profil ile paylaşabilir.

Uygulama, veri gizliliği, sağlayıcı lisans sınırları, hesaplar arası tam izolasyon ve deterministik ilerleme/istatistik kuralları üzerine kuruludur.

---

## Uygulamadan Görüntüler

<p align="center"><img src="docs/screenshots/current/hero-showcase.webp" alt="Mangux’un güncel Ana Sayfa, Keşfet ve tier editörü" width="100%" /></p>

29 Kasım 2026 tarihli galeri, son kaynak kodunun çalışan mobil tarayıcı görünümünden alınmıştır. Arayüz Türkçe, tema koyu/siyah/kırmızıdır. Katalog canlı kaynakları kullanır; liste ve tier örnekleri arayüzden oluşturulan yerel misafir kayıtlarıdır. Telefon çerçeveleri sunum amacıyla eklenmiştir. Bu galeri fiziksel cihaz testi kanıtı değildir.

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/current/01-home.webp" alt="Ana Sayfa" width="215" /><br /><strong>Ana Sayfa</strong><br /><sub>Öne çıkanlar ve keşif rafları</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/02-discover.webp" alt="Keşfet" width="215" /><br /><strong>Keşfet</strong><br /><sub>Kategori, tür ve sıralama</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/03-search.webp" alt="Ara" width="215" /><br /><strong>Ara</strong><br /><sub>Başlık ve kategoriyle arama</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/04-detail.webp" alt="Eser detayı" width="215" /><br /><strong>Eser detayı</strong><br /><sub>Kaynak puanı, özet ve takip</sub></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/current/05-library.webp" alt="Listeler" width="215" /><br /><strong>Listeler</strong><br /><sub>İlerleme ve hızlı işlemler</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/09-tier-editor.webp" alt="Tier listeleri" width="215" /><br /><strong>Tier listeleri</strong><br /><sub>Özelleştirilebilir katmanlar</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/06-profile.webp" alt="Profil" width="215" /><br /><strong>Profil</strong><br /><sub>Yerel özet ve paylaşım tercihleri</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/08-statistics.webp" alt="İstatistikler" width="215" /><br /><strong>İstatistikler</strong><br /><sub>Süre, hedefler ve günlük</sub></td>
  </tr>
</table>

<details>
  <summary>Ayarlar ve erişilebilirlik</summary>
  <p align="center"><img src="docs/screenshots/current/07-settings.webp" alt="Tema, dil ve erişilebilirlik ayarları" width="260" /></p>
  <p>Açık/koyu/sistem teması, zemin ve vurgu seçimi, büyük yazı, yüksek kontrast ve azaltılmış hareket.</p>
</details>

Görseller WebP olarak saklanır. [Tasarım düzeltmeleri ve doğrulama kaydı](docs/design-review.md), küçük ekran ve büyük yazı örneklerini de içerir.

## Android Buildleri

[Güncel Android ön sürümü ve tüm indirmeler](https://github.com/randombirdeveloper/mangux/releases/tag/v0.1.0-optimized.1). Paketler test imzalıdır.

`npm run build:android`, `.env` ve süreç ortamındaki istemci yapılandırmasıyla production/remote release derlemeleri üretir. JDK, Android SDK ve NDK kurulumu gerekir. Katalog/Supabase istemci değerleri eksikse derleme başlamaz. Ayrıcalıklı sunucu anahtarları istemciye konmaz.

Yerel çıktılar `releases/v0.1.0-optimized/` altında saklanır:

| Dosya | Kullanım |
| --- | --- |
| [ARM64 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-arm64-v8a-release.apk) | Güncel Android telefonların çoğu |
| [ARMv7 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-armeabi-v7a-release.apk) | 32 bit ARM cihazlar |
| [x86_64 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-x86_64-release.apk) | x86_64 Android emülatörleri ve cihazları |
| [Universal APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-universal-release.apk) | Desteklenen mimariler için tek dosya |
| [AAB](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-release.aab) | Mağazada cihaz başına paket oluşturma girdisi |
| `SHA256SUMS.txt` / `manifest.json` | Dosya bütünlüğü ve boyut kaydı |

R8 kod küçültme, kaynak küçültme, Hermes, JavaScript/native kütüphane sıkıştırması ve yalnız kullanılan ikon ailesi uygulanır. ABI başına APK, universal APK’dan daha küçüktür. AAB dosya boyutu, cihazın indirme veya kurulum boyutu değildir. Ölçümler [Android release raporunda](docs/android-release.md) bulunur.

Yerel çıktılar mevcut test imzasını kullanır; mağazaya yayımlanmış yeni sürüm değildir. Dağıtım ve mevcut kurulumları güncelleme için sürüm kodu ile kalıcı yayın imzası ayrıca yönetilmelidir. iOS derlemesi macOS/Xcode ve uygun imzalama ortamı gerektirir.

---

## Öne Çıkan Özellikler

### 6 Medya Türünde Ortak Keşif, Zengin Eser Detayı ve Takip
- **Çoklu kaynak canlı katalog:** Politika ve kota korumalı sunucu adaptörleriyle film ve dizilerde **TMDB**, anime ve manga ailesinde **Kitsu** (`no-store`), manga/manhwa/manhua tarafında **MangaUpdates** (`no-store`) desteği.
- **Fragman izleme (Gömülü + Harici):** Film, dizi ve animelerde uygulama içi gömülü YouTube/Vimeo oynatıcı (`react-native-webview` / web `<iframe>`, `youtube-nocookie.com`), çoklu fragman seçici ve tek dokunuşla **YouTube’da aç** yedeği.
- **Oyuncu / seslendirmen ve karakter kadrosu:** Özetin hemen altında portreli yatay `FlatList` kadro şeridi, karakter adları, dizilerde bölüm sayısı, animelerde seslendirme dili rozeti (`JP`/`EN`) ve **Tümünü gör** tam kadro sayfası.
- **Bölüm bazlı puanlar ve 7 kademeli puan tablosu:** Dizi ve puanlı animelerde *Başyapıt (9,7+)*, *Efsane (9,0–9,6)*, *Harika (8,0–8,9)*, *İyi (7,0–7,9)*, *Orta (6,0–6,9)*, *Kötü (5,0–5,9)* ve *Berbat (<5,0)* renk kademeleriyle Sezon × Bölüm matrisi, tek sezonluk kompakt ızgara, sezon ortalamaları, `(i)` eşik bilgisi, spoiler korumalı bölüm inceleyici ve bölüm satırı puan rozetleri. Puan sağlamayan kaynaklarda tablo boş kalmak yerine temiz biçimde gizlenir.
- **Türe özgü ilerleme modeli:** Film için ikili tamamlama; dizi ve anime için sezon/bölüm, özel bölüm (*special/OVA*), *buraya kadar işaretle* ve spoiler kontrollü birim listesi; manga, manhwa ve manhua için chapter/cilt, kesirli chapter (ör. `12.5`) ve bilinmeyen toplam (`null`) desteği.
- **Tekrar turları ve geri alma:** Yeniden izleme turları (`run_id`) geçmişi koruyarak ayrı sayılır; geri alma yalnızca ilgili katkıyı tersine çevirir.
- **Kişisel alanlar, koleksiyon etiketleri ve elle ekleme:** `0–10` yarım adımlı puan (iç ölçek `0–100` / `null`), favori, özel not, vitrin seçimi, başlangıç/özel koleksiyon etiketleri (`local_entry_tags`), çoklu seçimle toplu etiket ve durum güncelleme, “Şimdi ne izlesem?” yerel seçicisi ve katalogda bulunmayan eserler için 6 türü de kapsayan özel manuel ekleme.
- **Büyük kitaplık performansı & doğrulanmış yayın takvimi:** `limit/offset` tabanlı sayfalı okuma, SQL düzeyinde sayaçlar ve akıllı filtreler (`unfinished`, `stale`), ortak TanStack Query detay/tembel IMDb yüklemesi, üst üste yenilemelerde eski yanıt koruması ve yalnız sağlayıcıdan gelen doğrulanmış tarihlerle çalışan yayın takvimi + isteğe bağlı hatırlatıcı tercihleri.
- **İptal edilebilir arama:** ~300 ms debounce, `AbortSignal` iptali, kategori/sorgu bazlı cursor anahtarı, Türkçe `I/İ/ı/i` duyarlı indeksleme ve çevrimdışı kitaplık arama yedeği.

### Çevrimdışı-Öncelikli (Offline-First) Mimari & Senkron
- **Misafir modu:** Hesap veya internet gerekmeden `expo-sqlite` (`mangux.db`) üzerinde tam takip ve istatistik.
- **Önizlemeli misafir aktarımı:** Hesap girişinde yerel kayıtlar otomatik taşınmaz; yeni kayıtlar, eşleşmeler ve çakışmalar önizlenir, sunucu onayı olmadan cihaz kaydı silinmez.
- **Hesap kapsamlı Outbox & Çakışma çözümü:** Yerel görünüm ve gönderim kuyruğu tek SQLite transaction içinde yazılır; uzak RPC'ler `action_id` / `operation_id` ve revizyon kontrolüyle idempotent işlenir.
- **Kapsam izolasyonu:** Çıkış ve hesap değişiminde Query önbelleği, aktif istekler ve bekleyen kuyruk kapsama göre ayrılır; `Beni Hatırla` açıkken oturum `expo-secure-store`, kapalıyken yalnızca süreç belleğinde tutulur.

### Tier Listeleri ve Yeniden Kullanılabilir Şablonlar
- **Esnek pano editörü:** Varsayılan `S/A/B/C/D` katmanlarla başlar; pano başına `1–20` özelleştirilebilir katman (ad, tema renk anahtarı, sıra) ve `0–150` eser destekler.
- **Sürükle-bırak ve erişilebilirlik:** `react-native-gesture-handler` + `Reanimated` ile UI iş parçacığında sürükle-bırak, kenarda otomatik kaydırma, tek adım geri alma ve ekran okuyucu / klavye eşdeğeri kart menüsü.
- **Paylaşım ve şablon klonlama:** Yayım öncesi önizleme, `private` / `public` kontrolü, `/t/<shareId>` ve `/templates/<shareId>` derin bağlantıları, içerik bildirimi ve yazar engelleme.

### Paylaşılabilir Profil, İstatistikler ve Veri Yaşam Döngüsü
- **Gizlilik öncelikli açık profil:** Profiller gizli başlar; kullanıcı benzersiz `@handle`, en fazla 6 izinli eserlik vitrin ve 3 sabitlenen tier yayını seçer.
- **Web SSR fallback & Derin bağlantılar:** Uygulama kurulu olmayan cihazlar için Edge tabanlı salt okunur HTML/JSON görünümleri (`/u/<handle>`, `/t/<shareId>`, `/templates/<shareId>`), `no-store` / `noindex` başlıkları ve `.well-known` (`AASA` + `assetlinks.json`) manifestleri.
- **Gelişmiş CSV içe aktarma & Hesap verisi:** Dosya seçici (`web` + taşınabilir port), etkileşimli sütun eşleme (`status`, `score`, `progress`, `privateNote`, `tags`), çakışma önizlemesi ve atla/güncelle politikasıyla CSV içe aktarma; hesap verisi dışa aktarma ve durum takip token'lı hesap silme akışı.
- **İzleme/okuma günlüğü & isteğe bağlı aylık hedefler:** Geri alınan ve silinen eylemleri hariç tutan günlük etkinlik takvimi, aylık özet, yıllık rapor ve isteğe bağlı aylık film/bölüm/chapter hedefleri.

### Tema, Yerelleştirme ve Erişilebilirlik
- **Özelleştirilebilir görünüm:** `dark`, `light`, `system` modları; 4 zemin (`black #0B0B0F`, `graphite #20232B`, `cloud #EEF3F8`, `light #FFFFFF`) ve 4 vurgu rengi (`red`, `blue`, `cyan`, `orange`).
- **UI-thread animasyonlar:** Reanimated ile çalışan *snake* alt çubuk sekme göstergesi; **Reduce Motion** açıkken anlık geçiş.
- **Erişilebilirlik & i18n:** Yüksek kontrast modu, büyük metin uyumu, ekran okuyucu etiketleri ve 13 namespace'te tam doğrulanmış **Türkçe (`tr`)** ve **İngilizce (`en`)** sözlükler.

---

## Teknoloji Yığını

| Katman | Teknolojiler |
| --- | --- |
| **Mobil & Yönlendirme** | Expo SDK `55`, React Native `0.83.10`, React `19.2`, Expo Router `55` (Stack + özelleştirilebilir JS Tabs), Expo Dev Client, Expo Linking |
| **UI & Animasyon** | Semantik tema token'ları (WCAG onaylı 7 kademeli puan paleti dahil), headless UI primitive'leri, React Native Reanimated `4.2`, React Native Gesture Handler `2.30`, React Native Worklets `0.7`, React Native WebView (gömülü fragman oynatıcı), Expo Image, Expo Haptics, Vector Icons |
| **Durum & Yerel Veri** | Zustand `5` (tercihler ve oturum UI durumu), TanStack Query `5` (ortak sunucu okuması ve önbellek), Expo SQLite `55` (şema `v5`: sayfalı kitaplık, etiketler, hedefler, hatırlatıcılar, tier panoları ve outbox), Expo SecureStore, AsyncStorage, NetInfo |
| **Tip Güvenliği & Sözleşme** | TypeScript `5.8` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Zod `3.24` (çalışma zamanı doğrulama), Postgres şemasından üretilen Supabase tipleri |
| **Yerelleştirme (i18n)** | `i18next 24`, `react-i18next 15`, `expo-localization`, 13 tipli TR/EN JSON namespace ve CI anahtar/interpolation doğrulaması |
| **Backend & Sunucu** | Supabase Auth, Supabase Postgres (RLS, RPC, FTS + `pg_trgm`, 10 SQL migration), Supabase Edge Functions (Deno), `catalog-api`, `catalog-worker`, `public-profile`, `public-tiers`, `account-lifecycle` |
| **Test, Kalite & CI** | Jest `29` + `ts-jest` (39 dosya / 395 test), pgTAP (`supabase test db`), Maestro E2E akışları (8 senaryo), yerel performans kıyaslama (`benchmark-performance.mjs`), `ManagedObservabilitySink`, ESLint `9`, GitHub Actions CI, EAS Build |

---

## Mimari

```mermaid
flowchart LR
  App["Expo App (iOS & Android)<br/>Expo Router · Zustand · TanStack Query"]
  SQLite[("Yerel SQLite<br/>Kitaplık · Tier Panoları · Outbox")]
  Auth["Supabase Auth"]
  DB[("Supabase Postgres<br/>RLS · RPC · FTS / pg_trgm")]
  CatalogAPI["Edge: catalog-api"]
  CatalogWorker["Edge: catalog-worker"]
  PublicProfile["Edge: public-profile<br/>HTML/JSON + .well-known"]
  PublicTiers["Edge: public-tiers<br/>HTML/JSON + Moderasyon"]
  Lifecycle["Edge: account-lifecycle"]
  Providers["İzinli Sağlayıcı API'leri<br/>(Politika & Kota Korumalı)"]
  Web["HTTPS Ziyaretçi<br/>/u/:handle · /t/:id · /templates/:id"]

  App <--> SQLite
  App --> Auth
  App <--> DB
  App --> CatalogAPI
  CatalogAPI --> DB
  CatalogWorker --> Providers
  CatalogWorker --> DB
  Web --> PublicProfile
  Web --> PublicTiers
  PublicProfile --> DB
  PublicTiers --> DB
  Lifecycle --> DB
```

### Katman Sınırları
Uygulama katmanları tek yönlü bağımlılık kuralıyla ayrılır:

```text
Expo Rotası (src/app) → Feature Ekranı → Kullanım Senaryosu Hook'u → Repository Arayüzü → SQLite / Supabase Adaptörü
```

- Bileşenler doğrudan kaynak API'sine veya Supabase tablolarına erişmez.
- Dışarıdan gelen tüm veriler `unknown` olarak alınıp **Zod** şemalarıyla doğrulanır.
- Modüller arası import'lar `@/*` → `src/*` alias'ı üzerinden, modül içi import'lar kısa göreli yollarla yapılır.

### Proje Yapısı

```text
mangux/
├── src/
│   ├── app/                      # Expo Router rotaları ((tabs), media, auth, profile, tier-lists, tier-templates, u, t, templates)
│   ├── components/               # Paylaşılan UI (bottom-bar, head-bar, media-card, media-carousel, storage-error-banner, ui/)
│   ├── features/                 # Alan modülleri: auth, catalog, discover, library, profile, search, settings, stats, tier-lists
│   ├── i18n/locales/{tr,en}/     # 13 tipli Türkçe ve İngilizce çeviri namespace'i
│   ├── lib/                      # config, media, network, observability, query, storage, supabase (üretilen DB tipleri)
│   ├── theme/                    # Semantik renk/yüzey/vurgu/kontrast token'ları
│   └── __tests__/                # Uçtan uca kabul ve rota parametre testleri
├── supabase/
│   ├── functions/
│   │   ├── _shared/              # Ortak katalog adaptörleri (TMDB, Kitsu, MangaUpdates), politika matrisi, rate limiter, env
│   │   ├── catalog-api/          # Katalog arama, keşif, raf ve zenginleştirilmiş detay (fragman, kadro, bölüm puanı) uçları
│   │   ├── catalog-worker/       # İzinli katalog indeksleme ve yenileme işçisi
│   │   ├── public-profile/       # Açık profil SSR HTML/JSON ve .well-known manifestleri
│   │   ├── public-tiers/         # Paylaşılan tier listesi/şablon HTML/JSON, bildirim ve engelleme
│   │   └── account-lifecycle/    # Hesap dışa aktarma ve silme yaşam döngüsü işçisi
│   ├── migrations/               # 12 artımlı Postgres şema, RLS, RPC, tier listesi ve detay zenginleştirme migration'ı
│   └── tests/                    # pgTAP veritabanı RLS/RPC testleri ve Edge Function testleri
├── .maestro/                     # 9 mobil E2E test akışı (büyük kitaplık ve benchmark dahil)
├── docs/                         # Web kapsamı, sağlayıcı izin matrisi, ölçüm protokolü, sürüm runbook'u, ekran görüntüleri
├── scripts/                      # Kod kuralları, i18n tutarlılık, yerel benchmark ve varlık üretim betikleri
└── assets/                       # Uygulama ikonu, adaptive icon ve splash varlıkları
```

---

## Kurulum ve Geliştirme

### Gereksinimler
- **Node.js** `22+` ve `npm`
- Mobil geliştirme için **Xcode** (iOS) veya **Android Studio** (Android)
- Yerel veritabanı ve Edge Function testi için isteğe bağlı **Supabase CLI** ve **Docker**

### 1. Projeyi Klonla ve Bağımlılıkları Kur

```bash
git clone https://github.com/randombirdeveloper/mangux.git
cd mangux
npm install
```

### 2. Ortam Değişkenlerini Hazırla

```bash
cp .env.example .env
```

Varsayılan yapılandırma (`EXPO_PUBLIC_CATALOG_MODE=prototype`), harici API anahtarı veya Supabase kurulumu gerektirmeden yerel kurgusal katalog ve cihaz içi SQLite ile hemen çalışır.

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | `development` | Ortam profili (`development`, `staging`, `production`) — `app.config.ts` paket/scheme eşlemesini belirler |
| `EXPO_PUBLIC_CATALOG_MODE` | `prototype` | Katalog modu (`prototype` veya uzak katalog API'si) |
| `EXPO_PUBLIC_TMDB_MODE` | `disabled` | TMDB sağlayıcı durumu (lisans ve sunucu anahtarı onayına kadar kapalı tutulur) |
| `EXPO_PUBLIC_APP_SCHEME` | `mangux-dev` | Derin bağlantı URL şeması |
| `EXPO_PUBLIC_SUPABASE_URL` | *(boş)* | Supabase proje URL'i |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | *(boş)* | İstemci tarafı Supabase publishable anahtarı |
| `EXPO_PUBLIC_CATALOG_API_URL` | *(boş)* | Katalog Edge API adresi |
| `EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL` | `https://mangux.app` | Açık profil, tier ve Universal/App Links alan adı |
| `EXPO_PUBLIC_ACCOUNT_DELETION_URL` | *(boş)* | Hesap silme durumu / dış yönlendirme adresi |
| `EXPO_PUBLIC_TIER_SHARING_ENABLED` | `true` | İstemci tarafı tier paylaşım özellik bayrağı |
| `EXPO_PUBLIC_PUBLIC_TIERS_API_URL` | *(boş)* | Paylaşılan tier listesi/şablon Edge API adresi |

### 3. Uygulamayı Başlat

```bash
npm start            # Expo geliştirme sunucusu
npm run android      # Android emülatör / cihaz
npm run ios          # iOS simülatör / cihaz
npm run web          # Tarayıcı UI önizlemesi (oturum içi bellek SQLite)
npm run screenshots  # Çalışan localhost:8081 üzerinden güncel galeri
```

Görsel betiği yeni bir tarayıcı oturumu açar; arayüzden yerel takip ve tier örnekleri oluşturur. Ham görüntüler `screenshots/current/`, telefon çerçeveli WebP görselleri `docs/screenshots/current/` altına yazılır. Windows’ta kurulu Chrome, diğer ortamlarda `npx playwright install chromium` ile kurulan tarayıcı kullanılır.

### 4. Yerel Supabase (İsteğe Bağlı)

```bash
supabase start       # Yerel Postgres, Auth ve Edge çalışma ortamı
npm run db:test      # pgTAP RLS ve RPC test paketi
npm run db:types     # Postgres şemasından database.types.ts üretimi
```

---

## Doğrulama ve Testler

Tek komutla tüm statik denetimleri ve Jest test paketini çalıştırabilirsiniz:

```bash
npm run verify
```

Son doğrulama: 40 dosyada 426 test, uygulama/Edge TypeScript, ESLint, kaynak kuralları ve 13 namespace için TR/EN uyumu geçti. Fiziksel Android/iOS ve VoiceOver/TalkBack kabulü ayrıca izlenir.

| Komut | Ne Yapar? |
| --- | --- |
| `npm run typecheck` | Uygulama kaynak kodu için katı TypeScript kontrolü (`tsc --noEmit`) |
| `npm run typecheck:edge` | Supabase Edge Functions için tip kontrolü |
| `npm run lint` | ESLint 9 kod kalitesi denetimi |
| `npm run check:rules` | Proje mimari ve kod kuralları doğrulaması (`scripts/check-code-rules.mjs`) |
| `npm run check:i18n` | TR/EN çeviri anahtarı, değişken ve çoğul tutarlılığı (`scripts/check-i18n.mjs`) |
| `npm test` | 40 Jest birim, entegrasyon, Edge ve uçtan uca kabul test dosyası — 426 test (`jest --runInBand`) |
| `node scripts/benchmark-performance.mjs` | 1500 kitaplık kaydı, 5000 birim ilerlemesi ve 150×20 tier panosu için yerel SQLite/arama/tier kıyaslaması |
| `npm run export:web` | Metro web bundle üretimi (`dist/`) doğrulaması |
| `npm run db:test` | 2 pgTAP dosyasında 172 RLS/RPC veritabanı doğrulaması (`supabase test db`) |
| `npm run db:types` | Supabase şemasından `src/lib/supabase/database.types.ts` üretimini yeniler |

### Otomasyon ve CI Kapsamı
- **GitHub Actions (`.github/workflows/ci.yml`):** Her push ve PR'da `verify` (`typecheck`, `typecheck:edge`, `lint`, `check:rules`, `check:i18n`, Maestro YAML doğrulaması, `benchmark-performance.mjs`, `test`, `export:web`) ve `supabase-db` (`supabase start`, `supabase test db`, `database.types.ts` şema drift kontrolü) işlerini, elle tetiklendiğinde ise Android emülatör üzerinde Maestro kabul işini (`android-maestro-acceptance`) çalıştırır.
- **Maestro E2E (`.maestro/`):** Misafir çevrimdışı takip, arama iptali, tema/dil/erişilebilirlik, oturum & misafir aktarımı, devam et & geçmiş, senkron çakışması & hesap yaşam döngüsü, tier listeleri ve büyük kitaplık/kıyaslama senaryosu ve büyük yazı/form/onay erişilebilirliği için 9 uçtan uca mobil akış içerir.

---

## Belgeler

| Belge | İçerik |
| --- | --- |
| [plan.md](plan.md) | Ürün kapsamı, ekran davranışları, takip/istatistik sözleşmesi, tier listeleri ve yayın kararı |
| [architecture.md](architecture.md) | Sistem mimarisi, Postgres & SQLite şeması, katalog/cache bütçesi, RLS ve senkron tasarımı |
| [road.md](road.md) | Aşama 0–5 ve tier listesi teslim durumu, çıkış kanıtları ve açık bağımlılıklar |
| [research.md](research.md) | Dış katalog sağlayıcı araştırması ve veri kullanım kararları |
| [docs/android-release.md](docs/android-release.md) | Mimariye özel buildler, boyut ölçümleri ve doğrulama |
| [docs/design-review.md](docs/design-review.md) | Tasarım düzeltmeleri ve görsel kabul kaydı |
| [docs/web-scope.md](docs/web-scope.md) | Herkese açık profil / tier web fallback yüzeyi, `.well-known` manifestleri ve Expo Web kapsamı |
| [docs/provider-policy-matrix.md](docs/provider-policy-matrix.md) | Sağlayıcı bazlı saklama, görsel, indeksleme, atıf ve kill-switch politika matrisi |
| [docs/measurement-protocol.md](docs/measurement-protocol.md) | Referans cihaz, soğuk açılış, arama gecikmesi ve kare süresi ölçüm protokolü |
| [docs/release-and-restore-runbook.md](docs/release-and-restore-runbook.md) | Sürüm dağıtımı, geri alma ve yedekten dönüş operasyon el kitabı |
| [.maestro/README.md](.maestro/README.md) | Maestro mobil E2E test akışlarının çalıştırılması |

---

## Lisans

Bu proje **GNU General Public License v3.0** ile lisanslanmıştır. Ayrıntılar için [LICENSE](LICENSE) dosyasına bakabilirsiniz.
