import { CommonModule } from '@angular/common';
import { Component, signal, inject, computed, effect, HostListener, ElementRef, AfterViewInit, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { toggleTheme } from '../../shared/theme';
import { Profile, ProfileData } from '../profile/profile';
import { MatDialog } from '@angular/material/dialog';
import { Auth } from '../../core/services/auth';
import { SettingsService } from '../../core/services/settings.service';
import { NotificationService } from '../../core/services/notification.service';
import { FcmService } from '../../core/services/fcm.service';
import { PwaService } from '../../core/services/pwa.service';
import { UserProfileService } from '../../core/services/user-profile.service';
import { Logger } from '../../core/services/logger.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, RouterLinkActive],
  templateUrl: './settings.html',
  styleUrls: ['./settings.scss'],
})
export class Settings implements OnInit, AfterViewInit {
  private hostEl = inject(ElementRef);
  private settingsService = inject(SettingsService);
  private notificationService = inject(NotificationService);
  private fcmService = inject(FcmService);
  protected pwaService = inject(PwaService);
  private userProfileService = inject(UserProfileService);

  // Custom sound dropdown state
  protected soundDropdownOpen = signal(false);

  // Notification permission & test feedback
  protected notificationPermission = signal<NotificationPermission | 'unsupported'>(
    this.notificationService.getPermissionStatus()
  );
  protected testAlertMessage = signal<string>('');
  protected isTestingAlert = signal(false);
  
  // Profile picture from shared service - updates when profile changes
  protected profilePictureUrl = this.userProfileService.profilePictureUrl;
  
  // Sidebar state
  protected sidebarExpanded = signal(true);
  protected isLoggingOut = signal(false);

  // Get settings from service
  protected settings = this.settingsService.getSettingsSignal();
  
  constructor(
    private dialog: MatDialog,
    private router: Router,
    private auth: Auth
  ) {
    // Initialize theme state
    this.updateThemeState();
    
    // Sync local soundType signal with settings service
    effect(() => {
      const currentSoundType = this.settings().sound.type;
      this.soundType.set(currentSoundType);
      Logger.log('Effect: Sound type synced to:', currentSoundType);
    });
    
    // Debug: Log current settings on component init
    Logger.log('Settings component initialized with:', this.settings());
    Logger.log('Sound type from signal:', this.soundType());
  }

  ngOnInit(): void {
    // Auto-collapse sidebar on mobile
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      this.sidebarExpanded.set(false);
    }
    
    // Update theme state when component initializes
    this.updateThemeState();
    
