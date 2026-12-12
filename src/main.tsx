import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({
  immediate: true,
  onNeedRefresh() {
    // Allow new Service Worker to activate cleanly on next natural navigation without disrupting open forms
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    let lastCheck = Date.now();
    const checkForUpdate = () => {
      if (Date.now() - lastCheck < 15 * 60_000) return;
      lastCheck = Date.now();
      registration.update().catch(() => undefined);
    };
    setInterval(() => {
      registration.update().catch(() => undefined);
    }, 30 * 60_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    });
  },
});

createRoot(document.getElementById('root')!).render(<App />);
