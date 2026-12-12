import { Component, input, model, computed, effect, AfterViewInit, OnDestroy, ViewChild, ElementRef, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Logger } from '../../../core/services/logger.service';

/**
 * Constraints for time picker values
 */
export interface TimePickerConstraints {
  minMinutes: number;
  maxMinutes: number;
  minSeconds: number;
  maxSeconds: number;
}

/**
 * Pure Presentation Component (Dumb Component)
 * Digital Clock Picker with iOS-style scroll snap
 */
@Component({
  selector: 'app-digital-clock-picker',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="digital-clock-picker">
      <div class="time-display">
        <!-- Minutes -->
        <div class="time-section">
          <div class="section-label">MINUTES</div>
          <div class="digit-wrapper">
            <div class="fade-overlay top"></div>
            
            <!-- Scrollable List -->
            <div class="digit-container" #minutesScroll [class.hidden]="editingMinutes()">
              @for (min of minutesRange(); track min) {
                <div 
                  class="digit-option" 
                  [class.selected]="min === time().minutes"
                  (click)="onMinuteClick(min)">
                  {{ min.toString().padStart(2, '0') }}
                </div>
              }
            </div>

            <!-- Input for Editing -->
            @if (editingMinutes()) {
              <div class="input-container">
                <input 
                  #minutesInput
                  type="number" 
                  class="digit-input" 
                  [ngModel]="time().minutes" 
                  (ngModelChange)="updateMinutes($event)"
                  (blur)="finishEditMinutes()" 
                  (keydown.enter)="finishEditMinutes()"
                  (keydown.tab)="onTabFromMinutes()"
                  [min]="effectiveMinMinutes()"
                  [max]="effectiveMaxMinutes()">
              </div>
            }

            <div class="fade-overlay bottom"></div>
          </div>
        </div>

        <div class="colon">:</div>

        <!-- Seconds -->
        <div class="time-section">
          <div class="section-label">SECONDS</div>
          <div class="digit-wrapper">
            <div class="fade-overlay top"></div>
            
            <!-- Scrollable List -->
            <div class="digit-container" #secondsScroll [class.hidden]="editingSeconds()">
              @for (sec of secondsRange(); track sec) {
                <div 
                  class="digit-option" 
                  [class.selected]="sec === time().seconds"
                  (click)="onSecondClick(sec)">
                  {{ sec.toString().padStart(2, '0') }}
                </div>
              }
            </div>

            <!-- Input for Editing -->
            @if (editingSeconds()) {
              <div class="input-container">
                <input 
                  #secondsInput
                  type="number" 
                  class="digit-input" 
                  [ngModel]="time().seconds" 
                  (ngModelChange)="updateSeconds($event)"
                  (blur)="finishEditSeconds()" 
                  (keydown.enter)="finishEditSeconds()"
                  (keydown.tab)="onTabFromSeconds()"
                  [min]="effectiveMinSeconds()"
                  [max]="effectiveMaxSeconds()">
              </div>
            }

            <div class="fade-overlay bottom"></div>
          </div>
        </div>
      </div>

      @if (!isEditable()) {
        <div class="overlay-disabled"></div>
      }
    </div>
  `,
  styles: [`
    .digital-clock-picker {
      position: relative;
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 20px 32px;
      user-select: none;
      width: 100%;
      background: #F5F3FF;
      border-radius: 16px;
      height: 240px;
      overflow: hidden;
      box-sizing: border-box;
    }

    .time-display {
      display: flex;
      align-items: center;
      justify-content: space-around;
      gap: 1.5rem;
      width: 100%;
      height: 100%;
    }

    .time-section {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      flex: 1;
      height: 100%;
      max-width: 350px;
    }

    .section-label {
      font-size: 11px;
      font-weight: 600;
      color: #9CA3AF;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      margin-bottom: 4px;
    }

    .digit-wrapper {
      position: relative;
      width: 100%;
      height: 160px;
      overflow: hidden !important;
      -webkit-mask-image: linear-gradient(to bottom, transparent 0, black 60px, black calc(100% - 60px), transparent 100%);
      mask-image: linear-gradient(to bottom, transparent 0, black 60px, black calc(100% - 60px), transparent 100%);
    }

    .fade-overlay {
      position: absolute;
      left: 0;
      right: 0;
      height: 60px;
      pointer-events: none;
      z-index: 2;
      
      &.top {
        top: 0;
        background: linear-gradient(180deg, #F5F3FF 0%, rgba(245, 243, 255, 0) 100%);
      }
      
      &.bottom {
        bottom: 0;
        background: linear-gradient(0deg, #F5F3FF 0%, rgba(245, 243, 255, 0) 100%);
      }
    }

    .digit-container {
      width: 100%;
      height: 160px;
      overflow-y: scroll;
      overflow-x: hidden;
      scroll-snap-type: y mandatory;
      scrollbar-width: none !important;
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      -ms-overflow-style: none !important;
      scroll-behavior: smooth;
      
      &::-webkit-scrollbar {
        display: none !important;
      }
      
      &.hidden {
        visibility: hidden;
      }
    }

    .input-container {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10;
    }

    .digit-input {
      font-size: 7rem;
      font-weight: 900;
      color: #5FA9A4;
      background: transparent;
      border: none;
      width: 100%;
      text-align: center;
      font-family: 'Segoe UI', 'Arial', sans-serif;
      outline: none;
      padding: 0;
      margin: 0;
      -moz-appearance: textfield;

      &::-webkit-outer-spin-button,
      &::-webkit-inner-spin-button {
        -webkit-appearance: none;
        margin: 0;
      }
    }

    .digit-option {
      font-size: 7rem;
      font-weight: 800;
      color: #E5E7EB;
      height: 160px;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      scroll-snap-align: center;
      cursor: pointer;
      transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
      font-family: 'Segoe UI', 'Arial', sans-serif;
      flex-shrink: 0;

      &:hover {
        color: #5FA9A4;
        transform: scale(1.05);
      }

      &.selected {
        color: #5FA9A4;
        font-weight: 900;
        transform: scale(1.1);
        
        &:hover {
            cursor: text;
            text-shadow: 0 0 10px rgba(95, 169, 164, 0.3);
        }
      }
    }

    .colon {
      font-size: 7rem;
      font-weight: 900;
      color: #5FA9A4;
      margin: 0;
      padding-top: 25px;
      flex-shrink: 0;
      width: 60px;
      text-align: center;
    }

    .overlay-disabled {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0, 0, 0, 0.3);
      border-radius: 20px;
      cursor: not-allowed;
      backdrop-filter: blur(2px);
    }

    @media (max-width: 600px) {
      .digital-clock-picker {
        padding: 8px;
        height: 100px;
        border-radius: 8px;
        width: 100%;
        max-width: 100%;
        box-sizing: border-box;
        overflow: hidden;
      }

      .time-display {
        gap: 6px;
        justify-content: center;
        align-items: center;
        width: 100%;
        max-width: 100%;
      }

      .time-section {
        gap: 2px;
        width: 70px;
        min-width: 70px;
        max-width: 70px;
        flex: 0 0 70px;
      }

      .section-label {
        font-size: 8px;
        letter-spacing: 0.3px;
        margin-bottom: 1px;
      }

      .digit-wrapper {
        height: 60px;
        -webkit-mask-image: linear-gradient(to bottom, transparent 0, black 12px, black calc(100% - 12px), transparent 100%);
        mask-image: linear-gradient(to bottom, transparent 0, black 12px, black calc(100% - 12px), transparent 100%);
      }

      .fade-overlay {
        height: 12px;
      }

      .digit-container {
        height: 60px;
      }

      .digit-option {
        font-size: 1.6rem;
        height: 60px;
        
        &:hover {
          transform: none;
        }

        &.selected {
          transform: none;
        }
      }

      .colon {
        font-size: 1.6rem;
        width: 16px;
        min-width: 16px;
        padding-top: 12px;
        flex: 0 0 16px;
      }
    }
  `]
})
export class DigitalClockPickerComponent implements AfterViewInit, OnDestroy {
  // ModelSignal for two-way binding
  time = model.required<{ minutes: number; seconds: number }>();
  
  // Input for editable state
  isEditable = input<boolean>(true);
  
  // Input for constraints (optional)
  constraints = input<TimePickerConstraints | null>(null);

  // ViewChild references for auto-scroll
  @ViewChild('minutesScroll') minutesScrollRef!: ElementRef<HTMLDivElement>;
  @ViewChild('secondsScroll') secondsScrollRef!: ElementRef<HTMLDivElement>;

  // Effective min/max values based on constraints
  effectiveMinMinutes = computed(() => this.constraints()?.minMinutes ?? 0);
  effectiveMaxMinutes = computed(() => this.constraints()?.maxMinutes ?? 60);
  effectiveMinSeconds = computed(() => this.constraints()?.minSeconds ?? 0);
  effectiveMaxSeconds = computed(() => this.constraints()?.maxSeconds ?? 59);

  // Generate number arrays based on constraints
  minutesRange = computed(() => {
    const min = this.effectiveMinMinutes();
    const max = this.effectiveMaxMinutes();
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
  });
  
  secondsRange = computed(() => {
    const min = this.effectiveMinSeconds();
    const max = this.effectiveMaxSeconds();
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
  });

  // Scroll debounce timers and listeners
  private minutesScrollTimeout: ReturnType<typeof setTimeout> | null = null;
  private secondsScrollTimeout: ReturnType<typeof setTimeout> | null = null;
  private setupListenersTimeout: ReturnType<typeof setTimeout> | null = null;
  private scrollToSelectedTimeout: ReturnType<typeof setTimeout> | null = null;
  private focusTimeout: ReturnType<typeof setTimeout> | null = null;
  private minutesScrollListener: (() => void) | null = null;
  private secondsScrollListener: (() => void) | null = null;
  private isInitialScroll = true;

  // Editing state
  editingMinutes = signal(false);
  editingSeconds = signal(false);

  @ViewChild('minutesInput') minutesInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('secondsInput') secondsInputRef?: ElementRef<HTMLInputElement>;

  constructor() {
    // Auto-scroll to selected values when time changes
    effect(() => {
      const currentTime = this.time();
      // Only scroll if not editing
      if (!this.editingMinutes() && !this.editingSeconds()) {
        this.scrollToSelected();
      }
    });
  }

  onMinuteClick(min: number) {
    if (!this.isEditable()) return;
    if (min === this.time().minutes) {
      this.editingMinutes.set(true);
      if (this.focusTimeout) clearTimeout(this.focusTimeout);
      this.focusTimeout = setTimeout(() => this.minutesInputRef?.nativeElement.focus(), 50);
    } else {
      this.selectMinute(min);
    }
  }

  onSecondClick(sec: number) {
    if (!this.isEditable()) return;
    if (sec === this.time().seconds) {
      this.editingSeconds.set(true);
      if (this.focusTimeout) clearTimeout(this.focusTimeout);
      this.focusTimeout = setTimeout(() => this.secondsInputRef?.nativeElement.focus(), 50);
    } else {
      this.selectSecond(sec);
    }
  }

  /**
   * Clamp a value to the valid range
   */
  private clampMinutes(val: number): number {
    const min = this.effectiveMinMinutes();
    const max = this.effectiveMaxMinutes();
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  private clampSeconds(val: number): number {
    const min = this.effectiveMinSeconds();
    const max = this.effectiveMaxSeconds();
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  updateMinutes(val: number) {
    if (val === null || val === undefined) return;
    // Don't clamp during typing, only on blur
    this.time.update(t => ({ ...t, minutes: val }));
  }

  updateSeconds(val: number) {
    if (val === null || val === undefined) return;
    // Don't clamp during typing, only on blur
    this.time.update(t => ({ ...t, seconds: val }));
  }

  finishEditMinutes() {
    // Clamp value on blur
    const clamped = this.clampMinutes(this.time().minutes);
    if (clamped !== this.time().minutes) {
      this.time.update(t => ({ ...t, minutes: clamped }));
    }
    this.editingMinutes.set(false);
    this.scrollToSelected();
  }

  finishEditSeconds() {
    // Clamp value on blur
    const clamped = this.clampSeconds(this.time().seconds);
    if (clamped !== this.time().seconds) {
      this.time.update(t => ({ ...t, seconds: clamped }));
    }
    this.editingSeconds.set(false);
    this.scrollToSelected();
  }

  onTabFromMinutes() {
    // Commit the minutes value and move focus to seconds
    this.finishEditMinutes();
    // Start editing seconds
    this.editingSeconds.set(true);
    if (this.focusTimeout) clearTimeout(this.focusTimeout);
    this.focusTimeout = setTimeout(() => this.secondsInputRef?.nativeElement.focus(), 50);
  }

  onTabFromSeconds() {
    // Commit the seconds value - the blur will handle the rest
    this.finishEditSeconds();
  }

  ngAfterViewInit() {
    this.scrollToSelected();
    
    // Add scroll listeners to detect scroll-based selection
    this.setupListenersTimeout = setTimeout(() => {
      this.setupScrollListeners();
      this.isInitialScroll = false;
    }, 200);
  }

  ngOnDestroy() {
    if (this.minutesScrollRef && this.minutesScrollListener) {
      this.minutesScrollRef.nativeElement.removeEventListener('scroll', this.minutesScrollListener);
      this.minutesScrollListener = null;
    }
    if (this.secondsScrollRef && this.secondsScrollListener) {
      this.secondsScrollRef.nativeElement.removeEventListener('scroll', this.secondsScrollListener);
      this.secondsScrollListener = null;
    }
    if (this.minutesScrollTimeout) {
      clearTimeout(this.minutesScrollTimeout);
      this.minutesScrollTimeout = null;
    }
    if (this.secondsScrollTimeout) {
      clearTimeout(this.secondsScrollTimeout);
      this.secondsScrollTimeout = null;
    }
    if (this.setupListenersTimeout) {
      clearTimeout(this.setupListenersTimeout);
      this.setupListenersTimeout = null;
    }
    if (this.scrollToSelectedTimeout) {
      clearTimeout(this.scrollToSelectedTimeout);
      this.scrollToSelectedTimeout = null;
    }
    if (this.focusTimeout) {
      clearTimeout(this.focusTimeout);
      this.focusTimeout = null;
    }
  }

  private setupScrollListeners() {
    if (this.minutesScrollRef) {
      this.minutesScrollListener = () => {
        if (this.isInitialScroll) return;
        if (this.minutesScrollTimeout) clearTimeout(this.minutesScrollTimeout);
        this.minutesScrollTimeout = setTimeout(() => {
          this.detectMinuteFromScroll();
        }, 100);
      };
      this.minutesScrollRef.nativeElement.addEventListener('scroll', this.minutesScrollListener);
    }

    if (this.secondsScrollRef) {
      this.secondsScrollListener = () => {
        if (this.isInitialScroll) return;
        if (this.secondsScrollTimeout) clearTimeout(this.secondsScrollTimeout);
        this.secondsScrollTimeout = setTimeout(() => {
          this.detectSecondFromScroll();
        }, 100);
      };
      this.secondsScrollRef.nativeElement.addEventListener('scroll', this.secondsScrollListener);
    }
  }

  private detectMinuteFromScroll() {
    if (!this.isEditable() || !this.minutesScrollRef) return;
    
    const container = this.minutesScrollRef.nativeElement;
    const itemHeight = container.querySelector('.digit-option')?.clientHeight || 160;
    const scrollTop = container.scrollTop;
    const selectedIndex = Math.round(scrollTop / itemHeight);
    
    // Map scroll index to actual minute value based on range
    const minutesArray = this.minutesRange();
    const newMinute = minutesArray[Math.min(selectedIndex, minutesArray.length - 1)] ?? this.effectiveMinMinutes();
    
    if (newMinute !== this.time().minutes) {
      Logger.log('📜 Scroll detected minute:', newMinute);
      this.time.update(t => ({ ...t, minutes: newMinute }));
    }
  }

  private detectSecondFromScroll() {
    if (!this.isEditable() || !this.secondsScrollRef) return;
    
    const container = this.secondsScrollRef.nativeElement;
    const itemHeight = container.querySelector('.digit-option')?.clientHeight || 160;
    const scrollTop = container.scrollTop;
    const selectedIndex = Math.round(scrollTop / itemHeight);
    
    // Map scroll index to actual second value based on range
    const secondsArray = this.secondsRange();
    const newSecond = secondsArray[Math.min(selectedIndex, secondsArray.length - 1)] ?? this.effectiveMinSeconds();
    
    if (newSecond !== this.time().seconds) {
      Logger.log('📜 Scroll detected second:', newSecond);
      this.time.update(t => ({ ...t, seconds: newSecond }));
    }
  }

  selectMinute(min: number) {
    if (!this.isEditable()) return;
    this.time.update(t => ({ ...t, minutes: min }));
  }

  selectSecond(sec: number) {
    if (!this.isEditable()) return;
    this.time.update(t => ({ ...t, seconds: sec }));
  }

  private scrollToSelected() {
    if (this.scrollToSelectedTimeout) clearTimeout(this.scrollToSelectedTimeout);
    this.scrollToSelectedTimeout = setTimeout(() => {
      if (this.minutesScrollRef) {
        const minuteElement = this.minutesScrollRef.nativeElement
          .querySelector('.digit-option.selected') as HTMLElement;
        if (minuteElement) {
          minuteElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }

      if (this.secondsScrollRef) {
        const secondElement = this.secondsScrollRef.nativeElement
          .querySelector('.digit-option.selected') as HTMLElement;
        if (secondElement) {
          secondElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }, 50);
  }
}
