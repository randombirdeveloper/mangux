# Mangux çalışma yönergeleri

Mangux, film, dizi, anime, manga ve manhwa için ortak katalog, kişisel takip listesi ve paylaşılabilir profil sunan bir Expo uygulamasıdır. Uygulama başlamadan önce kapsamı [plan.md](plan.md), bağımlılıkları [architecture.md](architecture.md), veri kullanım kararlarını [research.md](research.md) ve iş sırasını [road.md](road.md) üzerinden kontrol et.

## Kod ve modüller

- Expo Router dosyaları rota bağlama, parametre doğrulama ve ekran kompozisyonu için kullanılır. Katalog, oturum, liste, profil, istatistik ve ayar davranışları kendi modüllerinde kalır. Paylaşılan UI `src/components` altında bulunur.
- Bir bileşeni `src/components/bottom-bar/index.tsx` biçiminde sakla. Dışarıya gerekli arayüzü aç. Modül içinde kısa göreli import, modüller arasında `@/components/bottom-bar` ve `@/features/catalog` gibi alias kullan. Alias çözümlemesini Metro, TypeScript, test ve lint yapılandırmalarında doğrula.
- TypeScript strict ayarlarını uygula. Harici veri için `unknown` ve çalışma zamanı şeması kullan. `any`, zorlayıcı assertion, non-null assertion ve TypeScript bastırma direktiflerinden kaçın. Veritabanı tiplerini şemadan üret.
- Uygulama kaynak kodunda yorum satırı kullanma. Açıklayıcı isimler, küçük ve odaklı fonksiyonlar, tipli sözleşmeler ve güncel Markdown belgeleriyle tasarım kararlarını ifade et. Aynı iş kuralını ekran, store ve sağlayıcı adaptöründe tekrar etme.
- Bileşenler kaynak API’sine veya Supabase tablolarına doğrudan erişmez. Ekranlar kullanım senaryosu hook’larını, hook’lar repository arayüzlerini kullanır. Yeni bir soyutlamayı somut tekrar veya katman sınırı gerektirdiğinde çıkar.

## UI, oturum ve veri

- Tüm kullanıcı arayüzü metinlerini, hata geri bildirimlerini, erişilebilirlik etiketlerini ve paylaşım metinlerini tipli i18n anahtarlarından üret. Sağlayıcı başlığı, kullanıcı metni, URL ve teknik kimlik veri olarak taşınır. Türkçe ve İngilizce anahtar, değişken ve çoğul uyumunu kontrol et.
- Renkler ve boyutlar tema token’larından gelir. Başlangıç görünümü koyu zemin ve kırmızı vurgu. Yüksek kontrast, sistem teması, Reduce Motion, ekran okuyucu ve büyük yazı davranışlarını etkilenen akışta doğrula.
- Zustand’a istemci tercihlerini ve gerekli oturum durumunu koy. Sunucu verisini TanStack Query, kalıcı yerel takip verisini ve gönderim kuyruğunu SQLite yönetir. Hassas oturum materyalini mobil güvenli depoda tut. Kullanıcı değişiminde istek, önbellek ve kuyruk kapsamını ayır.
- Sağlayıcı kimliği, kaynak alanı ve saklama kuralları kaybolmadan normalize et. Sağlayıcı politikası doğrulanmadan canlı entegrasyonu açma. Sağlayıcı anahtarlarını ve ayrıcalıklı Supabase anahtarlarını sunucu tarafında tut. `429`, zaman aşımı, iptal, kısmi hata ve kaynak kapatmayı modelle.
- Aramada debounce, istek iptali ve anahtar bazlı sonuç güncellemesi kullan. `useMemo`, `useCallback`, `memo` ve Zustand seçicilerini ölçümle gerekçelendir. Memoization uygulama durumunun doğruluğunu belirlemez.

## Teslim kontrolü

- Güncellenen özelliği normal rota veya sunucu girişi üzerinden doğrula. Tip ve lint kontrollerini çalıştır. Veri mutasyonu değiştiğinde yeniden deneme, eşzamanlı işlem ve kullanıcı izolasyonunu kontrol et.
- Şema değişikliğinde migration, üretilen tipler ve ilgili RLS kontrolleri birlikte ilerler. Gizlilik veya kaynak kuralları değiştikçe etkilenen depoları ve belgeleri güncelle.
- Katalog entegrasyonu, hesap geçişi, arama veya performans değişikliklerinde [Mangux becerisine](.agents/skills/mangux-development/SKILL.md) başvur. Geçerli aşama ve sıradaki doğrulanabilir iş [road.md](road.md) içinde tutulur.
