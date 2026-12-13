import { Injectable, signal } from '@angular/core';

export interface SessionMascotState {
  active: boolean;
  phase: 'FOCUS' | 'BREAK' | string;
  isRunning: boolean;
  isCompleted: boolean;
  isTimeLow: boolean;
  message: string;
}

const DEFAULT_STATE: SessionMascotState = {
  active: false,
  phase: 'FOCUS',
  isRunning: false,
  isCompleted: false,
  isTimeLow: false,
  message: '',
};

@Injectable({ providedIn: 'root' })
export class PomoAssistantService {
  readonly sessionState = signal<SessionMascotState>(DEFAULT_STATE);

  updateSessionState(state: SessionMascotState): void {
    this.sessionState.set(state);
  }

  clearSessionState(): void {
    this.sessionState.set(DEFAULT_STATE);
  }
}
