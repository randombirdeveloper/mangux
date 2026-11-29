# Tasarım düzeltmeleri ve doğrulama

29 Kasım 2026. Bu çalışma, mevcut çalışma ağacındaki tasarımı ve ürünün [plan.md](../plan.md) içindeki mobil kapsamını esas alır. Önceden var olan hesap, katalog ve veri değişiklikleri korunmuştur.

## Uygulanan düzeltmeler

| Alan | Sorun | Son davranış |
| --- | --- | --- |
| Ortak Sheet ve Dialog | Klavye için ayrılmış yer yoktu; Dialog uzun içeriği kaydıramıyordu. | Platformun KeyboardAvoidingView bileşeni kullanılır. İçerik kullanılabilir yüksekliğe sığar ve kaydırılır; kaydetme/onay eylemleri ayrı alanda kalır. Safe area, erişilebilir geri hareketi ve Reduce Motion korunur. Sheet genişliği 640, Dialog genişliği 440 mantıksal piksel ile sınırlıdır. |
| Tipografi | Başlık ve kart yazıları uygulama yazı ölçeğini ayrıca sınırlıyordu; profil metrikleri sabit yazı boyutları kullanıyordu. | Mevcut tema tipografi rolleri kullanılır. Gezinme etiketleri sarılabilir. Profil metrikleri dar ekranda veya büyük yazıda alt alta gelir. Kart başlıkları iki satır kullanabilir; ilerleme metni sarılır. |
| Kontrast ve anlam | Tehlikeli butonun metni seçili vurgu rengine bağlıydı. Açık temada detay metni doğrudan görselin üzerinde kalıyordu. | Tehlikeli eylem danger rengini kullanır. Detay başlığı ve metadata opak tema zemini üzerinde gösterilir. İkincil metinlerin gerçek panel zeminleri ve danger metni için 4,5:1 alt sınırı test edilir. |
| Ortak yerleşim | Keşfet grid hesabı pencere genişliğini kullanırken bazı ekranlar içerik genişliğini sınırlıyordu. | Keşfet, Ara, Listeler, Profil, Ayarlar, detay ve üst çubuk aynı içerik genişliği ve kenar boşluklarını kullanır. Keşfet sütun sayısı, uygulama/sistem yazı ölçeğine ve kullanılabilir alana göre azalır. Tek sütunda FlatList columnWrapperStyle verilmez. |
| Ana Sayfa | Büyük yazıda carousel üst etiketleri başlık ve metadata ile çakışıyordu. | Etiket ve gövde normal yerleşim akışındadır. Kart yüksekliği minimumdur; içerik gerektiğinde kartı büyütür. |
| Dokunma ve geri bildirim | Küçük buton, gösterge, renk seçimi ve kompakt anahtarların bazıları 44 pikselin altındaydı. Toast metni iki satırda kesiliyordu. | Etkilenen ortak kontrollerin dokunma alanları en az 44 × 44 mantıksal pikseldir. Renk seçimleri ve bölüm eylemleri sarılabilir. Toast metni ve eylemi dar alanda sarılır. |

Yeni katalog, durum veya veri katmanı eklenmedi. Mevcut boş, kısmi hata, çevrimdışı, yeniden deneme ve takip akışları kullanıldı.

## Otomatik kontroller

- `npm.cmd run verify`: uygulama ve Edge TypeScript kontrolleri, ESLint, kaynak kuralları, TR/EN anahtar uyumu ve 40 test dosyasındaki 426 test geçti.
- `npm.cmd run export:web`: Metro web çıktısı başarıyla üretildi.
- Responsive yerleşim testleri 240–1920 genişlikleri, 1 / 1,15 / 1,3 / 2 yazı ölçekleri, dar ekranda sütun azaltma, geniş ekranda içerik sınırı ve geçersiz ölçümleri kapsar.
- Tema testleri koyu/açık zemin, dört vurgu rengi ve yüksek kontrast kombinasyonlarında metin/panel kontrastını doğrular.
- Yeni `.maestro/09-design-accessibility.yaml` iki YAML belgesi olarak ayrıştırıldı. Mobil cihazda henüz çalıştırılmadı.

## Tarayıcı doğrulaması

Yerel Expo geliştirme sunucusunda, kurgusal katalogla normal rotalar açıldı. Chrome headless ve geçici Playwright 1.65.1 kullanıldı; proje bağımlılıklarına tarayıcı paketi eklenmedi.

