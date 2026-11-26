# Mangux Sağlayıcı Veri Kullanım ve İzin Matrisi

Bu matris `research.md` kararlarını ürün yapılandırmasına ve sunucu politika tablosuna (`provider_policy`) bağlar.

| Sağlayıcı | Varsayılan mod | Kapsam | Saklama / TTL | Public profil | Zorunlu koşul ve atıf |
| --- | --- | --- | --- | --- | --- |
| `prototype` | `index` (yalnız geliştirme/test) | Film, dizi, anime, manga, manhwa kurgusal veri | Yerel prototip | Hayır (üretimde kapalı) | Arayüzde prototip etiketiyle ayrılır |
| `tmdb` | `disabled` (onay + sunucu anahtarı sonrası `cache`/`index`) | Film ve dizi metadata, görsel, değişim uçları, dış kimlikler (`imdb` dahil) | Trend 15 dk, raf 1 sa, detay 24 sa, boş 60 sn; sözleşme daha kısaysa o uygulanır | İzin doğrulaması sonrası yalnız izinli alanlar | TMDB logosu ve zorunlu bildirim Ayarlar > Kaynaklar ve açık profilde gösterilir; ticari kullanım lisansı yayın öncesi onaylanır |
| `anilist` | `disabled` | Yazılı izin sonrası canlı arama veya kullanıcı hesabı bağlantısı | `live` / `no-store` (toplu depolama yasak) | Hayır | Yazılı takip uygulaması onayı ve ticari koşul doğrulaması gerekir |
| `kitsu` | `disabled` | Anime/manga/manhwa adayı | İzin netleşene kadar kapalı | Hayır | Veri ve kapak yeniden dağıtım hakkı doğrulanmadan açılmaz |
| `mal` | `disabled` | İleri aşama kullanıcı aktarım/ek kaynak | İzin netleşene kadar kapalı | Hayır | Geliştirici sözleşmesi ve ticari kullanım onayı gerekir |
| `mangaupdates` | `disabled` | Manhwa metadata adayı | İzin netleşene kadar kapalı | Hayır | İndeksleme, kapak ve public profil hakları doğrulanmadan açılmaz |
| `manual` | `index` (yalnız sahip kapsamı) | Kullanıcının elle eklediği 5 kategori | Kullanıcı sildiğinde silinir | Kesinlikle hayır | Özeldir; paylaşılan profile veya ortak aramaya girmez |

## Kapatma (Kill Switch) ve Silme Kuralları

1. Bir sağlayıcı `disabled` durumuna alındığında veya `policy_version` artırıldığında yeni canlı istekler derhal durdurulur.
2. Süresi dolan veya kapatılan kaynak alanları, görsel referansları, keşif rafları ve public profil vitrin girişleri temizlenir.
3. Kullanıcının kendi ilerlemesi, puanı ve özel notu izinli iç referans (`tombstone`) üzerinden korunur.
