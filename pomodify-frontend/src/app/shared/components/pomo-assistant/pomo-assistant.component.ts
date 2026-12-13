import { Component, OnInit, OnDestroy, inject, signal, computed, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Router, NavigationEnd } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { PomoAssistantService } from '../../../core/services/pomo-assistant.service';

type AssistantActionMode = 'wizard' | 'quick' | 'custom';

@Component({
  selector: 'app-pomo-assistant',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (isVisible()) {
      <div
        class="pomo-dock"
        [class.session-mode]="isSessionRoute()"
        [class.minimized]="minimized()"
        [class.bubble-open]="bubbleOpen()">

        <!-- Interactive Assistant Menu (opens on click or welcome) -->
        @if (bubbleOpen() && !minimized()) {
          <div class="pomo-card" role="dialog" aria-label="Pomo Assistant">
            <div class="pomo-card-header">
              <span class="pomo-name">
                <i class="fa-solid fa-sparkles"></i> Pomo
              </span>
              <button
                type="button"
                class="pomo-icon-btn"
                (click)="dismissBubble($event)"
                title="Close menu"
                aria-label="Close menu">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>

            <p class="pomo-message">{{ currentMessage() }}</p>

            @if (isAuthenticatedRoute()) {
              <div class="pomo-action-list">
                @if (isSessionRoute()) {
                  <button type="button" class="pomo-action-item wizard" (click)="triggerSessionSuggest($event)">
                    <span class="pomo-action-icon wizard">
                      <i class="fa-solid fa-wand-magic-sparkles"></i>
                    </span>
                    <span class="pomo-action-copy">
                      <span class="pomo-action-title">Suggest 3 Next Tasks</span>
                      <span class="pomo-action-desc">AI tasks &amp; tip for this session</span>
                    </span>
                  </button>
                }

                <button type="button" class="pomo-action-item" [class.wizard]="!isSessionRoute()" (click)="triggerAction('wizard', $event)">
                  <span class="pomo-action-icon wizard">
                    <i class="fa-solid fa-compass"></i>
                  </span>
                  <span class="pomo-action-copy">
                    <span class="pomo-action-title">Generate a Plan</span>
                    <span class="pomo-action-desc">AI-powered study plan</span>
                  </span>
                </button>

                <button type="button" class="pomo-action-item quick" (click)="triggerAction('quick', $event)">
                  <span class="pomo-action-icon quick">
                    <i class="fa-solid fa-bolt"></i>
                  </span>
                  <span class="pomo-action-copy">
                    <span class="pomo-action-title">Quick Focus</span>
                    <span class="pomo-action-desc">Start 25min session now</span>
                  </span>
                </button>

                <button type="button" class="pomo-action-item custom" (click)="triggerAction('custom', $event)">
                  <span class="pomo-action-icon custom">
                    <i class="fa-solid fa-pen-to-square"></i>
                  </span>
                  <span class="pomo-action-copy">
                    <span class="pomo-action-title">Custom Activity</span>
                    <span class="pomo-action-desc">Create your own</span>
                  </span>
                </button>
              </div>

              <div class="pomo-footer-row">
                <button type="button" class="pomo-tip-btn" (click)="nextTip($event)">
                  <i class="fa-solid fa-lightbulb"></i>
                  Give me a study tip
                </button>
              </div>
            }
          </div>
        } @else if (showEncouragementPill() && !minimized()) {
          <!-- Live Encouraging Speech Bubble during Focus / Break / Welcome -->
          <div class="pomo-encourage-pill" (click)="onAvatarClick()" title="Click Pomo to see what he can help with">
            <span>{{ encouragementText() }}</span>
            <i class="fa-solid" [ngClass]="encouragementIcon()"></i>
          </div>
        }

        <div class="pomo-avatar-wrap">
          @if (!minimized()) {
            <button
              type="button"
              class="pomo-minimize-btn"
              (click)="toggleMinimize($event)"
              title="Minimize Pomo"
              aria-label="Minimize Pomo">
              <i class="fa-solid fa-minus"></i>
            </button>
          }

          <button
            type="button"
            class="pomo-avatar-btn"
            [class.bouncing]="isSessionRoute() && sessionState().isRunning && !sessionState().isTimeLow"
            [class.celebrating]="isSessionRoute() && sessionState().isCompleted"
            [class.shake]="isSessionRoute() && sessionState().isTimeLow"
            (click)="onAvatarClick()"
            [title]="minimized() ? 'Open Pomo' : 'Click Pomo — ask what you want to do'"
            [attr.aria-label]="minimized() ? 'Open Pomo' : 'Open Pomo Assistant'">
            <img
              src="/assets/images/pomodify-mascoot.png"
              alt="Pomo Assistant"
              class="pomo-img" />
            @if (minimized()) {
              <span class="pomo-mini-label">Pomo</span>
            }
          </button>
        </div>
      </div>
    }
  `,
  styles: [`
    .pomo-dock {
      position: fixed;
      right: 16px;
      bottom: 14px;
      z-index: 1050;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 10px;
      pointer-events: none;
      transition: all 0.3s ease;

      &.session-mode {
        right: auto;
        left: 36px;
        bottom: 52px;
        align-items: flex-start;

        .pomo-card::after {
          right: auto;
          left: 56px;
        }

        .pomo-img {
          width: 164px;
          height: 164px;
        }

        .pomo-minimize-btn {
          left: auto;
          right: 6px;
        }
      }

      &.minimized {
        bottom: 16px;
      }
    }

    .pomo-encourage-pill {
      pointer-events: auto;
      cursor: pointer;
      background: var(--card, #ffffff);
      color: var(--text, #2c3e50);
      border: 1.5px solid rgba(95, 169, 164, 0.38);
      border-radius: 999px;
      padding: 8px 16px;
      font-size: 13.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      box-shadow: 0 10px 26px rgba(95, 169, 164, 0.22);
      position: relative;
      animation: pomoCardIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);

      i {
        color: #5fa9a4;
        font-size: 13px;
      }

      &::after {
        content: '';
        position: absolute;
        bottom: -6px;
        left: 48px;
        width: 10px;
        height: 10px;
        background: var(--card, #ffffff);
        border-right: 1.5px solid rgba(95, 169, 164, 0.38);
        border-bottom: 1.5px solid rgba(95, 169, 164, 0.38);
        transform: rotate(45deg);
      }

      &:hover {
        transform: translateY(-2px);
        border-color: #5fa9a4;
      }
    }

    .pomo-card {
      pointer-events: auto;
      width: 300px;
      max-width: calc(100vw - 32px);
      background: var(--card, #ffffff);
      color: var(--text, #2c3e50);
      border: 1px solid rgba(95, 169, 164, 0.32);
      border-radius: 18px;
      padding: 16px;
      box-shadow: 0 16px 40px rgba(44, 62, 80, 0.18);
      position: relative;
      animation: pomoCardIn 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);

      &::after {
        content: '';
        position: absolute;
        bottom: -7px;
        right: 46px;
        width: 12px;
        height: 12px;
        background: var(--card, #ffffff);
        border-right: 1px solid rgba(95, 169, 164, 0.32);
        border-bottom: 1px solid rgba(95, 169, 164, 0.32);
        transform: rotate(45deg);
      }
    }

    .pomo-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }

    .pomo-name {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
      color: #2B7A75;
    }

    .pomo-icon-btn {
      width: 26px;
      height: 26px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--muted, #7f8c8d);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease, color 0.15s ease;

      &:hover {
        background: rgba(95, 169, 164, 0.14);
        color: var(--text, #2c3e50);
      }
    }

    .pomo-message {
      margin: 0 0 12px 0;
      font-size: 13.5px;
      line-height: 1.45;
      color: var(--text, #2c3e50);
    }

    .pomo-action-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .pomo-action-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid rgba(95, 169, 164, 0.22);
      background: rgba(95, 169, 164, 0.06);
      color: var(--text, #2c3e50);
      text-align: left;
      cursor: pointer;
      transition: all 0.2s ease;

      &:hover {
        transform: translateY(-1px);
        border-color: rgba(95, 169, 164, 0.45);
        background: rgba(95, 169, 164, 0.14);
        box-shadow: 0 6px 16px rgba(44, 62, 80, 0.08);
      }

      &.wizard {
        border-color: rgba(217, 70, 50, 0.25);
        background: rgba(217, 70, 50, 0.06);

        &:hover {
          border-color: rgba(217, 70, 50, 0.5);
          background: rgba(217, 70, 50, 0.12);
        }
      }
    }

    .pomo-action-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 15px;
      color: #ffffff;
      flex-shrink: 0;

      &.wizard {
        background: #D94632;
      }
      &.quick {
        background: #D97706;
      }
      &.custom {
        background: #2B7A75;
      }
    }

    .pomo-action-copy {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .pomo-action-title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--text, #2c3e50);
    }

    .pomo-action-desc {
      font-size: 11.5px;
      color: var(--muted, #7f8c8d);
    }

    .pomo-footer-row {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid rgba(95, 169, 164, 0.18);
      display: flex;
      justify-content: center;
    }

    .pomo-tip-btn {
      background: transparent;
      border: none;
      color: #5fa9a4;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border-radius: 6px;
      transition: background 0.15s ease;

      &:hover {
        background: rgba(95, 169, 164, 0.12);
      }
    }

    .pomo-avatar-wrap {
      position: relative;
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
    }

    .pomo-minimize-btn {
      position: absolute;
      top: 0;
      left: 0;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      border: 1px solid rgba(95, 169, 164, 0.3);
      background: var(--card, #ffffff);
      color: var(--muted, #7f8c8d);
      font-size: 10px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity 0.2s ease, transform 0.2s ease;
      z-index: 2;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);

      &:hover {
        color: var(--text, #2c3e50);
        transform: scale(1.08);
      }
    }

    .pomo-avatar-wrap:hover .pomo-minimize-btn {
      opacity: 1;
    }

    .pomo-avatar-btn {
      background: transparent;
      border: none;
      padding: 0;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);

      &:hover {
        transform: translateY(-4px) scale(1.06);
      }

      &.bouncing .pomo-img {
        animation: pomoBounceFocus 1.4s ease-in-out infinite;
      }

      &.celebrating .pomo-img {
        animation: pomoCelebrate 0.9s ease-in-out infinite;
      }

      &.shake .pomo-img {
        animation: pomoShake 0.45s ease-in-out infinite;
      }
    }

    .pomo-img {
      width: 96px;
      height: 96px;
      object-fit: contain;
      filter: drop-shadow(0 12px 22px rgba(95, 169, 164, 0.35));
      animation: pomoFloat 3.4s ease-in-out infinite;
    }

    .pomo-dock.minimized {
      .pomo-avatar-btn {
        background: var(--card, #ffffff);
        border: 1px solid rgba(95, 169, 164, 0.35);
        border-radius: 999px;
        padding: 4px 12px 4px 6px;
        box-shadow: 0 6px 18px rgba(44, 62, 80, 0.14);
      }

      .pomo-img {
        width: 38px;
        height: 38px;
        animation: none;
        filter: none;
      }

      .pomo-mini-label {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--text, #2c3e50);
      }
    }

    @keyframes pomoFloat {
      0%, 100% {
        transform: translateY(0) rotate(-1deg);
      }
      50% {
        transform: translateY(-6px) rotate(1.5deg);
      }
    }

    @keyframes pomoBounceFocus {
      0%, 100% {
        transform: translateY(0) scale(1);
      }
      50% {
        transform: translateY(-10px) scale(1.04);
      }
    }

    @keyframes pomoCelebrate {
      0%, 100% {
        transform: translateY(0) rotate(-4deg) scale(1.02);
      }
      50% {
        transform: translateY(-14px) rotate(5deg) scale(1.08);
      }
    }

    @keyframes pomoShake {
      0%, 100% {
        transform: translateX(0) rotate(0deg);
      }
      25% {
        transform: translateX(-3px) rotate(-3deg);
      }
      75% {
        transform: translateX(3px) rotate(3deg);
      }
    }

    @keyframes pomoCardIn {
      from {
        opacity: 0;
        transform: translateY(10px) scale(0.95);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    @media (max-width: 1200px) {
      .pomo-dock.session-mode {
        left: 16px;
        bottom: 14px;

        .pomo-img {
          width: 84px;
          height: 84px;
        }
      }
    }

    @media (max-width: 1024px) {
      .pomo-dock {
        right: 16px;
        bottom: 14px;
      }

      .pomo-img {
        width: 84px;
        height: 84px;
      }
    }

    @media (max-width: 640px) {
      .pomo-dock,
      .pomo-dock.session-mode {
        right: 12px;
        left: auto;
        bottom: 12px;
      }

      .pomo-img,
      .pomo-dock.session-mode .pomo-img {
        width: 64px;
        height: 64px;
      }

      .pomo-bubble {
        width: min(300px, calc(100vw - 24px));
        right: 0;
        left: auto;
      }
    }
  `],
})
export class PomoAssistantComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly pomoService = inject(PomoAssistantService);

  private routerSub: Subscription | null = null;
  private autoHideTimer: ReturnType<typeof setTimeout> | null = null;

  protected currentUrl = signal<string>('/');
  protected bubbleOpen = signal<boolean>(false);
  protected minimized = signal<boolean>(false);
  protected customTip = signal<string | null>(null);
  protected readonly sessionState = this.pomoService.sessionState;

  private previousUrl = '';
  private tipIndex = 0;
  private readonly studyTips = [
    'Break big topics into 25-minute chunks — small wins build unstoppable momentum!',
    'Click "Suggest 3 Next Tasks" to generate fresh, non-duplicate tasks for your session.',
    'Take your 5-minute breaks away from the screen to reset your focus.',
    'Use "Generate a Plan" to get Beginner & Intermediate study paths for any topic!',
    'Check off tasks as you finish them to watch your progress bar fill up.',
  ];

  protected isVisible = computed(() => this.isAuthenticatedRoute());

  protected isSessionRoute = computed(() => this.currentUrl().includes('/sessions/'));

  protected isAuthenticatedRoute = computed(() => {
    const url = this.currentUrl();
    return (
      url.startsWith('/dashboard') ||
      url.startsWith('/activities') ||
      url.startsWith('/report') ||
      url.startsWith('/settings')
    );
  });

  protected welcomePill = signal<boolean>(false);

  protected showEncouragementPill = computed(() => {
    if (this.welcomePill()) return true;
    if (!this.isSessionRoute()) return false;
    const s = this.sessionState();
    return s.active && (s.isRunning || s.isCompleted || !!s.message);
  });

  protected encouragementText = computed(() => {
    if (this.welcomePill() && !this.isSessionRoute()) {
      return 'Welcome back — click me to plan!';
    }
    const s = this.sessionState();
    if (s.message) return s.message;
    if (s.isCompleted) return 'Session complete!';
    if (s.isRunning) return s.phase === 'FOCUS' ? 'Stay Focused!' : 'Enjoy Your Break!';
    return 'Ready to focus?';
  });

  protected encouragementIcon = computed(() => {
    const s = this.sessionState();
    if (s.isCompleted) return 'fa-trophy';
    if (s.isRunning) return s.phase === 'FOCUS' ? 'fa-bullseye' : 'fa-star';
    return 'fa-sparkles';
  });

  protected currentMessage = computed(() => {
    const custom = this.customTip();
    if (custom) return custom;

    const url = this.currentUrl();
    if (url.startsWith('/login')) {
      return "Hi, I'm Pomo! Welcome back — sign in and let's get into a great focus flow.";
    }
    if (url.startsWith('/signup')) {
      return "Hi, I'm Pomo! Create your account and I'll help you plan your first study session.";
    }
    if (url.includes('/sessions/')) {
      return "Hey! What would you like to do? I can suggest next tasks, build a new plan, or share a study tip.";
    }
    if (url.startsWith('/dashboard')) {
      return "Welcome back! What would you like to do today?";
    }
    if (url.startsWith('/activities')) {
      return 'Pick an activity or let me help you create a new one!';
    }
    if (url.startsWith('/report')) {
      return 'Great job tracking your sessions — consistency pays off!';
    }
    if (url.startsWith('/settings')) {
      return 'Tune your timer, sounds, and theme so Pomodify feels just right.';
    }
    return "Hi, I'm Pomo! What would you like to do?";
  });

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.handleUrlChange(this.router.url);

    this.routerSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => this.handleUrlChange(e.urlAfterRedirects || e.url));
  }

  private handleUrlChange(url: string): void {
    const prev = this.previousUrl;
    this.previousUrl = url;
    this.currentUrl.set(url);
    this.customTip.set(null);

    if (this.autoHideTimer) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }

    // Non-blocking compact greeting pill on /dashboard immediately after logging in
    const justLoggedIn = (prev.startsWith('/login') || prev.startsWith('/signup') || prev === '') && url.startsWith('/dashboard');
    this.welcomePill.set(false);
    if (justLoggedIn) {
      this.minimized.set(false);
      this.bubbleOpen.set(false);
      this.welcomePill.set(true);
      this.autoHideTimer = setTimeout(() => {
        this.welcomePill.set(false);
      }, 7000);
    } else {
      this.bubbleOpen.set(false);
    }
  }

  protected onAvatarClick(): void {
    if (this.minimized()) {
      this.minimized.set(false);
      this.bubbleOpen.set(true);
      return;
    }
    this.bubbleOpen.update(v => !v);
  }

  protected toggleMinimize(event: Event): void {
    event.stopPropagation();
    this.bubbleOpen.set(false);
    this.minimized.set(true);
  }

  protected dismissBubble(event: Event): void {
    event.stopPropagation();
    this.bubbleOpen.set(false);
  }

  protected nextTip(event: Event): void {
    event.stopPropagation();
    const tip = this.studyTips[this.tipIndex % this.studyTips.length];
    this.tipIndex++;
    this.customTip.set(tip);
  }

  protected triggerSessionSuggest(event: Event): void {
    event.stopPropagation();
    this.bubbleOpen.set(false);
    window.dispatchEvent(new CustomEvent('pomodify:session-ai-suggest'));
  }

  protected triggerAction(mode: AssistantActionMode, event: Event): void {
    event.stopPropagation();
    this.bubbleOpen.set(false);
    if (this.currentUrl().startsWith('/dashboard')) {
      window.dispatchEvent(new CustomEvent('pomodify:assistant-action', { detail: { mode } }));
    } else {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('pomo_pending_action', mode);
      }
      this.router.navigate(['/dashboard']);
    }
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    if (this.autoHideTimer) clearTimeout(this.autoHideTimer);
  }
}
