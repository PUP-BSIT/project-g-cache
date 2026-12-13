import { Injectable, signal } from '@angular/core';
import { Logger } from './logger.service';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({
  providedIn: 'root'
})
export class PwaService {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;

  readonly canInstall = signal(false);
  readonly isInstalled = signal(false);
  readonly swReady = signal(false);

  init(): void {
    if (this.initialized || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;

    // Detect standalone/installed PWA display mode
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    this.isInstalled.set(standalone);

    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.canInstall.set(true);
      Logger.log('📲 PWA install prompt captured and ready');
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.canInstall.set(false);
      this.isInstalled.set(true);
      Logger.log('📲 Pomodify installed as PWA');
    });

    this.registerServiceWorker();
  }

  private async registerServiceWorker(): Promise<void> {
    if (!('serviceWorker' in navigator)) {
      return;
    }
    try {
      const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
        scope: '/'
      });
      Logger.log('✅ PWA Service Worker registered:', registration.scope);

      if (registration.waiting) {
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }

      await navigator.serviceWorker.ready;
      this.swReady.set(true);
      Logger.log('✅ PWA Service Worker active and ready');
    } catch (error) {
      Logger.warn('⚠️ PWA Service Worker registration failed:', error);
    }
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredPrompt) {
      return 'unavailable';
    }
    try {
      await this.deferredPrompt.prompt();
      const { outcome } = await this.deferredPrompt.userChoice;
      this.deferredPrompt = null;
      this.canInstall.set(false);
      if (outcome === 'accepted') {
        this.isInstalled.set(true);
      }
      return outcome;
    } catch (error) {
      Logger.warn('PWA install prompt error:', error);
      return 'unavailable';
    }
  }
}
