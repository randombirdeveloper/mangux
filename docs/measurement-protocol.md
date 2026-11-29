# Mangux Ölçüm ve Referans Cihaz Protokolü

Bu belge `road.md` Aşama 0 kapsamındaki referans cihaz, ağ profili ve performans ölçüm yöntemini tanımlar.

## Referans cihaz matrisi

| Platform | Referans sınıf | Minimum OS | Derleme profili |
| --- | --- | --- | --- |
| Android | Orta sınıf fiziksel cihaz (60 Hz ekran, 6–8 GB RAM, örn. Pixel 7a / Galaxy A54 sınıfı) + yerel Android API 35 emülatörü | Android 11 (API 30) | EAS `preview` / release derlemesi |
| iOS | Orta sınıf fiziksel cihaz (60 Hz ekran, örn. iPhone 13 / iPhone SE 3 sınıfı) | iOS 16 | EAS `preview` / TestFlight release derlemesi |

## Ağ ve ortam koşulları

- **Soğuk açılış**: Uygulama bellekte değilken başlatılır, ilk kullanılabilir sekmeye (`Ana Sayfa`) kadar geçen süre ölçülür (hedef p75 <= 2,5 sn). İlk uzak ağ cevabı ayrı kaydedilir.
- **Sıcak yerel arama**: Debounce (~300 ms) hariç yerel indeks yanıt süresi (hedef p95 <= 400 ms). Canlı fallback uçtan uca gecikme bütçesi <= 1,5 sn.
- **Alt çubuk ve carousel akıcılığı**: 60 Hz ekranda 20 ardışık sekme geçişinde karelerin en az %95'i <= 16,7 ms bütçesinde kalır. Carousel 50 kaydırma döngüsü öncesi ve sonrası bellek kullanımı karşılaştırılır.
- **Ağ profilleri**: Çevrimdışı (uçak modu), kısıtlı 3G/4G (~500 ms RTT), standart Wi-Fi.

## Kayıt biçimi

Her ölçüm oturumu şu alanlarla kaydedilir: tarih, commit hash, cihaz modeli, OS sürümü, derleme profili (release/dev), ağ profili, örneklem boyutu (N >= 10), soğuk/sıcak durum, p50/p75/p95 değerleri. `useMemo`, `useCallback` ve `memo` iyileştirmeleri yalnızca aynı cihaz ve derlemede alınan önce/sonra profili ile gerekçelendirilir.

## Otomatik senaryo ve yerel kıyaslama (ön kontrol)

- **Maestro akışı**: `.maestro/08-large-library-and-benchmarks.yaml` büyük kitaplık, 150 kartlı tier panosu ve senkron kuyruğu kabul adımlarını tanımlar.
- **Node SQLite/bellek ölçümü**: `node scripts/benchmark-performance.mjs` yerel motor performansını (sayfalama, özet sorgu, sıralama, arama) ölçer; fiziksel iOS/Android release derlemesi ölçümünün yerine geçmez.