    // Fetch user profile and sync with shared service
    this.auth.fetchAndStoreUserProfile().then(user => {
      if (user) {
        this.userProfileService.updateUserProfile({
          firstName: user.firstName || '',
          lastName: user.lastName || '',
          email: user.email || '',
          profilePictureUrl: user.profilePictureUrl || null,
          backupEmail: user.backupEmail || null,
          isEmailVerified: user.isEmailVerified || false
        });
      }
    }).catch(_err => {
      // Failed to fetch profile - silently handle
    });
  }
  
  // Computed signals that react to settings changes
  protected soundEnabled = computed(() => this.settings().sound.enabled);
  protected soundType = signal(this.settings().sound.type); // Use signal for dropdown binding
  protected volume = computed(() => this.settings().sound.volume);


  // Auto-Start Settings
  protected autoStartBreaks = computed(() => this.settings().autoStart.autoStartBreaks);
  protected autoStartPomodoros = computed(() => this.settings().autoStart.autoStartPomodoros);

  // Other Settings
  protected notificationsEnabled = computed(() => this.settings().notifications);


  // Modal state
  protected showDeleteModal = signal(false);
  protected showSuccessModal = signal(false);
  protected showClearSessionsModal = signal(false);
  protected showClearActivitiesModal = signal(false);

  // Theme state
  protected isDarkMode = signal(false);

  // Sound types for custom selector
  protected allSoundTypes: Array<{
    value: 'bell' | 'chime' | 'digital' | 'soft';
    label: string;
    hint: string;
    icon: string;
  }> = [
    { value: 'bell', label: 'Bell', hint: 'Classic warm bell', icon: 'fa-bell' },
    { value: 'chime', label: 'Chime', hint: 'Gentle melodic chime', icon: 'fa-music' },
    { value: 'digital', label: 'Digital Beep', hint: 'Crisp electronic tone', icon: 'fa-wave-square' },
    { value: 'soft', label: 'Soft Ding', hint: 'Subtle quiet ping', icon: 'fa-feather' }
  ];

  protected selectedSoundMeta = computed(
    () => this.allSoundTypes.find((t) => t.value === this.soundType()) ?? this.allSoundTypes[0]
  );

  protected toggleSoundDropdown(event: MouseEvent): void {
    event.stopPropagation();
    this.soundDropdownOpen.update((open) => !open);
  }

  protected selectSoundType(type: 'bell' | 'chime' | 'digital' | 'soft'): void {
    this.soundDropdownOpen.set(false);
    if (type === this.soundType()) {
      this.settingsService.playSound(type, true);
      return;
    }
    this.onSoundTypeChange(type);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.soundDropdownOpen()) return;
    const target = event.target as HTMLElement | null;
    if (!target || !target.closest('.sound-picker')) {
      this.soundDropdownOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.soundDropdownOpen()) {
      this.soundDropdownOpen.set(false);
    }
  }

  // Toggle sidebar
  protected toggleSidebar(): void {
    this.sidebarExpanded.update((expanded: boolean) => !expanded);
  }

  onToggleTheme(): void {
    // Add haptic feedback for mobile devices
    if ('vibrate' in navigator && typeof (navigator as any).vibrate === 'function') {
      (navigator as any).vibrate(50);
    }
    
    toggleTheme();
    
    // Update theme state after a short delay to ensure DOM has been updated
    setTimeout(() => {
      this.updateThemeState();
    }, 100);
    
    this.showAutoSaveSuccess('Dark Mode');
  }

  private updateThemeState(): void {
    // Check actual DOM state instead of just localStorage
    // This ensures the toggle reflects the actual applied theme
    const actuallyDark = document.documentElement.classList.contains('theme-dark');
    this.isDarkMode.set(actuallyDark);
  }

  // Sound Settings Methods
  protected toggleSound(): void {
    const currentEnabled = this.soundEnabled();
    this.settingsService.updateSoundSettings({ enabled: !currentEnabled });
    this.showAutoSaveSuccess('Notification Sound');
  }

  protected onSoundTypeChange(type: string): void {
    if (!type || type === this.soundType()) return;
    
    const soundType = type as 'bell' | 'chime' | 'digital' | 'soft';
    Logger.log('Sound type changed to:', soundType);
    
    // Update local signal immediately for UI responsiveness
    this.soundType.set(soundType);
    
    // Update settings service (persists to backend)
    this.settingsService.updateSoundSettings({ type: soundType });
    this.showAutoSaveSuccess('Sound Type');
    
    // Auto-play the selected sound so user can hear it
    this.settingsService.playSound(soundType);
  }

  protected onVolumeChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const volume = parseInt(input.value, 10);
    this.settingsService.updateSoundSettings({ volume });
    this.showAutoSaveSuccess('Volume');
    Logger.log('Volume changed to:', volume);
  }



  // Auto-Start Methods
  protected toggleAutoStartBreaks(): void {
    const currentAutoStartBreaks = this.autoStartBreaks();
    this.settingsService.updateAutoStartSettings({ autoStartBreaks: !currentAutoStartBreaks });
    this.showAutoSaveSuccess('Auto-start Breaks');
  }

  protected toggleAutoStartPomodoros(): void {
    const currentAutoStartPomodoros = this.autoStartPomodoros();
    this.settingsService.updateAutoStartSettings({ autoStartPomodoros: !currentAutoStartPomodoros });
    this.showAutoSaveSuccess('Auto-start Pomodoros');
  }

  protected previewSound(): void {
    this.settingsService.playSound(this.soundType(), true);
  }

  protected async testNotificationAlert(): Promise<void> {
    this.isTestingAlert.set(true);
    this.testAlertMessage.set('');
    try {
      const result = await this.notificationService.testDesktopNotification();
      this.notificationPermission.set(result.permission);
      if (result.notificationSent) {
        this.testAlertMessage.set('Alert sent and sound played.');
      } else if (result.permission === 'denied') {
        this.testAlertMessage.set('Sound played, but notifications are blocked in browser site settings.');
      } else if (result.permission === 'unsupported') {
        this.testAlertMessage.set('Sound played. Desktop notifications are not supported in this browser.');
      } else if (result.permission === 'granted') {
        this.testAlertMessage.set('Sound played. Browser allowed notifications, but OS alerts may be muted (check Do Not Disturb).');
      } else {
        this.testAlertMessage.set('Sound played. Allow notifications when prompted to see desktop alerts.');
      }
    } finally {
      this.isTestingAlert.set(false);
      setTimeout(() => this.testAlertMessage.set(''), 5000);
    }
  }

  protected async installPwa(): Promise<void> {
    await this.pwaService.promptInstall();
  }

  // Other Settings Methods
  protected async toggleNotifications(): Promise<void> {
    const currentNotifications = this.notificationsEnabled();
    const newNotificationState = !currentNotifications;

    this.settingsService.updateSettings({ notifications: newNotificationState });
    this.showAutoSaveSuccess('Desktop Notifications');

    if (newNotificationState) {
      // Request browser permission directly inside the user click gesture
      const permission = await this.notificationService.requestPermission();
      this.notificationPermission.set(permission);
      if (permission === 'granted') {
        // Initialize FCM in the background if configured; local SW notifications work regardless
        this.fcmService.initializeFCM().catch(() => {});
      }
    }
  }





  protected onLogout(): void {
    this.isLoggingOut.set(true);
    this.auth.logout()
      .finally(() => {
        this.isLoggingOut.set(false);
      });
  }

  protected navigateTo(route: string): void {
    this.router.navigate([route]);
  }

  // Open profile modal using MatDialog to match other pages
  protected openProfileModal(): void {
    this.dialog
      .open(Profile, {
        width: '550px',
        maxWidth: '90vw',
        panelClass: 'profile-dialog',
      })
      .afterClosed()
      .subscribe((result: ProfileData) => {
        if (result) {
          Logger.log('Profile updated:', result);
          // TODO(Delumen, Ivan): persist profile changes to backend
        }
      });
  }

  // Modal states removed - now using full-width layout

  // Auto-save feedback
  protected autoSaveStatus = signal<'idle' | 'saving' | 'saved'>('idle');
  protected savedSettingName = signal<string>('');

  private showAutoSaveSuccess(settingName: string = 'Settings'): void {
    this.savedSettingName.set(settingName);
    this.autoSaveStatus.set('saving');
    setTimeout(() => {
      this.autoSaveStatus.set('saved');
      setTimeout(() => {
        this.autoSaveStatus.set('idle');
        this.savedSettingName.set('');
      }, 2000);
    }, 300);
  }

  protected onCloseSuccessModal(): void {
    this.showSuccessModal.set(false);
  }

  // Delete account
  protected onDeleteAccount(): void {
    this.showDeleteModal.set(true);
  }

  protected onConfirmDelete(): void {
    this.showDeleteModal.set(false);
    Logger.log('Deleting account...');
    this.auth.deleteAccount()
      .then(() => {
        Logger.log('Account deleted successfully');
      })
      .catch((_error) => {
        alert('Failed to delete account. Please try again.');
      });
  }

  protected onCancelDelete(): void {
    this.showDeleteModal.set(false);
  }

  // Clear Session History
  protected onClearSessions(): void {
    this.showClearSessionsModal.set(true);
  }

  protected onConfirmClearSessions(): void {
    this.showClearSessionsModal.set(false);
    Logger.log('Clearing session history...');
    this.settingsService.clearSessionHistory().subscribe({
      next: (response) => {
        Logger.log('Session history cleared:', response.message);
        this.showSuccessModal.set(true);
      },
      error: (_error) => {
        alert('Failed to clear session history. Please try again.');
      }
    });
  }

  protected onCancelClearSessions(): void {
    this.showClearSessionsModal.set(false);
  }

  // Clear Activity Data
  protected onClearActivities(): void {
    this.showClearActivitiesModal.set(true);
  }

  protected onConfirmClearActivities(): void {
    this.showClearActivitiesModal.set(false);
    Logger.log('Clearing activity data...');
    this.settingsService.clearActivityData().subscribe({
      next: (response) => {
        Logger.log('Activity data cleared:', response.message);
        this.showSuccessModal.set(true);
      },
      error: (_error) => {
        alert('Failed to clear activity data. Please try again.');
      }
    });
  }

  protected onCancelClearActivities(): void {
    this.showClearActivitiesModal.set(false);
  }

  ngAfterViewInit(): void {
    // View initialized
  }
}
