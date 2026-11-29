# Mangux ürün ve uygulama planı

## Amaç ve ilk sürüm

Mangux, film, dizi, anime, manga ve manhwa keşfini kişisel ilerleme takibiyle birleştiren bir iOS ve Android uygulamasıdır. Birinci akış Ana Sayfa, Keşfet veya Ara → Eser → Listeye ekle → İlerlemeyi güncelle → Profil özeti. Kullanıcı kayıt olmadan yerel takip yapabilir. Supabase hesabı, cihazlar arası senkron ve paylaşılabilir profil ekler. Başlangıç dilleri Türkçe ve İngilizcedir.

### Kapsam ve öncelik

| Öncelik | Teslim | Gerekçe |
| --- | --- | --- |
| Temel ürün | Beş sekme, üst ve alt gezinme, snake sekme geçişi, öne çıkan carousel, popüler raflar, Keşfet, Ara ve eser detayı | Kullanıcı eseri bulur ve aynı oturumda takibe başlar. |
| Temel ürün | Misafir kaydı, film tamamlama, sezon/bölüm, chapter/cilt, liste durumu, puan, özel not, favori, geri alma ve cihaz içi özet | Uygulama hesap ve katalog sağlayıcısı gerektirmeden takip işini yapar. |
| Temel ürün | E-postalı Supabase hesap, Beni Hatırla, hesaplar arası izolasyon, misafir aktarımı, çevrimdışı gönderim kuyruğu | Cihaz değiştiren veya bağlantısı kesilen kullanıcı ilerlemesini korur. |
| Temel ürün | Profil düzenleme, gizli ve herkese açık profil, benzersiz URL, vitrin, paylaşım ayarları ve süre özeti | Kullanıcı seçtiği veriyi paylaşır ve görünürlüğü kontrol eder. |
| Temel ürün | TR/EN, varsayılan siyah-kırmızı, açık/koyu/sistem, zemin ve vurgu seçimi, büyük metin ve azaltılmış hareket | Aynı işlev tutarlı biçimde farklı dil, görünüm ve erişilebilirlik ayarlarında çalışır. |
| Kaynağa bağlı | Canlı katalog, gerçek kapaklar, popülerlik, tür ve ayrıntılı filtreler, izinli dış kimlikler, yerel katalog indeksi | Her kategori ve alan kendi kullanım izni ve veri yeterliliğiyle açılır. |
| Planlanan özellik | Kişisel tier listeleri, özelleştirilebilir katmanlar, sürükle-bırak, gizlilik ve yeniden kullanılabilir şablonlar | Kullanıcı eserleri kendi ölçütleriyle sıralar, isterse sonucunu veya başkalarının kullanabileceği başlangıç şablonunu paylaşır. [Tier liste kapsamı](#tier-listeleri-ve-şablonlar) |
| Sonraki değerlendirme | Yalnızca bağlantıya sahip kişilerle paylaşım, dış hesapla senkron, sosyal işlevler, öneriler, bildirimler ve gelişmiş raporlar | Temel bul–takip et–senkronla–paylaş akışının tamamlanma şartı değildir. |

İlk sürüme yeni bir kalem eklemek için mevcut akışta çözdüğü problemi, etkilenirse veri kaybı veya gizlilik riskini, daha küçük çözümü ve doğrulanabilir kabul ölçütünü yaz. Bir ihtiyacı mevcut ekran, bileşen veya veri modeli karşılıyorsa orada çöz. Geleceğe dönük altyapı yatırımlarını doğrulanmış kaynak, ölçülmüş darboğaz veya gerçek kullanım ihtiyacına bağla. `useMemo` gibi render iyileştirmelerini aynı cihaz ve derlemedeki profille gerekçelendir.

### Prototip, beta ve yayın kapsamı

| Teslim | Gösterilen katalog | Gerekli koşul |
| --- | --- | --- |
| Yerel prototip | Altı kategoride açıkça etiketlenmiş kurgusal veri. | Ara/Keşfet → eser → liste → ilerleme → yeniden açılış çalışır. Oturum ve dış sağlayıcı kurulumu bağımsız ilerleyebilir. |
| Kapalı beta | İzinli canlı kaynaklar ve açılmış kategoriler. Demo verisi ayrı test ortamında. | Misafir ve hesaplı takip, senkron, profil, TR/EN ve hata senaryoları staging’de doğrulanır. |
| Kullanıcıya açık ilk sürüm | Film ve dizide çalışan, izinli katalog. Anime, manga, manhwa ve manhua için canlı keşif her kategoriye ait onay ve veri kalitesiyle açılır. Altı türün kişisel takibi kullanılabilir. | [Yayın kararı](#yayın-kararı) ve kaynak koşulları geçilir. Katalog kapsamı uygulamada ve yayın açıklamasında doğru belirtilir. |

TMDB film ve dizi için ilk adaydır. Canlı manhwa kataloğu hazır değilse manhwa kullanıcıya özel elle ekleme ve chapter takibiyle çalışır. Anime, manga ve manhua için aynı davranış geçerlidir. Keşfet ve Ara filtreleri kullanılabilir katalog kategorilerini gösterir. Listeler’deki elle ekleme eylemi altı türü de destekler. Ara sonuç vermediğinde aynı form açılabilir. Sağlayıcı izinleri [research.md](research.md) içindedir.

## Gezinme ve ekranlar

Sekme sırası Ana Sayfa, Keşfet, Ara, Listeler, Profil. Expo Router seçili sekmenin ve geri geçmişinin sahibidir. Beş kök ekranda aynı alt çubuk korunur. Eser detayı ve ayarlar stack açar. Giriş veya editör kapandığında kullanıcı başlattığı eylemin bağlamına döner. Üst çubuktaki arama eylemi aynı Ara sekmesini açar. Sekme değişimi filtre ve kaydırma konumunu aynı oturumda korur. Derin bağlantı girişleri de normal eser veya profil rotalarının doğrulamalarını kullanır.

| Ekran | Birincil iş | Kurallar |
| --- | --- | --- |
| Ana Sayfa | İçerik seçmek veya takibe devam etmek | Öne çıkan carousel, varsa tek Devam Et rafı, Trend ve Popüler. İçeriği ve kaynağı doğrulanmış kategori rafları gösterilir. Tümünü Gör aynı filtre ve sıralamayla Keşfet’e açılır. Aynı eser bir rafta bir kez görünür. |
| Keşfet | Kategori ve filtreyle gezinmek | İlk filtreler katalog kategorisi, tür ve yıl. Yayın durumu, köken, içerik dili ve anime sezonu ancak ilgili kaynakta tutarlı filtreleme varsa açılır. Popülerlik, tarih, trend ve yüksek puan seçenekleri kaynak yeteneğine bağlıdır. Aktif filtre, temizle ve erişilebilir filtre paneli tek grid akışındadır. |
| Ara | Eser adı, alternatif ad veya desteklenen kimlikle bulmak | Yazma anında görünür. Sorgu ve kategori birlikte sayfalama anahtarını oluşturur. Geçerli, boş, kısmi, çevrimdışı ve hatalı sonuçlar ayrı durumdur. Uygun durumda elle ekleme yolu sunulur. |
| Listeler | Takip durumunu görmek ve ilerlemeyi değiştirmek | Tek kişisel liste durum ve türe göre süzülür. Kartta ilerleme, `+1` veya film tamamlama ve düzenleme erişimi. Eylem lokal transaction sonucu görünür. Bekleyen ve çakışan senkron belirgindir. |
| Eser detayı | Eseri tanımak ve takibe almak | İzinli başlık, özet, poster, kaynak, puan ve kategori. Bilinmeyen alanlarda uygun yedek görünüm. Bölüm/chapter adları ve özetleri spoiler durumuna göre açılır. Listeye ekleme, favori, puan ve ilerleme tek editör akışını kullanır. |
| Oyuncu detayı | Oyuncuyu tanımak ve diğer yapımlarına geçmek | Oyuncu kartı ve tüm oyuncular listesi, sağlayıcı kişi kimliğiyle açılır. İzinli fotoğraf, biyografi, doğum/ölüm tarihi, doğum yeri, bilinen alanı ve diğer adları gösterilir. Film/dizi filtreli filmografi karakter adlarını taşır; yapım kartı mevcut eser detayına gider. Bilinmeyen bilgiler uydurulmaz. Eksik filmografi, hata ve yeniden deneme görünümü oyuncu bilgisini korur. |
| Profil | İstatistik ve görünür vitrini yönetmek | Misafirde yerel özet ve giriş yolu. Hesapta ad, kullanıcı adı, avatar, öne çıkanlar, izleme süresi, okunan chapter, içerik sayaçları ve paylaşım önizlemesi. |
| Oturum | Hesap açmak, girmek veya erişimi geri almak | Kayıt, e-posta doğrulama, Beni Hatırla, parola sıfırlama, misafir devam. Başarılı giriş yerel kayıt varsa aktarım kararına götürür. |
| Ayarlar | Tercihleri ve hesap verisini yönetmek | Arayüz dili, başlık dili ve bölge, tema ve hareket, gizlilik, kaynak atıfları, dışa aktarma, çıkış ve hesap silme. |
| Paylaşılan profil | Açık profili uygulama veya web’de görüntülemek | Aynı HTTPS URL’si paylaşılır. Kullanıcı uygulamayı kurmadan izinli özeti okuyabilir. Kopyala ve sistem paylaşım menüsü aynı URL’yi kullanır. |

### Ekran durumları

| Şart | Görünüm ve eylem |
| --- | --- |
| İlk yükleme | Ölçüleri içeriğe yakın iskelet. Var olan yerel takip bölümü bağımsız gösterilebilir. |
| Başarılı ve boş | Ara için filtreyi temizle veya elle ekle. Listeler için takip başlat. Boş carousel ve raf, içeriği yoksa kaldırılır. |
| Bir raf veya kaynak aksıyor | Başarılı raflar kalır. Sorunlu yüzey hedefli yeniden deneme sunar. Kısmi sonuç tam ve boş sonuçla aynı etiketlenmez. |
| Bağlantı yok veya önbellek eski | Yerel liste ve saklama izni geçerli içerik açılır. Uzak içerik yoksa bağlantı durumu ve tekrar dene görünür. Süresi dolmuş kaynak alanı gösterimden çıkar. |
| Eser kaldırılmış veya URL geçersiz | Varsa kullanıcı ilerlemesi izinli referansla açılır. Web profilinde gizli, silinmiş ve bulunamayan adresler aynı anonim geri bildirimi alır. |
| Kaydetme başarısız | Editör girdisi korunur. Yerelde commit olmayan değişiklik başarı olarak gösterilmez. Sunucu bekliyorsa kaydın cihazda beklediği açıkça görünür. |

### Snake geçişi ve carousel

- Her sekmenin konumu ve genişliği layout üzerinden ölçülür. Seçimde kapsülün ön ucu hedefe uzar, arka uç takip eder. Animasyon router durumunu izler ve Reanimated UI thread’de çalışır. İlk varsayım 240–320 ms. Hızlı basışta mevcut konumdan yeni hedefe geçilir.
- Ölçüm oluşana kadar seçili durum erişilebilir etiket ve ikonla anlaşılır. Ekran yönü, uzun çeviri ve RTL’de fiziksel ölçümler kullanılır. Reduce Motion etkinken konum anında güncellenir. Odak, seçili durum ve geri gezinme animasyondan bağımsızdır. [Reanimated Reduce Motion](https://docs.swmansion.com/react-native-reanimated/docs/device/ReducedMotionConfig/)
- Carousel elle kaydırılır, öğe başlangıcına oturur ve erişilebilir sayfa göstergesi sunar. İlk görsel ve komşu öğe, izinli ve cihaz koşulu uygun olduğunda önceden yüklenir. Eksik görselde okunabilir başlık ve yedek yüzey kalır.

### Tema ve yerelleştirme

- İlk açılış `dark + black + red`. Mod `dark`, `light`, `system`. Yüzey seçenekleri koyu modda `black` ve `graphite`, açık modda `cloud` ve `light`. Sistem modu geçerli cihaz görünümü için kayıtlı yüzeyi kullanır. Kullanıcının diğer moda ait yüzey seçimi korunur. `red`, `blue`, `cyan` ve `orange` her iki modda kullanılabilir. Son yerel ayar açılışta okunur, hesap senkronu aynı tercihi güncelleyebilir.
- Aday zeminler siyah `#0B0B0F`, grafit `#20232B`, bulut `#EEF3F8`, açık `#FFFFFF`. `surface`, `surfaceRaised`, `text`, `muted`, `border`, `accent`, `onAccent`, `focus`, `danger`, `success` semantik token’larıyla eşlenir. Accent metni, buton dolgusu ve buton yazısı ayrı doğrulanır.
- Normal metin 4,5:1, büyük metin ve anlam taşıyan bileşen durumları en az 3:1 kontrast hedefler. Seçim, hata ve senkron durumunda metin veya ikon eşlik eder. Büyük yazı, klavye, safe area, dokunma hedefi ve ekran okuyucu fiziksel cihazda sınanır. [WCAG metin kontrastı](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG bileşen kontrastı](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
- Navigasyon, form, hata, paylaşım, web profil ve erişilebilirlik dizesi tipli i18n anahtarı kullanır. Arayüz dili, içerik dili ve keşif bölgesi bağımsızdır. Özgün başlık, kullanıcı notu ve kaynak kimliği veri olarak korunur. İçerik dili veya bölge değişirse katalog sorgusu yeni anahtarla açılır. Arayüz dili değişimi aynı içerik anahtarını ve takip kayıtlarını korur.

## Takip kuralları

| Karar | Davranış |
| --- | --- |
| Kimlik | Bir kullanıcı ve eser için tek liste kaydı. Aynı eser ikinci kez eklenirse mevcut kayıt açılır. Film, dizi, anime, manga ve manhwa kendi birim türüne göre düzenlenir. |
| Durum | İlk ekleme `planned`. İlk ilerleme `planned` kaydını `inProgress` yapar. `paused` veya `dropped` kaydında ilerlemeye başlamadan devam etme kararı gösterilir. Durum değişikliği geçmiş birimleri korur. |
| Film | İlerleme ikilidir. Tamamlandı eylemi aynı turda bir kez sayılır ve durumu günceller. |
| Dizi ve anime | Bölüm sezon ve kalıcı birim kimliğiyle işaretlenir. `+1` ilk tamamlanmamış normal ve bilinen yayımlanmış birimi seçer. Özel ve gelecek bölümler toplu sıraya dahil edilmez. |
| Manga ve manhwa | Kaynak birim listesi varsa kararlı sıra kullanılır. Liste yoksa kullanıcı ilerleme sayacı veya son chapter etiketi girer. `+1` sayaç kipinde bir artırır. Sırası belirsiz etikette düzenleyici açılır. Sayaç ve chapter geçmişi farklı temsillerdir. Katalog geldikçe kullanıcı onayı veya kesin kimlik olmadan eski kayıt chapter’lara ayrıştırılmaz. |
| Toplam | Bilinmeyen toplam `null`. Açık bitişi olan eserde son normal birim tamamlandığında tamamlandı önerilir. Yayında olan veya toplamı bilinmeyen eserde kullanıcı durum kararını verir. |
| Tekrar | Film, dizi ve anime için yeniden izlemeye başlama, geçmişi koruyarak boş bir izleme turu açar. `+1` etkin turda çalışır. |
| Düzeltme | UI somut birim ve hedef değeri yazar. Tekrar edilen ağ isteği ikinci artış yapmaz. Geri alma yalnız ilgili yerel değişikliği veya sunucuda onunla eşleşen katkıyı geri alır. Yeni bir düzenleme varsa çakışma kuralı uygulanır. |
| Kişisel alanlar | Puan UI’da 0–10 yarım adımlı, iç ölçekte 0–100 ve `null` puansız. Favori, özel not ve vitrinde görünme ayrı seçimlerdir. |
| Elle ekleme | Kategori ve başlık yeterlidir. Bölüm veya chapter toplamı bilinmeyebilir. Canlı kataloğu bulunmayan kategori ve aramayla bulunamayan eser için aynı form kullanılır. Manuel kayıt özeldir. |

İlerleme, puan ve durum değişiklikleri tek kural setiyle işlenir. Filmi tamamlandı yapmak o turda film tamamlamasını kaydeder. Dizi, anime ve okuma kaydını tamamlandı yapmak geçmiş birimleri kendiliğinden üretmez. Durumu geri almak ile işaretlenmiş birimi geri almak ayrı eylemlerdir. Kaynak alanı kaldırıldığında kullanıcıya ait liste ve ilerleme izinli referansla tutulur.

### İstatistik sözleşmesi

- Film turu ve dizi/anime bölümü için kaynakta izinli birim süresi varsa toplamda kullanılır. Birim süresi yerine ortalama kullanıldığında tahmin ayrı belirtilir. Bilinmeyen süre toplamı artırmaz ve kapsanan birim sayısına yansımaz. Gösterilen süre, işaretlenen içeriklerin süreleri üzerinden hesaplanır.
- Okunan chapter adedi benzersiz işaretlenen birimlerden veya kullanıcı sayacından hesaplanır. Etiketle tutulan son konum chapter adedine çevrilmez. Cilt ve chapter ayrı birimler olarak görünür. İlk sürüm okuma süresi için chapter adedinden dakika tahmini üretmez.
- Profilin kişisel görünümü kaydedilmiş çevrimdışı işlemleri gösterebilir ve bekleyen değişiklikleri belirtir. Herkese açık özet sunucunun onayladığı izinli veriden hesaplanır.
- Kabul örneği 100 dk film + 24 dk ve 25 dk iki bölüm = 149 dk. İkinci bölümün tekrarlanan gönderimi 149 dk. 25 dk geri alındığında 124 dk. Yeni turda 24 dk tekrar izlendiğinde 148 dk. Süresi bilinmeyen bir bölüm bölüm adedine eklenir, 148 dk değişmez. Puan ortalamasında `0` sayılır, `null` atlanır.

## Oturum ve cihazlar arası senkron

| Akış | Karar ve başarısızlık davranışı |
| --- | --- |
| Temiz kurulum | Yerel şema ve dil açılır. Misafir kullanımı hesap ekranını geçebilir. Özel liste için cihazda saklandığı ve hesapla taşınabildiği ilk uygun yerde açıklanır. |
| Giriş ve doğrulama | Giriş, doğrulama ve sıfırlama ayrı callback işlem türleri kullanır. Bozuk veya süresi geçmiş bağlantıda tekrar isteme ve girişe dönüş. Yeniden gelen callback aynı hesabı veya işlemi iki kez oluşturmaz. |
| Beni Hatırla | Açıkken güvenli depodan yeniden açılır. Kapalıyken oturum süreç belleğinde yaşar ve uygulama süreci yeniden başlatıldığında giriş ister. Tema ve dil gibi oturum dışı tercihler yerelde kalabilir. |
| Misafir aktarımı | Hesap girişi yerel kayıtları kendiliğinden taşımaz. Önizleme yeni kayıtları, eşleşmeleri ve çakışmaları gösterir. Atla veya önizlemeyi kapatma yerel listeyi korur. Onay yalnız ekranda görülen hesaba uygulanır. Server commit doğrulanmadan kaynak kayıtlar cihazdan temizlenmez. |
| Eş kayıt | Kesin eser eşleşmesi ve aynı turdaki tamamlanan birimler birleştirilir. Hesapta boş olan alan tamamlanabilir. Aynı birim için çelişen tamamlama ve geri alma, farklı durum, not ve puan kullanıcıya gösterilir. Benzer isimli manuel eserler otomatik birleşmez. |
| Çevrimdışı düzenleme | Eylem ve yerel görünüm SQLite’ta aynı transaction ile yazılır. Bağlantı gelince ilgili hesabın kuyruğu işlenir. Sunucu eylemi daha önce kabul etmişse aynı sonuç döner. Bekleyen veri farklı hesap veya misafire görünmez. |
| Çakışma | Aynı tur ve birime yapılan aynı tamamlama tek sayılır. Farklı birim tamamlamaları birleştirilebilir. Aynı alanı farklı değerlere yazan iki cihazda güncel değer ve yerel seçim gösterilir. Sunucunun yetkili durumu alınmadan kör tekrar yapılmaz. |
| Çıkış ve hesap değişimi | İstekler ve aktif veri görünümü kapatılır. Bekleyen eylem varsa kullanıcı bilgilendirilir ve bekleyen işlemler ilgili hesaba ayrılır. Sonraki hesap onları okuyamaz veya gönderemez. Yeniden girişte aynı hesap devam edebilir. |
| Silme ve dışa aktarma | Dışa aktarma, kullanıcının ilerlemesini, puanını, notunu, kendi girdiği veriyi ve izinli referansları taşır. Hesap silme yetkili onay gerektirir, profil erişimini kapatır ve kişisel veri temizliğini başlatır. Bekleyen silme veya dışa aktarma tamamlandı gibi gösterilmez. |

Oturum reddi ve bağlantı hatası farklı ele alınır. Açıkça reddedilen oturum yeniden girişe gider. Ağ kesintisinde cihazda aynı hesap kapsamında kaydetme ve kuyruğu bekletme sürer. Sunucu yazısı daima güncel yetki ve işlem kapsamıyla doğrulanır. Veri sözleşmesi ve RLS ayrıntıları [architecture.md](architecture.md) içindedir.

## Profil paylaşımı ve gizlilik

- Profil gizli başlar. Kullanıcı yayınlamadan önce açık görünümü önizler, benzersiz kullanıcı adı seçer ve vitrin/istatistik görünürlüğünü onaylar. Herkese açık adreste kullanıcı adı ve özellikle açılan alanlar görünür. Vitrin en fazla altı izinli eser içerir ve sırası düzenlenebilir.
- Özel not, e-posta, iç kullanıcı kimliği, ham etkinlik, bekleyen işlemler ve elle eklenmiş özel eser public yanıta girmez. Herkese açık olmayan avatar veya görsel için paylaşılabilir URL de oluşmaz. Sunucu açık profilden seçilecek alanları yeniden filtreler.
- Adres `https://<domain>/u/<handle>`. Hesap sahibi gizliye alırsa veya kullanıcı adını değiştirirse önceki adres anonim ziyaretçide erişilemez olur. Yeniden adlandırmayla boşalan eski adrese yönlendirme veya başka hesap ataması yapılmaz. İlk sürümde web profilleri arama motoru indekslemesine kapalıdır. Yeni bağlantı uygulama ve web’de aynı görünürlüğü izler.
- Profil paylaşma işlemi çevrimdışıysa mevcut paylaşım durumu korunur. Gizlilik değişikliği sunucu doğrulayana kadar beklemede veya başarısız gösterilir. Yönetici tarafından kapatılmış bir içerik, açık profil seçkisinden otomatik çıkarılır.

## Tier listeleri ve şablonlar

Tier listeleri film, dizi, anime, manga ve manhwa eserlerini aynı panoda sıralamayı sağlar. Kullanıcı liste adını, açıklamasını ve katmanların adını, rengini ve sırasını değiştirebilir. İlk boş liste `S`, `A`, `B`, `C`, `D` katmanlarıyla açılır. Kullanıcı boş listeyle başlayabilir, kendi listesini çoğaltabilir veya paylaşılan bir şablonu kullanabilir.

| Akış | Davranış |
| --- | --- |
| Oluştur ve düzenle | **Listeler → Tier listelerim** ekranı listeleri ve şablonları gösterir. Yeni kayıt gizli başlar. Pano, sıralanmış katmanlarla **Sıralanmayanlar** havuzunu gösterir. Kaydetme her tamamlanmış işlemden sonra cihazda yapılır. |
| Eser seç | Katalog araması ve takip kitaplığı çoklu seçim sunar. Eser ayrıntısından da mevcut listeye eser eklenebilir. Yeni öğeler havuza gelir. Bir eser aynı listede bir kez bulunur. Ekleme, takip durumunu ve puanı etkilemez. Elle eklenen kitaplık eserleri sahibinin gizli düzenleme görünümünde kullanılabilir. |
| Taşı ve geri al | Öğe katman içinde, katmanlar arasında veya havuza taşınabilir. Katmanlar ayrı tutamaçla sıralanır. Bir katman silinirse içindeki eserler mevcut sıralarıyla havuzun sonuna gider. Kart menüsü aynı taşıma işlemlerini dokunma, klavye ve ekran okuyucu üzerinden sunar. Son yerel düzenleme geri alınabilir. |
| Listeyi paylaş | Sahip liste taslağından ziyaretçi görünümünü önizler ve yayımlar. Açık bağlantıda yalnız yayımlanan katmanlar ve izinli sıralanmış eserler görülür. Havuza alınmış veya paylaşım izni olmayan eserler önizlemede sahibine belirtilir. Sonraki değişiklikler **Değişiklikleri yayımla** ile mevcut bağlantıya yansır. |
| Şablon oluştur ve paylaş | Sahip sıfırdan veya listesinden yeni bir şablon oluşturur. Şablon katman adlarını, renklerini ve sırasını taşır. Sahip isterse izinli katalog eserlerinden başlangıç havuzu seçer. **Şablonu paylaş** ayrı, salt okunur bir bağlantı yayımlar. |
| Şablonu kullan | Ziyaretçi şablonu uygulamada veya tarayıcıda inceleyebilir. Uygulamada **Şablonu kullan** ile oturum açıp kendi gizli listesini oluşturur. Kopyadaki eserler havuzdan başlar. Kopya üzerinde yapılan düzenlemeler kaynak şablonu değiştirmez. Kaynak şablon gizliye alınsa veya silinse de kişisel kopya kalır. |
| Gizliliği yönet | Her liste ve şablon `private` veya `public` olur. `private` yalnız sahibine, `public` bağlantıyı açan herkese görünür. Liste, şablon ve profil görünürlüğü ayrı tercihlerdir. Açık profilde gösterim için ayrıca seçim gerekir. Gizliye alma sunucuda onaylanınca eski bağlantı kapanır. Yeniden açma yeni bağlantı oluşturur. |
| Misafir ve çevrimdışı kullanım | Misafir yerel liste ve şablon taslağı düzenleyebilir. Hesaplı kullanıcı çevrimdışı düzenleyebilir, kuyruğun durumunu görür. Yayımlama, gizliye alma ve başkasının şablonunu kopyalama güncel sunucu onayı ister. Hesaba girişte misafir kayıtları ancak önizlenip onaylandığında gizli kopyalar olarak aktarılır. |

İlk teslimde public keşif akışı, ortak düzenleme, kullanıcı görseli yükleme, görsel dosyası olarak dışa aktarma, yorumlar ve bağlantıya sahip kişilerle sınırlı üçüncü bir görünürlük seçeneği sonraki değerlendirmeye bırakılır. Düzenleyici, erişim kuralları, API, senkron ve kabul senaryoları [tier liste teknik tasarımında](architecture.md#tier-listesi-mimarisi) tanımlanır. Uygulama sırası [yol haritasında](road.md#planlanan-teslim--tier-listeleri) izlenir.

## Katalog ve arama kararları

1. Katalog erişimi Mangux sunucusundan geçer. İzin ve kapsam kaynağa göre belirlenir. Bir sağlayıcı ilk kez açılırken saklama, arama indeksi, görsel, profil gösterimi ve silme koşulları ayrı sınanır. İzinli popüler ve keşif dilimleriyle başlanır. Tam katalog kopyası ve dış arama motoru ihtiyaç ölçümünden sonra değerlendirilir. [Kaynak araştırması](research.md)
2. Arama alanındaki değer anında değişir. Yaklaşık 300 ms yazma beklemesi uygulanır. Normal sorguda iki karakter, geçerli dış kimlik ve desteklenen tek karakterli özgün başlıkta istisna kullanılır. IME kompozisyonu tamamlanınca sorgu çalışır. Filtre değişimi veya açık gönderme geçerli sorguyla başlar ve önceki sayfayı sıfırlar.
3. İzinli indeks önce tam başlık/kimlik, ardından önek ve benzerliğe bakar. Türkçe `I/İ/ı/i`, aksanlı ad ve özgün yazım için sıralama örnekleri kullanılır. Aynı eser bir sonuçta bir kez görünür. Önceki sorgu iptal edilir. Geç gelen cevap yalnız kendi normalize sorgu ve filtre anahtarına aittir.
4. Yerel sonuç azsa izinli, erişilebilir ve kotası uygun en fazla bir sağlayıcıya sorulur. İzin değişmiş, kota dolmuş veya kesinti varsa kalan izinli sonuçlar korunur. Yetkisiz canlı sonuç saklanamaz. Kullanıcıya ait özel kayıt elle eklenebilir. Sağlayıcı ve içerik kapatma halinde saklama süresi bitmiş veri, bağlantı ve görseliyle birlikte gösterimden çıkar.
5. Trend bir zaman penceresini, Popüler bir sağlayıcı ve kategori sırasını, yüksek puan ise kaynağa ait ölçeği kullanır. Kaynak puanı kişisel puandan ayrılır. Kategori sayfalaması filtre ve sıra değişiminde başa döner.
6. Kart, raf, carousel, filtre, ilerleme editörü, form alanı ve durum görünümleri ortak bileşenlerdir. Zustand kullanıcı arayüzü tercihlerini, TanStack Query sunucu okumalarını ve SQLite yerel takip ile gönderim kuyruğunu yönetir. UI ekranları tipli feature hook’larıyla çalışır. [Mimari](architecture.md)

## Teknik kabul ve ölçüm

İlk hedefler release derlemesi ve staging üzerinde ölçülür. Ölçümde cihaz, OS, derleme, ağ profili, örneklem ve sıcak/soğuk durum kaydedilir. Başlangıç hedefleri ilk prototip baz çizgisiyle kalibre edilir. Veri izolasyonu, kayıp ilerleme, yanlış paylaşım ve lisans ihlali kesin yayın engelidir.

| Alan | Doğrulama ve başlangıç hedefi |
| --- | --- |
| Soğuk açılış | Referans orta sınıf Android release build’de uygulama başlatmadan kullanılabilir ilk sekmeye p75 ≤ 2,5 sn. İlk ağ cevabı ayrı ölçülür. |
| Arama | Debounce hariç sıcak yerel indeks sunucu yanıtı p95 ≤ 400 ms. Canlı fallback uçtan uca gecikme bütçesi ≤ 1,5 sn. Latency, sıralama doğruluğu ve iptal ayrı gözlenir. |
| Hareket | 60 Hz referans cihazda tekrarlı ölçümde alt çubuk geçişi sırasında karelerin en az %95’i 16,7 ms bütçesinde. Carousel uzun kullanımda önce/sonra bellek karşılaştırması. Render iyileştirmesi aynı veri ve build ile ölçülür. |
| Katalog bütçesi | Sabit sıcak sorgu örnekleminde yerel indeks veya cache ile karşılanan istek oranı ≥ %80 başlangıç hedefi. Sağlayıcı çağrısı, kota, kısmi cevap, iş gecikmesi ve saklama/silme davranışı izlenir. |
| Dil ve erişim | TR ve EN anahtar/interpolation uyumu. Ayar değişimi, büyük yazı, Reduce Motion, her sekmenin deseni, temel vurgu/zemin kombinasyonları ve ekran okuyucuda birincil eylemler. |

### Uçtan uca kabul senaryoları

| Senaryo | Geçme koşulu |
| --- | --- |
| Misafir, internet yok, yeniden açılış | Elle eklenen film, dizi ve kesirli chapter içeren manhwa ilerlemesi yeniden açılışta doğru kalır. Film ve bölüm sayacı türlerine göre doğru hesaplanır. |
| Bilinmeyen toplam ve yayın devam ediyor | Son bilinen bölümün işaretlenmesi eseri yanlışlıkla tamamlandı yapmaz. Özel bölüm ayrı seçilebilir. |
| İptal ve sayfalama | Kullanıcı hızla yazıp filtreyi değiştirir ve eski ikinci sayfa geç gelir. Son ekran yalnız yeni filtreye ait ve tekil sonuç içerir. |
| Beni Hatırla ve link | Açık/kapalı oturum modları süreç sonlandırma sonrası beklenen ekranı açar. Süresi geçmiş doğrulama ve parola sıfırlama linki kurtarma yolu sunar. |
| Başarılı sunucu yazısı, kayıp cevap | Aynı eylem tekrar gönderilir. İlerleme, kayıt ve süre bir kez değişir. Kuyruk onaydan sonra kapanır. |
| Aktarım sırasında kesinti ve hesap değişimi | Misafir kaydı onaysız silinmez. Aynı batch tekrarında çoğalma oluşmaz. İkinci hesap birinci hesabın verisini okuyamaz veya kuyruğunu gönderemez. |
| İki cihazda eşzamanlı ilerleme | Aynı bölüm tek sayılır. Ayrı bölüm ilerlemeleri korunur. Puana farklı değer yazılırsa kullanıcıya doğru yerel ve güncel değer gösterilir. |
| Profil dışarıdan açılıyor | Uygulama kurulu ve kurulu olmayan cihaz aynı açık profili görür. Gizliye alma veya yeniden adlandırma onayından sonra eski adres, özel alanlar ve silinmiş avatar erişilmez. |
| Kaynak `429`, kesinti ve kaldırma | Uygulama bütün rafları hata ekranına çevirmez. İzinli veriyle kısmi akış çalışır. Sağlayıcıdan kaldırılan veya süresi dolan başlık, görsel ve public referans saklama kurallarına göre temizlenir. Kullanıcı ilerlemesi korunur. |
| Veri silme ve dışa aktarma | Dışa aktarma sadece ilgili hesabın izinli alanlarını taşır. Silme onayından sonra profil erişimi kapanır ve yerel hassas kapsam temizlenir. |

## Yayın kararı

- **Yayın engeli.** Kayıp veya çift yazılan ilerleme, yanlış hesaba ait cache/kuyruk, gizli alanın paylaşılması, kaynak koşulu ihlali veya temel akışı engelleyen hata çözülür ve ilgili senaryo yeniden çalıştırılır.
- **Kategori engeli.** İzin, veri kalitesi veya bağımlılık hazır değilse ilgili canlı katalog kapalı kalır. Desteklenen özel takip ayrı çalışır. Film ve dizi canlı katalog adımı hazır değilse ilk açık sürüm yerine kapalı beta sürer.
- **Çıkış kanıtı.** iOS ve Android için derleme ve cihaz matrisi, staging RLS ve senkron test sonucu, kaynak izin kaydı, profil URL doğrulaması ve performans baz çizgisi tutulur. Bir test kurgusal veriyle geçtiğinde sonuç o kapsamda raporlanır.
- **İlk uygulama sırası.** Mobil iskelet ve cihazda çalışan misafir akışını kur. Ardından hesap ve senkronu bağla. Katalog izni, indeks ve profil yayını kendi bağımlılıkları hazır oldukça tamamlanır. [Yol haritası](road.md)
