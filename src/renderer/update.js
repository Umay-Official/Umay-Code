// Update banner and the status line. Kept apart from the chat; classic scripts share one scope, hence the wrapper.
(() => {
  const $ = id => document.getElementById(id);
  const banner = $('update');
  const title = $('update-title');
  const detail = $('update-detail');
  const bar = $('update-bar');
  const fill = $('update-fill');
  const button = $('update-button');
  const statusText = $('status-text');
  const checkButton = $('check-button');

  const megabytes = bytes => `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB`;

  function show(state) {
    banner.classList.remove('error');
    bar.hidden = true;
    button.hidden = false;
    button.disabled = false;
    checkButton.disabled = ['checking', 'downloading', 'ready'].includes(state.status);
    switch (state.status) {
      case 'available':
        banner.hidden = false;
        title.textContent = `Yeni sürüm hazır: v${state.version}`;
        detail.textContent = state.notes || 'Güncelle\'ye basınca indirilir ve Umay Code yeni sürümle yeniden açılır.';
        button.textContent = 'Güncelle';
        statusText.textContent = `v${state.version} yayınlandı`;
        break;
      case 'downloading':
        banner.hidden = false;
        title.textContent = `v${state.version} indiriliyor… %${state.percent ?? 0}`;
        detail.textContent = state.total ? `${megabytes(state.transferred ?? 0)} / ${megabytes(state.total)}` : 'Başlıyor…';
        bar.hidden = false;
        fill.style.width = `${state.percent ?? 0}%`;
        button.hidden = true;
        statusText.textContent = 'Güncelleme indiriliyor';
        break;
      case 'ready':
        banner.hidden = false;
        title.textContent = `v${state.version} indirildi`;
        detail.textContent = 'Umay Code kapanıp yeni sürümle yeniden açılıyor…';
        button.hidden = true;
        statusText.textContent = 'Yeniden başlatılıyor';
        break;
      case 'error':
        banner.hidden = false;
        banner.classList.add('error');
        title.textContent = 'Güncelleme yapılamadı';
        detail.textContent = state.message;
        button.textContent = 'Tekrar dene';
        button.hidden = !state.version;
        statusText.textContent = state.message;
        break;
      case 'checking':
        statusText.textContent = 'Güncellemeler denetleniyor…';
        break;
      case 'none':
        banner.hidden = true;
        statusText.textContent = 'Umay Code güncel';
        break;
      case 'dev':
        banner.hidden = true;
        statusText.textContent = 'Geliştirme sürümü: güncelleme yalnızca kurulu uygulamada çalışır';
        break;
      default:
        statusText.textContent = '';
    }
  }

  button.addEventListener('click', () => {
    button.disabled = true;
    window.umay.update.download();
  });
  checkButton.addEventListener('click', () => window.umay.update.check());

  window.umay.update.onState(show);
  window.umay.update.state().then(show);
  window.umay.info().then(info => {
    $('version').textContent = `v${info.version}`;
    if (info.updatedFrom) {
      const notice = $('updated');
      notice.textContent = `Umay Code v${info.version} sürümüne güncellendi (önceki: v${info.updatedFrom}).`;
      notice.hidden = false;
      setTimeout(() => { notice.hidden = true; }, 8000);
    }
  });
})();
