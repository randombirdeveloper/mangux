# Android release ve güncel galeri

29 Kasım 2026. Son çalışma ağacından yerel release çıktıları üretildi. Paketler production/remote istemci yapılandırmasını kullanır. Sunucu anahtarları derlemeye eklenmedi.

## Çıktılar

Yerel dosyalar `releases/v0.1.0-optimized/` altındadır ve üretilen klasör Git dışında tutulur. APK, AAB ve bütünlük kayıtları [GitHub ön sürümünün](https://github.com/randombirdeveloper/mangux/releases/tag/v0.1.0-optimized.1) ekleridir. Bu, mağaza yayını değildir. APK içindeki sürüm `0.1.0`, sürüm kodu `1` olarak korunmuştur; GitHub etiketi optimize edilmiş test derlemesini ayırır.

| Dosya | Bayt | MiB | Mimari |
| --- | ---: | ---: | --- |
| `mangux-v0.1.0-arm64-v8a-release.apk` | 22.211.243 | 21,18 | arm64-v8a |
| `mangux-v0.1.0-armeabi-v7a-release.apk` | 21.225.279 | 20,24 | armeabi-v7a |
| `mangux-v0.1.0-x86_64-release.apk` | 22.733.305 | 21,68 | x86_64 |
| `mangux-v0.1.0-universal-release.apk` | 36.187.525 | 34,51 | Üç mimari birlikte |
| `mangux-v0.1.0-release.aab` | 54.585.722 | 52,06 | Üç mimari birlikte |

MiB = 1.048.576 bayt. AAB, mağazanın cihaz başına APK üretmek için kullandığı girdidir; AAB boyutu cihazın indirme veya kurulum boyutu değildir. `SHA256SUMS.txt` ve `manifest.json` her dosyanın SHA-256 değerini ve boyutunu içerir.

## Boyut kararları

- Mevcut R8 küçültme, kaynak küçültme, Hermes, PNG optimizasyonu, JavaScript paketi sıkıştırması ve native kütüphane sıkıştırması korundu. Ayarlar yerel Expo config plugin ile prebuild sonrasında da uygulanır.
- Uygulamadaki Ionicons importları doğrudan `@expo/vector-icons/Ionicons` modülüne bağlandı. Böylece kullanılmayan diğer vector-icons aileleri pakete alınmaz. Test mock’ları aynı girişe taşındı.
- Önceki universal APK 44.887.540 bayttı. Yeni universal APK 36.187.525 bayt: **%19,38 daha küçük**. Eski dosyada bulunan eksik x86 kütüphane kümesi yeni universal pakette yoktur. Üç hedef mimarinin her birinde uygulamanın native modülü bulunur.
- Önceki universal pakette 33 font, toplam 9.479.520 sıkıştırılmış bayt bulunuyordu. Yeni pakette 15 font ve 7.652.548 sıkıştırılmış bayt var. Expo Router / Expo Symbols bağımlılığının kullandığı Material Symbols fontları korundu.
- Deneysel tree-shaking dışa aktarımı bu font kümesini azaltmadı; deneysel bayraklar teslim edilen build tarifine alınmadı.
- Ek `proguard-android-optimize.txt` denemesi emülatörde Expo Image tür dönüşümünü ve SQLite başlatmayı bozdu. **Standart `proguard-android.txt` kullanıldı**; kod ve kaynak küçültme açık kaldı. Son paketle SQLite kaydı ve soğuk açılışta kalıcılık doğrulandı. İşlevler boyut uğruna çıkarılmadı.

## Tekrar üretme

```bash
npm ci
npm run build:android
```

Node.js 22+, JDK ve Android SDK/NDK gerekir. Bu oturumda JDK 21, Gradle 9, Android SDK/Build Tools 36 ve NDK 27.1.12297006 kullanıldı. `.env` veya süreç ortamında katalog API adresi, Supabase URL’si ve publishable istemci anahtarı bulunmalıdır.

Betik önce ABI bölmeli üç APK’yı üretip kopyalar. Ardından bölmeleri kapatarak universal APK ve AAB üretir. Android Gradle Plugin, bölmeli APK kaynaklarını aynı adımda AAB’ye dönüştüremediği için bu adımlar ayrıdır. Son aşama tamamlanmadan yeni bütünlük manifesti yazılmaz.

APK’lar ve AAB **mevcut Android Debug/test sertifikasıyla** imzalandı. Mağaza dağıtımı veya kalıcı güncelleme zinciri için kullanıcıya ait yayın anahtarı ve sürüm kodu yönetimi gerekir. İmzalama anahtarı ve parolası kaynak depoya eklenmedi.

## Doğrulama

- `npm run verify`: 40 Jest dosyasında 426 test, uygulama/Edge TypeScript, lint, kaynak kuralları ve TR/EN uyumu geçti.
- Dört APK’nın `apksigner verify` doğrulaması ve `zipalign -c -P 16 4` arşiv hizalama kontrolü geçti. Bu kontrol fiziksel 16 KiB cihaz testi değildir.
- APK ve AAB ZIP içeriklerinde mimari kümeleri kontrol edildi. Mimariye özel APK’lar yalnız kendi ABI’sini taşır; universal APK ve AAB yalnız `armeabi-v7a`, `arm64-v8a`, `x86_64` içerir.
- Beş dosyanın tamamı bütünlük manifestindeki SHA-256 değerleriyle eşleşti.
- Android API 35 x86_64 emülatörde release APK kuruldu ve canlı katalog açıldı. Normal eser detayından listeye ekleme, listede görünme ve uygulama süreci kapatılıp açıldıktan sonra SQLite kaydının korunması geçti.
- Universal APK aynı emülatöre güncelleme olarak kuruldu ve açıldı. Fiziksel ARMv7/ARM64 cihaz testi, iOS build’i ve mağaza yayını bu yerel doğrulamanın kapsamında değildir.

[Native release ekran kaydı](screenshots/current/android-release-smoke.png), İngilizce emülatördeki yerel listeyi gösterir. Bu kayıt README galerisindeki Türkçe tarayıcı görüntülerinden ayrıdır.

## Galeri

`npm run screenshots`, çalışan `http://localhost:8081` önizlemesinde yeni bir tarayıcı oturumu açar. Arayüzden canlı katalog araması, yerel takip ve tier örnekleri oluşturur. Dokuz ekran 390 × 844 mantıksal pikselde, 2× ölçekte alınır. Ham görüntüler `screenshots/current/`, telefon çerçeveli WebP çıktıları `docs/screenshots/current/` altındadır.

Telefon çerçeveleri HTML/CSS ile gerçek görüntülerin çevresine eklenir; ekran içerikleri yeniden çizilmez. Dokuz çerçeveli ekran ve vitrin görselinin toplamı **985.860 bayt**. Önceki README’deki 20 PNG toplamı 3.925.085 bayttı; yeni galeri **%74,88 daha az görsel verisi** yükler. Eski görseller diğer belgelerin geçmiş kayıtlarını korumak için silinmedi.

Windows’ta kurulu Chrome kullanılır. Diğer ortamlarda `npx playwright install chromium` gerekir. Başka bir önizleme adresi için:

```bash
node scripts/capture-showcase.mjs http://localhost:8081
node scripts/render-showcase.mjs
```

Canlı sağlayıcı içerikleri ve sıralamaları zamanla değişir. Kişisel hesapla giriş yapılmaz; örnek kayıtlar yalnız geçici tarayıcı oturumundaki misafir verileridir. Görsel çekimi paylaşım/yayın eylemini tetiklemez.
