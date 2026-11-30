// Abertura rápida: pede os dados iniciais assim que o HTML chega, em paralelo com o download dos módulos
// (antes, só saíam depois de todos os ~60 arquivos de js/ carregarem). Também acorda o servidor mais cedo
// quando ele está parado (partida a frio). O app.js adota estas respostas via api.adopt; se algo aqui falhar,
// ele simplesmente pede de novo.
(function () {
  try {
    var get = function (url) {
      return fetch('/api' + url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'travessia' } });
    };
    window.__estuviaBoot = { '/content/app': get('/content/app'), '/content/journey': get('/content/journey'), '/me': get('/me') };
    for (var k in window.__estuviaBoot) window.__estuviaBoot[k].catch(function () {});
  } catch (e) { /* navegador sem fetch: o app.js pede normalmente */ }
})();
