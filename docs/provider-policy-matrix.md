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
