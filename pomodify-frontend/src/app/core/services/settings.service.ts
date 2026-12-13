import { Injectable, signal, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API } from '../config/api.config';
import { Logger } from './logger.service';

export interface SoundSettings {
  enabled: boolean;
  type: 'bell' | 'chime' | 'digital' | 'soft';
  volume: number; // 0-100
}

export interface AutoStartSettings {
  autoStartBreaks: boolean;
  autoStartPomodoros: boolean;
  countdownSeconds: number; // 3-5 seconds
}

export interface AppSettings {
  sound: SoundSettings;
  autoStart: AutoStartSettings;
  notifications: boolean;
}

// Backend settings request format
interface BackendSettingsRequest {
  soundType?: 'BELL' | 'CHIME' | 'DIGITAL_BEEP' | 'SOFT_DING';
  notificationSound?: boolean;
  volume?: number;
  autoStartBreaks?: boolean;
  autoStartPomodoros?: boolean;
  notificationsEnabled?: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  sound: {
    enabled: true,
    type: 'bell',
    volume: 70
  },
  autoStart: {
    autoStartBreaks: false,
    autoStartPomodoros: false,
    countdownSeconds: 3
  },
  notifications: true
};

// Map frontend sound type to backend enum
function toBackendSoundType(type: 'bell' | 'chime' | 'digital' | 'soft'): 'BELL' | 'CHIME' | 'DIGITAL_BEEP' | 'SOFT_DING' {
  const map: Record<string, 'BELL' | 'CHIME' | 'DIGITAL_BEEP' | 'SOFT_DING'> = {
    'bell': 'BELL',
    'chime': 'CHIME',
    'digital': 'DIGITAL_BEEP',
    'soft': 'SOFT_DING'
  };
  return map[type] || 'BELL';
}

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private http = inject(HttpClient);
  
  // Only app settings (not tokens) are stored in localStorage
  private readonly STORAGE_KEY = 'pomodify_settings';
  
  // Signals for reactive state
  private settingsSignal = signal<AppSettings>(this.loadSettings());
  private isSavingSignal = signal<boolean>(false);
  
  constructor() {
    // Load settings from localStorage on init (only in browser)
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      this.settingsSignal.set(this.loadSettings());
    }
  }
  
  // Get current settings
  getSettings() {
    return this.settingsSignal();
  }
  
  // Get settings as signal (for reactive components)
  getSettingsSignal() {
    return this.settingsSignal.asReadonly();
  }
  
  // Get saving status signal
  getIsSavingSignal() {
    return this.isSavingSignal.asReadonly();
  }
  
  // Update sound settings
  updateSoundSettings(settings: Partial<SoundSettings>) {
    const current = this.settingsSignal();
    const updated = {
      ...current,
      sound: { ...current.sound, ...settings }
    };
    this.settingsSignal.set(updated);
    this.saveSettings(updated);
    
    // Sync with backend
    const backendPayload: BackendSettingsRequest = {};
    if (settings.type !== undefined) {
      backendPayload.soundType = toBackendSoundType(settings.type);
    }
    if (settings.enabled !== undefined) {
      backendPayload.notificationSound = settings.enabled;
    }
    if (settings.volume !== undefined) {
      backendPayload.volume = settings.volume;
    }
    this.syncWithBackend(backendPayload);
  }
  
  // Update auto-start settings
  updateAutoStartSettings(settings: Partial<AutoStartSettings>) {
    const current = this.settingsSignal();
    const updated = {
      ...current,
      autoStart: { ...current.autoStart, ...settings }
    };
    this.settingsSignal.set(updated);
    this.saveSettings(updated);
    
    // Sync with backend
    const backendPayload: BackendSettingsRequest = {};
    if (settings.autoStartBreaks !== undefined) {
      backendPayload.autoStartBreaks = settings.autoStartBreaks;
    }
    if (settings.autoStartPomodoros !== undefined) {
      backendPayload.autoStartPomodoros = settings.autoStartPomodoros;
    }
    this.syncWithBackend(backendPayload);
  }
  
  // Update general settings
  updateSettings(settings: Partial<AppSettings>) {
    const current = this.settingsSignal();
    const updated = { ...current, ...settings };
    this.settingsSignal.set(updated);
    this.saveSettings(updated);
    
    // Sync with backend
    const backendPayload: BackendSettingsRequest = {};
    if (settings.notifications !== undefined) {
      backendPayload.notificationsEnabled = settings.notifications;
    }
    if (settings.sound !== undefined) {
      if (settings.sound.type !== undefined) {
        backendPayload.soundType = toBackendSoundType(settings.sound.type);
      }
      if (settings.sound.enabled !== undefined) {
        backendPayload.notificationSound = settings.sound.enabled;
      }
      if (settings.sound.volume !== undefined) {
        backendPayload.volume = settings.sound.volume;
      }
    }
    if (settings.autoStart !== undefined) {
      if (settings.autoStart.autoStartBreaks !== undefined) {
        backendPayload.autoStartBreaks = settings.autoStart.autoStartBreaks;
      }
      if (settings.autoStart.autoStartPomodoros !== undefined) {
        backendPayload.autoStartPomodoros = settings.autoStart.autoStartPomodoros;
      }
    }
    this.syncWithBackend(backendPayload);
  }
  
  // Play notification sound
  // Keep a reference to prevent garbage collection during playback
  private currentAudio: HTMLAudioElement | null = null;
  private audioContext: AudioContext | null = null;
  private audioUnlockBound = false;

  private ensureAudioUnlockListener(): void {
    if (this.audioUnlockBound || typeof window === 'undefined') return;
    this.audioUnlockBound = true;
    const unlock = () => {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!this.audioContext) {
            this.audioContext = new AudioCtx();
          }
          if (this.audioContext.state === 'suspended') {
            this.audioContext.resume().catch(() => {});
          }
        }
      } catch {
        // Ignore unlock errors
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private playWebAudioFallback(soundType: 'bell' | 'chime' | 'digital' | 'soft', volumeFraction: number): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      if (!this.audioContext) {
        this.audioContext = new AudioCtx();
      }
      if (this.audioContext.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }

      const ctx = this.audioContext;
      const now = ctx.currentTime;
      const gainLevel = Math.max(0.05, Math.min(1, volumeFraction)) * 0.35;

      const patterns: Record<'bell' | 'chime' | 'digital' | 'soft', Array<{ freq: number; start: number; dur: number; type: OscillatorType }>> = {
        bell: [
          { freq: 880, start: 0, dur: 0.45, type: 'sine' },
          { freq: 1318.5, start: 0.08, dur: 0.55, type: 'triangle' }
        ],
        chime: [
          { freq: 523.25, start: 0, dur: 0.25, type: 'sine' },
          { freq: 659.25, start: 0.14, dur: 0.28, type: 'sine' },
          { freq: 783.99, start: 0.28, dur: 0.45, type: 'sine' }
        ],
        digital: [
          { freq: 987.77, start: 0, dur: 0.12, type: 'square' },
          { freq: 987.77, start: 0.18, dur: 0.12, type: 'square' },
          { freq: 1318.5, start: 0.36, dur: 0.2, type: 'square' }
        ],
        soft: [
          { freq: 587.33, start: 0, dur: 0.35, type: 'sine' },
          { freq: 880, start: 0.18, dur: 0.45, type: 'sine' }
        ]
      };

      for (const note of patterns[soundType]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = note.type;
        osc.frequency.setValueAtTime(note.freq, now + note.start);
        gain.gain.setValueAtTime(0.0001, now + note.start);
        gain.gain.exponentialRampToValueAtTime(gainLevel, now + note.start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + note.dur + 0.02);
      }
      return true;
    } catch {
      return false;
    }
  }

  playSound(type?: 'bell' | 'chime' | 'digital' | 'soft', forcePlay = false): boolean {
    this.ensureAudioUnlockListener();
    const settings = this.settingsSignal();
    if (!forcePlay && !settings.sound.enabled) {
      Logger.log('Sound disabled in settings, skipping playback');
      return false;
    }

    const soundType = type || settings.sound.type;
    // Always use absolute root-relative path so nested routes (/activities/.../sessions/:id) resolve cleanly
    const soundPath = `/assets/sounds/${soundType}.wav`;
    const volumeFraction = Math.max(0, Math.min(1, settings.sound.volume / 100));

    Logger.log('🔊 Attempting to play sound:', soundType, 'from path:', soundPath);

    // Stop any currently playing sound
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }

    if (volumeFraction === 0) {
      return true;
    }

    try {
      const audio = new Audio(soundPath);
      this.currentAudio = audio;
      audio.volume = volumeFraction;

      Logger.log('🔊 Playing sound:', soundType, 'at volume:', audio.volume, '(', settings.sound.volume, '%)');

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            Logger.log('🔊 Sound started playing successfully:', soundType);
          })
          .catch(err => {
            Logger.warn('🔇 Audio element playback blocked/failed, falling back to Web Audio:', err);
            this.playWebAudioFallback(soundType, volumeFraction);
          });
      }

      audio.onerror = () => {
        Logger.warn('🔇 Audio file load error, falling back to Web Audio:', soundPath);
        this.playWebAudioFallback(soundType, volumeFraction);
      };

      // Clean up reference after playback
      audio.onended = () => {
        Logger.log('🔊 Sound finished playing:', soundType);
        if (this.currentAudio === audio) {
          this.currentAudio = null;
        }
      };
      return true;
    } catch (err) {
      Logger.warn('🔇 Audio playback threw, falling back to Web Audio:', err);
      return this.playWebAudioFallback(soundType, volumeFraction);
    }
  }
  

  
  // Reset to defaults
  resetToDefaults() {
    this.settingsSignal.set(DEFAULT_SETTINGS);
    this.saveSettings(DEFAULT_SETTINGS);
  }

  // Clear all session history
  clearSessionHistory(): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(API.SETTINGS.CLEAR_SESSIONS, { withCredentials: true });
  }

  // Clear all activity data
  clearActivityData(): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(API.SETTINGS.CLEAR_ACTIVITIES, { withCredentials: true });
  }
  
  // Private methods
  private loadSettings(): AppSettings {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return DEFAULT_SETTINGS;
    }
    
    try {
      const stored = localStorage.getItem(this.STORAGE_KEY);
      
      if (stored) {
        const parsed = JSON.parse(stored);
        
        // Deep merge with defaults to handle new settings and nested objects
        const merged = {
          sound: { 
            enabled: parsed.sound?.enabled !== undefined ? parsed.sound.enabled : DEFAULT_SETTINGS.sound.enabled,
            type: parsed.sound?.type || DEFAULT_SETTINGS.sound.type,
            volume: parsed.sound?.volume !== undefined ? parsed.sound.volume : DEFAULT_SETTINGS.sound.volume
          },
          autoStart: { ...DEFAULT_SETTINGS.autoStart, ...parsed.autoStart },
          notifications: parsed.notifications !== undefined ? parsed.notifications : DEFAULT_SETTINGS.notifications
        };
        
        return merged;
      }
    } catch (error) {
      // Error loading settings - use defaults
    }
    
    return DEFAULT_SETTINGS;
  }
  
  private saveSettings(settings: AppSettings) {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return;
    }
    
    this.isSavingSignal.set(true);
    
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(settings));
      Logger.log('Settings saved successfully:', settings);
    } catch (error) {
      // Error saving settings - silently handle
    } finally {
      // Simulate a brief saving delay for better UX
      setTimeout(() => {
        this.isSavingSignal.set(false);
      }, 200);
    }
  }
  
  /**
   * Sync settings with backend for push notification sound preferences
   * This ensures the backend knows the user's sound type for FCM notifications
   */
  private syncWithBackend(payload: BackendSettingsRequest): void {
    if (Object.keys(payload).length === 0) {
      return;
    }
    
    Logger.log('Syncing settings with backend:', payload);
    
    this.http.patch(API.SETTINGS.UPDATE, payload, { withCredentials: true }).subscribe({
      next: (response) => {
        Logger.log('Settings synced with backend:', response);
      },
      error: (error) => {
        Logger.warn('Failed to sync settings with backend:', error);
        // Don't show error to user - local settings still work
      }
    });
  }
}
