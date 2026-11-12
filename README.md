# ☾★ Umay Code

Umay yapay zekası için masaüstü kodlama uygulaması (Electron).

- **Sohbet:** Umay'ın tüm modelleri (liste `/v1/models`'ten gelir), akışlı yanıt, açılır kapanır düşünce, Markdown ve kopyalanabilir kod blokları, Durdur, kalıcı sohbet geçmişi.
- **Proje klasörü ve araçlar:** Bir klasör seçilince Umay o klasörde dosya okur, listeler, arar, yazar, düzenler, PowerShell komutu ve (Python kuruluysa) Python çalıştırır. Yazma, düzenleme ve komutlar onay kutusunda farkıyla gösterilir: Onayla, Reddet veya bu sohbette hep onayla. Dosya yolları klasörün dışına çıkamaz. Son dosya değişikliği geri alınabilir. Araç çağrıları, Umay `tools` alanını yok saydığı için Umay CLI'deki metin protokolüyle (`<tool_call>`) yapılır.
- **Arka plan süreçleri:** Umay sunucu, izleyici gibi kendiliğinden bitmeyen komutları `start_process` ile arka planda başlatır (onayla), adresini çıktıdan yakalar, `check_url` ile yalnızca bu bilgisayardaki adresleri kontrol eder. Çalışan süreçler yazma alanının üstünde adres, Aç ve Durdur düğmeleriyle görünür; uygulama kapanınca hepsi kapanır.
- **Anahtar:** İlk açılışta bir kez sorulur, Umay'a doğrulatılır ve Windows'un şifrelemesiyle saklanır. Umay CLI kuruluysa onun anahtarı tek tıkla alınır. Anahtar ana süreçte kalır, sayfaya hiç inmez.
- **Otomatik güncelleme:** aşağıda.

Bu repo **özeldir**. Kurulum dosyaları ve güncellemeler açık [Umay-Official/umay-code-releases](https://github.com/Umay-Official/umay-code-releases) reposunda yayınlanır; kullanıcıların uygulaması güncellemeyi oradan indirir.

## Geliştirme

```powershell
npm ci
npm start
```

`npm start` geliştirme sürümünü açar; otomatik güncelleme yalnızca kurulu uygulamada çalışır.

## Yeni sürüm yayınlama

1. `package.json`'daki sürümü artır: `npm version 0.1.2 --no-git-tag-version`
2. Sürüm notunu bir dosyaya yaz (ör. `notlar.md`). İlk satırlar uygulamadaki güncelleme şeridinde görünür.
3. Derle ve yayınla:

   ```powershell
   npm run dist
   node scripts/publish.mjs notlar.md
   ```

   `publish.mjs`, `gh` ile `umay-code-releases`'ta `vX.Y.Z` release'i açar ve üç dosyayı yükler: kurulum dosyası, `.blockmap` ve `latest.yml`. Güncelleme için üçü de gerekir.
4. Commit at ve bu repoya push et.

Yayından sonra GitHub'ın "son sürüm" bilgisi birkaç dakika eski kalabilir; açık uygulamalar yeni sürümü bir sonraki denetimde görür (açılışta ve 4 saatte bir).

## Güncelleme nasıl çalışır

- `src/updater.js`, [electron-updater](https://www.electron.build/auto-update) ile açılıştan 3 sn sonra ve 4 saatte bir `umay-code-releases`'taki son release'e bakar.
- Yeni sürüm varsa pencerenin üstünde şerit çıkar. **Güncelle** indirmeyi başlatır; `.blockmap` sayesinde yalnızca değişen parçalar iner (v0.1.0 → v0.1.1'de 116 MB yerine 0,8 MB).
- İndirme bitince kurulum sessizce çalışır ve uygulama yeni sürümle yeniden açılır. İndirilmiş bir güncelleme, kullanıcı uygulamayı kapatınca da kurulur.
- Uygulama kod imzalı değil: Windows ilk kurulumda SmartScreen uyarısı gösterebilir. Güncellemeler imza istemeden çalışır.

## Elle deneme

`scripts/cdp.mjs`, `--remote-debugging-port` ile açılmış pencereyi Chrome DevTools Protocol üzerinden yönetir (düğmeye basma, ekran görüntüsü, bir koşulu bekleme):

```powershell
& "$env:LOCALAPPDATA\Programs\umay-code\Umay Code.exe" --remote-debugging-port=9334
node scripts/cdp.mjs 9334 eval "document.getElementById('check-button').click()"
node scripts/cdp.mjs 9334 shot ekran.png
```

## Yapı

```text
src/main.js           Pencere, tek örnek kilidi, sürüm bilgisi, sohbet ve anahtar IPC'si
src/umay.js           Umay API istemcisi: akışlı yanıt, düşünce, model listesi, anahtar doğrulama
src/agent.js          Ajan döngüsü: yanıt → araç çağrıları → onay → sonuçlar → sonraki adım (en fazla 25)
src/tools.js          Araçlar (Umay CLI'nin python/tools.py'sinin Node karşılığı); yollar proje klasörüyle sınırlı
src/processes.js      Arka plan süreçleri (başlat, çıktı, durdur) ve yerel adres kontrolü
src/texttools.js      Metin araç çağrısı protokolü ve ayrıştırıcısı (Umay CLI'den, onunla aynı tutulmalı)
src/keystore.js       Anahtarı safeStorage ile saklar; Umay CLI'nin kayıtlı anahtarını içe alır
src/chats.js          Sohbet geçmişi (kullanıcı klasöründe sohbetler.json)
src/updater.js        Otomatik güncelleme
src/preload.js        Sayfa ile uygulama arasındaki köprü (anahtar sayfaya hiç inmez)
src/renderer/         Arayüz: chat.js (sohbet), update.js (güncelleme şeridi)
test/                 node:test testleri (npm test); sahte sunucu kullanır, API harcamaz
scripts/icon.js       Simgeyi çizer (build/icon.png)
scripts/publish.mjs   Release'i umay-code-releases'a yükler
scripts/cdp.mjs       Çalışan pencereyi uzaktan yönetir
```
