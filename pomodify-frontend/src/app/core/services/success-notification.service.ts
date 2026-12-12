import { Injectable, signal } from '@angular/core';

export type NotificationMessage = {
  message: string;
  description?: string;
  duration?: number;
  type?: 'success' | 'error';
};

@Injectable({
  providedIn: 'root'
})
export class SuccessNotificationService {
  private readonly successNotificationSignal = signal<NotificationMessage | null>(null);
  private readonly errorNotificationSignal = signal<NotificationMessage | null>(null);
  private successTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private errorTimeoutId: ReturnType<typeof setTimeout> | null = null;

  readonly successNotification$ = this.successNotificationSignal.asReadonly();
  readonly errorNotification$ = this.errorNotificationSignal.asReadonly();

  showSuccess(message: string, description?: string, duration: number = 5000): void {
    if (this.successTimeoutId !== null) {
      clearTimeout(this.successTimeoutId);
    }
    this.successNotificationSignal.set({ message, description, duration, type: 'success' });

    this.successTimeoutId = setTimeout(() => {
      this.successTimeoutId = null;
      this.successNotificationSignal.set(null);
    }, duration);
  }

  showError(message: string, description?: string, duration: number = 5000): void {
    if (this.errorTimeoutId !== null) {
      clearTimeout(this.errorTimeoutId);
    }
    this.errorNotificationSignal.set({ message, description, duration, type: 'error' });

    this.errorTimeoutId = setTimeout(() => {
      this.errorTimeoutId = null;
      this.errorNotificationSignal.set(null);
    }, duration);
  }

  hideSuccessNotification(): void {
    if (this.successTimeoutId !== null) {
      clearTimeout(this.successTimeoutId);
      this.successTimeoutId = null;
    }
    this.successNotificationSignal.set(null);
  }

  hideErrorNotification(): void {
    if (this.errorTimeoutId !== null) {
      clearTimeout(this.errorTimeoutId);
      this.errorTimeoutId = null;
    }
    this.errorNotificationSignal.set(null);
  }
}
