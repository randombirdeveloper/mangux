---
name: mangux-development
description: Mangux deposunda Expo katalog, takip, hesap, profil, arama, tema ve dış kaynak işlerini planlar, uygular ve doğrular. Katalog adaptörü, SQLite ve Supabase veri akışı, i18n veya ekran performansı değiştiğinde kullan.
---

# Mangux geliştirme

1. Depo kökündeki `AGENTS.md` dosyasını ve işin ilgili olduğu `plan.md` veya `architecture.md` bölümünü oku. Dış kaynak, önbellek veya aktarım değişiyorsa `research.md` içindeki kaynak matrisine ve resmî koşullara bak. `road.md` içindeki bağımlılıkları ve kabul ölçütlerini kontrol et.
2. Özelliği normal Expo Router rotası, repository arayüzü veya görev girişinden ilerlet. Arayüz bileşeni, tipli hook, doğrulama ve veri sahipliği için mevcut modülü kullan. Kaynak DTO’sunu adaptör sınırında doğrula. UI dizelerini ve erişilebilirlik etiketlerini Türkçe ve İngilizce anahtarlara bağla.
3. Arama değişiyorsa arka arkaya yazma, filtre değişimi, iptal, geç gelen yanıt ve sayfalama senaryolarını doğrula. Render optimizasyonunda aynı cihaz ve derleme profiliyle önce ve sonra ölçüm al.
4. Misafir, oturum, takip veya profil değişiyorsa cihaz kapanışı, iki hesap arasında geçiş, olay tekrarı, bağlantı kaybı, sürüm çakışması ve herkese açık görünümün alan sınırlarını etkilenen akışta doğrula. Katalog sağlayıcısı değişiyorsa eşleme, kaynak kapatma, geri çekme ve izin verilen saklama yüzeylerini kontrol et.
5. İlgili tip, lint ve davranış kontrollerini çalıştır. Yol haritasındaki işaretleri ancak kabul ölçütü gerçekleştiğinde güncelle. Sonuçla birlikte çalıştırılan doğrulamaları ve açık bağımlılıkları bildir.