| Pencere | Dil | Görünüm | Yazı | Ek tercihler |
| --- | --- | --- | --- | --- |
| 390 × 844 | EN | Koyu | Standart | Mavi vurgu, azaltılmış hareket |
| 320 × 568 | TR | Açık | Çok büyük | Mavi vurgu, yüksek kontrast, azaltılmış hareket |
| 768 × 1024 | TR | Koyu | Standart | Mavi vurgu, azaltılmış hareket |
| 1280 × 900 | EN | Açık | Standart | Mavi vurgu, azaltılmış hareket |

Her satırda Ana Sayfa, Keşfet, Ara, Listeler, eser detayı, Profil ve Ayarlar açıldı; elle ekleme paneli de kontrol edildi. Bu 32 görünümde sayfa düzeyinde yatay taşma veya JavaScript çalışma zamanı hatası bulunmadı. Son kompakt anahtar düzeltmesi ayrıca dört genişlikte doğrulandı. Klavyeyle seçilen butonda tarayıcının görünür odak çizgisi korundu.

Normal arayüzden şu akışlar geçti:

1. Boş elle ekleme formunu gönderme, panelin açık kalması, uzun başlık ve süre girme, 320 × 360 pencerede kaydetme eylemine erişme ve kaydetme.
2. Listeden filmi tamamlanmış işaretleme ve Toast içinden geri alma.
3. Takip editöründen iç içe silme onayı açma, Tab odağının aktif modal içinde kalması, 320 × 280 pencerede onay/iptal eylemlerine erişme, iptal ve Escape ile editörü kapatma.
4. Ara sekmesinde İstanbul sorgusu, sonuçtan normal eser detayına geçiş ve takibe alma.
5. Liste içinde eşleşmeyen sorgunun filtrelenmiş boş görünümü açması.
6. Ayarlar içinden çok büyük yazı seçimi ve panelin kapanması.

### Görsel kayıtlar

Önce/sonra karşılaştırmaları 390 × 844, EN, standart yazı ve varsayılan koyu/kırmızı görünümde alındı. Diğer kayıtlar yukarıdaki stres senaryolarını gösterir. Bunlar tarayıcı görüntüleridir; cihaz çerçevesi eklenmemiştir.

| Kayıt | Görsel |
| --- | --- |
| Ana Sayfa, önce / sonra | [Önce](screenshots/design-fixes/home-before-390.png) · [Sonra](screenshots/design-fixes/home-after-390.png) |
| Keşfet, önce / sonra | [Önce](screenshots/design-fixes/discover-before-390.png) · [Sonra](screenshots/design-fixes/discover-after-390.png) |
| Dar ekran, Türkçe ve çok büyük yazı | [Elle ekleme](screenshots/design-fixes/manual-tr-320-large.png) · [Detay](screenshots/design-fixes/detail-tr-320-large.png) · [Profil](screenshots/design-fixes/profile-tr-320-large.png) · [Ayarlar](screenshots/design-fixes/settings-tr-320-large.png) |
| Kısa pencere | [320 × 360 form](screenshots/design-fixes/manual-en-320x360-large.png) · [320 × 280 onay](screenshots/design-fixes/dialog-en-320x280-large.png) |

## Açık cihaz kabulü

Bu oturumda `adb devices` bağlı cihaz göstermedi. Fiziksel Android/iOS, yerel yazılım klavyesi, VoiceOver/TalkBack, işletim sistemi yazı ölçeği ve cihaz safe area davranışı doğrulanmış sayılmaz. Tarayıcı pencere yüksekliğini azaltmak gerçek klavye kabulünün yerine geçmez. Expo Web'in bellek içi depolaması da SQLite yeniden açılış kanıtı değildir; [web kapsamı](web-scope.md) korunur.

İki platformda [ölçüm protokolündeki](measurement-protocol.md) cihazlarla `.maestro/03-theme-language-accessibility.yaml` ve `.maestro/09-design-accessibility.yaml` çalıştırılmalıdır. Yeni senaryo İngilizce cihaz dili varsayar ve özel bir misafir film kaydı oluşturur. Ayrıca yatay yön, sistemden büyük yazı, ekran okuyucuyla modal odağı/geri dönüş, alt gezinme ve klavye açıkken son form alanı/kaydetme davranışı elle doğrulanmalıdır. Bu adımlar tamamlanana kadar yol haritasındaki cihaz kabulü açık kalır.
