import { CommonModule } from '@angular/common';
import { Component, computed, signal, HostListener, inject, OnInit } from '@angular/core';
import { RouterModule, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { filter, switchMap, map } from 'rxjs/operators';
import { toggleTheme } from '../../shared/theme';
import { API } from '../../core/config/api.config';
import {
  CreateActivityModal,
  ActivityData as CreateActivityModalData,
} from '../../shared/components/create-activity-modal/create-activity-modal';
import { Profile, ProfileData } from '../profile/profile';
import { Auth } from '../../core/services/auth';
import { DashboardService, DashboardMetrics, RecentSession } from '../../core/services/dashboard.service';
import { SmartActionMode } from '../../shared/components/smart-action/smart-action.component';
import { SmartActionWizardComponent } from './smart-action-wizard';
import { ActivityService } from '../../core/services/activity.service';
import { SuccessNotificationService } from '../../core/services/success-notification.service';
import { UserProfileService } from '../../core/services/user-profile.service';
import { NotificationBellComponent } from '../../shared/components/notification-bell/notification-bell.component';
import { BadgeNotificationService } from '../../core/services/badge-notification.service';
import { Logger } from '../../core/services/logger.service';

export type Session = {
  id: string;
  focusTimeMinutes: number;
  breakTimeMinutes: number;
  note?: string;
  createdAt: string;
};

type Activity = {
  id: string;
  name: string;
  icon: string;
  category: string;
  colorTag: string;
  lastAccessed: string;
  sessions: Session[];
};

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    SmartActionWizardComponent,
    NotificationBellComponent,
  ],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.scss'],
})
export class Dashboard implements OnInit {
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private http = inject(HttpClient);
  private auth = inject(Auth);
  private dashboardService = inject(DashboardService);
  private activityService = inject(ActivityService);
  private notificationService = inject(SuccessNotificationService);
  private userProfileService = inject(UserProfileService);
  private badgeNotificationService = inject(BadgeNotificationService);

  protected sidebarExpanded = signal(true);
  protected isLoggingOut = signal(false);
  protected profile = signal<any>(null);
  
  // Profile picture from shared service - updates when profile changes
  protected profilePictureUrl = this.userProfileService.profilePictureUrl;

  protected dashboardMetrics = signal<DashboardMetrics | null>(null);
  protected isLoadingDashboard = signal(false);
  protected dashboardError = signal<string | null>(null);
  protected isResendingEmail = signal(false);
  
  // Categories for create activity modal
  protected categories = signal<string[]>([]);

  protected smartActionWizardOpen = signal(false);
  smartActionMode: SmartActionMode = null;

  @HostListener('window:pomodify:open-ai-planner')
  onOpenAiPlannerFromAssistant(): void {
    this.smartActionWizardOpen.set(true);
  }

  @HostListener('window:pomodify:assistant-action', ['$event'])
  onAssistantAction(event: Event): void {
    const mode = (event as CustomEvent<{ mode?: SmartActionMode }>)?.detail?.mode;
    if (mode) {
      this.onSmartActionSelected(mode);
    }
  }

  protected toggleSidebar(): void {
    this.sidebarExpanded.update((expanded: boolean) => !expanded);
  }

  protected onToggleTheme(): void {
    toggleTheme();
  }

