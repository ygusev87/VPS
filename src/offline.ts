/** The controller may still belong to the previous build. Ask it to verify
 * the current bundle and all entries before showing a positive result. */
export function monitorOffline(label: HTMLElement) {
  const checking = 'Сохраняем игру на устройстве…';
  const network = 'Для запуска нужна сеть';
  let request = 0;
  label.hidden = false;
  label.textContent = checking;
  if (!('serviceWorker' in navigator)) {
    label.textContent = network;
    return;
  }
  const sw = navigator.serviceWorker;
  function check() {
    const id = ++request;
    const controller = sw.controller;
    if (!controller) return;
    const channel = new MessageChannel();
    function finish(ready: boolean) {
      clearTimeout(timeout);
      channel.port1.close();
      if (id === request) label.textContent = ready ? '✓ Можно играть без интернета' : network;
    }
    const timeout = window.setTimeout(() => finish(false), 5000);
    channel.port1.onmessage = event => finish(event.data?.ready === true);
    try {
      controller.postMessage({ type: 'offline-status', bundle: import.meta.url }, [channel.port2]);
    } catch {
      finish(false);
    }
  }
  sw.addEventListener('controllerchange', check);
  document.querySelector('[data-v="map"]')?.addEventListener('click', check);
  sw.register('./sw.js').then(reg => {
    const installing = reg.installing;
    if (installing) installing.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && !sw.controller) label.textContent = network;
    });
    check();
    if (!sw.controller && !reg.installing && !reg.waiting && !reg.active) label.textContent = network;
  }).catch(() => {
    if (sw.controller) check();
    else label.textContent = network;
  });
}