  ngOnInit(): void {
    // Auto-collapse sidebar on mobile
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      this.sidebarExpanded.set(false);
    }
    // Handle any pending action triggered by Pomo Assistant from another page
    if (typeof sessionStorage !== 'undefined') {
      const pending = sessionStorage.getItem('pomo_pending_action') as SmartActionMode | null;
      if (pending) {
        sessionStorage.removeItem('pomo_pending_action');
        setTimeout(() => this.onSmartActionSelected(pending), 120);
      }
    }
    this.loadDashboardMetrics();
    this.loadCategories();
    // Load badge notifications from backend
    this.badgeNotificationService.loadBadgeNotifications();
    this.auth.fetchAndStoreUserProfile().then(user => {
        Logger.log('[Dashboard] User profile fetched:', user);
        Logger.log('[Dashboard] profilePictureUrl from API:', user?.profilePictureUrl);
        this.profile.set(user);
        // Sync profile with shared service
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

  private loadCategories(): void {
    this.http.get<any>(API.CATEGORIES.GET_ALL).subscribe({
      next: (response) => {
        let categoryList: any[] = [];
        if (Array.isArray(response)) {
          categoryList = response;
        } else if (response?.categories) {
          categoryList = response.categories;
        } else if (response?.content) {
          categoryList = response.content;
        }
        const categoryNames = categoryList.map(c => c.categoryName).filter(Boolean);
        this.categories.set(categoryNames);
      },
      error: (_err) => {
        // Error loading categories - silently handle
      }
    });
  }

  protected onResendVerification(): void {
      const email = this.profile()?.email;
      if (!email) return;
      
      this.isResendingEmail.set(true);
      this.auth.resendVerification(email).then(() => {
          this.notificationService.showSuccess('Email Sent', 'Verification email sent successfully.');
      }).catch(() => {
          this.notificationService.showError('Error', 'Failed to send verification email.');
      }).finally(() => {
          this.isResendingEmail.set(false);
      });
  }

  private loadDashboardMetrics(): void {
    this.isLoadingDashboard.set(true);
    this.dashboardError.set(null);

    const timezone = this.dashboardService.getUserTimezone();
    Logger.log('[Dashboard] Loading dashboard metrics with timezone:', timezone);

    this.dashboardService.getDashboard(timezone).subscribe({
      next: (data) => {
        Logger.log('[Dashboard] Metrics loaded successfully:', {
          sessions: data.totalSessions,
          focusTime: data.focusHoursAllTime,
          recentSessionsCount: data.recentSessions?.length || 0,
          recentSessions: data.recentSessions
        });
        this.dashboardMetrics.set(data);
        this.isLoadingDashboard.set(false);
      },
      error: (err) => {
        const errorMsg = err?.error?.message || err?.message || 'Failed to load dashboard metrics';
        this.dashboardError.set(`${errorMsg}. Please refresh the page or try logging in again.`);
        this.isLoadingDashboard.set(false);
      }
    });
  }

  protected readonly currentStreak = computed(() => {
    return this.dashboardMetrics()?.currentStreak || 0;
  });

  protected readonly bestStreak = computed(() => {
    return this.dashboardMetrics()?.bestStreak || 0;
  });

  protected readonly totalActivities = computed(() => {
    return this.dashboardMetrics()?.totalActivities || 0;
  });

  protected readonly totalCompletedSessions = computed(() => {
    return this.dashboardMetrics()?.totalSessions || 0;
  });

  protected readonly totalFocusTimeHours = computed(() => {
    const hours = this.dashboardMetrics()?.focusHoursAllTime || 0;
    return hours.toFixed(1);
  });

  protected readonly focusHoursToday = computed(() => {
    const hours = this.dashboardMetrics()?.focusHoursToday || 0;
    return hours.toFixed(1);
  });

  protected readonly focusHoursThisWeek = computed(() => {
    const hours = this.dashboardMetrics()?.focusHoursThisWeek || 0;
    return hours.toFixed(1);
  });

  protected readonly recentActivities = computed(() => {
    const sessions = this.dashboardMetrics()?.recentSessions || [];
    // Show up to 5 most recent sessions for dashboard display
    return sessions.slice(0, 5);
  });

  protected openCreateActivityModal(): void {
    Logger.log('[Dashboard] Quick start - creating new activity and session');
    this.dialog
      .open(CreateActivityModal, {
        data: { categories: this.categories() },
        panelClass: 'create-activity-dialog-panel',
        maxWidth: '95vw'
      })
      .afterClosed()
      .pipe(
        filter((result: CreateActivityModalData) => !!result),
        switchMap((result: CreateActivityModalData) => {
          Logger.log('[Dashboard] Creating new activity:', result.name);
          // Convert color name to hex for backend
          const colorHex = this.colorNameToHex(result.colorTag);
          const req: any = {
            title: result.name,
            description: result.category || '',
            color: colorHex,
          };
          Logger.log('[Dashboard] Request payload:', JSON.stringify(req, null, 2));
          
          // Create activity via HTTP client
          return this.http.post<any>(API.ACTIVITIES.CREATE, req).pipe(
            map(created => ({ created, activityTitle: result.name }))
          );
        }),
        switchMap(({ created, activityTitle }) => {
          Logger.log('[Dashboard] Activity created, auto-creating session');
          const activityId = created.activities?.[0]?.activityId;
          Logger.log('[Dashboard] Activity ID:', activityId);
          Logger.log('[Dashboard] Created object:', created);
          
          // Auto-create session with CLASSIC preset
          const sessionPayload = {
            sessionType: 'CLASSIC',
            focusTimeInMinutes: 25,
            breakTimeInMinutes: 5,
            cycles: 6
          };
          
          Logger.log('[Dashboard] Session URL:', API.ACTIVITIES.SESSIONS.CREATE(activityId));
          Logger.log('[Dashboard] Session payload:', sessionPayload);
          
          return this.http.post<any>(API.ACTIVITIES.SESSIONS.CREATE(activityId), sessionPayload).pipe(
            map(response => ({ response, activityId, activityTitle }))
          );
        })
      )
      .subscribe({
        next: ({ response, activityId, activityTitle }) => {
          Logger.log('[Dashboard] Session created, navigating to timer');
          Logger.log('[Dashboard] Session response:', response);
          
          // Backend returns { message, sessions: [SessionItem], ... }
          const sessionId = response.sessions?.[0]?.id;
          Logger.log('[Dashboard] Extracted sessionId:', sessionId);
          Logger.log('[Dashboard] Navigation params:', { activityTitle, sessionId });
          
          if (!sessionId) {
            return;
          }
          
          // Navigate to: /activities/:activityTitle/sessions/:sessionId
          this.router.navigate(['/activities', activityTitle, 'sessions', sessionId]);
        },
        error: (err) => {
          let errorMsg = err?.error?.message || err?.message || 'Failed to create activity/session';
          
          // Check if it's a backend cache configuration error
          if (errorMsg.includes('Cannot find cache')) {
            errorMsg = 'Backend cache not configured. Activities cannot be created until the backend cache is properly set up. Please contact your administrator to configure Spring Boot cache.';
          }
          
          alert(`Error: ${errorMsg}`);
        }
      });
  }

  protected onLogout(): void {
    Logger.log('[Dashboard] Logout initiated');
    this.isLoggingOut.set(true);
    this.auth.logout()
      .then(() => {
        Logger.log('[Dashboard] Logout completed');
      })
      .catch((_error) => {
        // Error is already handled in auth service
      })
      .finally(() => {
        this.isLoggingOut.set(false);
      });
  }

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
        }
      });
  }

  protected getRelativeTime(timestamp: string): string {
    // Robust ISO string parsing, fallback to UTC if no timezone
    let date: Date;
    if (!timestamp) return '';
    // Try to parse ISO string, fallback to Date constructor
    try {
      // If timestamp is already a Date object, use it
      if (typeof timestamp !== 'string') {
        date = new Date(timestamp);
      } else if (timestamp.endsWith('Z') || timestamp.includes('+')) {
        date = new Date(timestamp);
      } else {
        // Assume local time if no timezone info
        date = new Date(timestamp.replace(' ', 'T'));
      }
    } catch {
      date = new Date(timestamp);
    }
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return '1 day ago';
    return `${diffDays} days ago`;
  }

  protected getSessionStatusLabel(status?: string): string {
    switch ((status || '').toUpperCase()) {
      case 'IN_PROGRESS': return 'In Progress';
      case 'PAUSED': return 'Paused';
      case 'NOT_STARTED': return 'Ready';
      case 'COMPLETED': return 'Completed';
      default: return 'Completed';
    }
  }

  protected getSessionStatusClass(status?: string): string {
    switch ((status || '').toUpperCase()) {
      case 'IN_PROGRESS': return 'status-active';
      case 'PAUSED': return 'status-paused';
      case 'NOT_STARTED': return 'status-ready';
      default: return 'status-completed';
    }
  }

  protected navigateToSession(session: RecentSession): void {
    const st = (session.status || '').toUpperCase();
    if (st === 'IN_PROGRESS' || st === 'PAUSED' || st === 'NOT_STARTED') {
      this.router.navigate(['/activities', session.activityName, 'sessions', session.id]);
      return;
    }
    this.router.navigate(['/activities', session.activityName, 'sessions']);
  }

  onSmartActionSelected(mode: SmartActionMode) {
    this.smartActionMode = mode;
    if (mode === 'wizard') {
      this.smartActionWizardOpen.set(true);
    } else if (mode === 'quick') {
      this.startQuickFocus();
    } else if (mode === 'custom') {
      this.openCreateActivityModal();
    }
  }

  onSmartActionWizardClosed() {
    this.smartActionWizardOpen.set(false);
    this.smartActionMode = null;
  }

  onSmartActionWizardConfirmed({ activityId, sessionId }: { activityId: number, sessionId: number }) {
    this.smartActionWizardOpen.set(false);
    this.smartActionMode = null;
    // Fetch activity details to get the title for navigation
    this.activityService.getActivity(activityId).subscribe({
      next: (act) => {
        if (act && act.activityTitle) {
          this.router.navigate(['/activities', act.activityTitle, 'sessions', sessionId]);
        } else {
          // As a last resort, navigate by ID (may not match route config)
          this.router.navigate(['/activities', activityId, 'sessions', sessionId]);
        }
      },
      error: () => {
        this.router.navigate(['/activities', activityId, 'sessions', sessionId]);
      }
    });
  }

  startQuickFocus() {
    this.http.post<any>(API.AI.QUICK_FOCUS, {}).subscribe({
      next: (res) => {
        // Use activityTitle for navigation (route expects title, not ID)
        const activityTitle = res.activityTitle || 'Quick Focus';
        this.router.navigate(['/activities', activityTitle, 'sessions', res.sessionId]);
      },
      error: (err) => {
        alert('Failed to start Quick Focus.');
      }
    });
  }

  // Convert color name to hex format for backend
  private colorNameToHex(colorName: string): string {
    return COLOR_NAME_TO_HEX[colorName?.toLowerCase()] || COLOR_NAME_TO_HEX['teal'];
  }
}

function cryptoRandomId(): string {
  try {
    // Use Web Crypto if available
    const arr = new Uint32Array(1);
    (window.crypto || (window as any).msCrypto).getRandomValues(arr);
    return String(arr[0]);
  } catch {
    return String(Date.now());
  }
}

// Color name to hex mapping (matches create-activity-modal colors)
const COLOR_NAME_TO_HEX: Record<string, string> = {
  red: '#EF4444',
  orange: '#F97316',
  yellow: '#FBBF24',
  green: '#10B981',
  blue: '#3B82F6',
  purple: '#8B5CF6',
  teal: '#4da1a9',
};

