import { HttpInterceptorFn, HttpErrorResponse, HttpRequest, HttpHandlerFn, HttpContextToken } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError, Observable, BehaviorSubject, filter, take, timer } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { API } from '../config/api.config';
import { Logger } from '../services/logger.service';
import { UserProfileService } from '../services/user-profile.service';

export const SKIP_REDIRECT = new HttpContextToken<boolean>(() => false);

type RefreshStatus = 'idle' | 'refreshing' | 'succeeded' | 'failed';
let isRefreshing = false;
let refreshTokenSubject: BehaviorSubject<RefreshStatus> = new BehaviorSubject<RefreshStatus>('idle');
let lastRefreshAttempt = 0;
const REFRESH_COOLDOWN = 5000; // 5 seconds cooldown between refresh attempts

/**
 * Handles authentication errors (401) and attempts token refresh.
 * If refresh fails or token is missing, redirects to login.
 */
export const authErrorInterceptor: HttpInterceptorFn = (request, next) => {
  const router = inject(Router);
  const http = inject(HttpClient);
  const userProfileService = inject(UserProfileService);

  return next(request.clone({ withCredentials: true })).pipe(
    catchError((error: HttpErrorResponse) => {
      // Handle 401 Unauthorized errors
      if (error.status === 401) {
        
        // Don't try to refresh if this is already a refresh request or auth request
        if (request.url.includes('/auth/refresh') || 
            request.url.includes('/auth/login') || 
            request.url.includes('/auth/register')) {
          
          // If SKIP_REDIRECT is set, don't redirect even for auth failures
          if (request.context.get(SKIP_REDIRECT)) {
             return throwError(() => error);
          }

          clearAuthData(userProfileService);
          router.navigate(['/login']);
          return throwError(() => error);
        }

        // Check if we recently tried to refresh - don't spam refresh attempts
        const now = Date.now();
        if (now - lastRefreshAttempt < REFRESH_COOLDOWN && !isRefreshing) {
          // If we are in cooldown but not actively refreshing, it means the last refresh failed or we are in a loop.
          // However, if we just refreshed successfully, we might want to retry the request instead of erroring.
          // For now, let's allow the retry logic to handle it via the subject if it was a parallel request.
          if (refreshTokenSubject.value === 'succeeded') {
               return next(request.clone({ withCredentials: true }));
          }
          return throwError(() => error);
        }

        // Try to refresh the token
        return handleTokenRefresh(http, router, userProfileService, request, next, error);
      }
      
      // Handle 403 Forbidden (user doesn't have permission)
      if (error.status === 403) {
        // Access forbidden - silently handle
      }
      return throwError(() => error);
    })
  );
};

function handleTokenRefresh(
  http: HttpClient,
  router: Router,
  userProfileService: UserProfileService,
  request: HttpRequest<unknown>,
  next: HttpHandlerFn,
  originalError: HttpErrorResponse
): Observable<any> {
  if (!isRefreshing) {
    isRefreshing = true;
    lastRefreshAttempt = Date.now();
    refreshTokenSubject.next('refreshing');

    // Pass SKIP_REDIRECT context to refresh request if present in original request
    const context = request.context;
    
    return http.post(API.AUTH.REFRESH, {}, { withCredentials: true, context }).pipe(
      switchMap((response: any) => {
        isRefreshing = false;
        refreshTokenSubject.next('succeeded');
        
        // Wait a bit for cookies to be set, then retry
        // Increased delay to 500ms to ensure cookie propagation
        return timer(500).pipe(
          switchMap(() => {
            // Ensure we are using the latest cookies by cloning withCredentials again
            return next(request.clone({ withCredentials: true })).pipe(
              catchError((retryError: HttpErrorResponse) => {
                if (retryError.status === 401) {
                  // For session-related requests, don't redirect - let the app handle it gracefully
                  if (request.url.includes('/sessions/') || request.context.get(SKIP_REDIRECT)) {
                    return throwError(() => retryError);
                  }
                  clearAuthData(userProfileService);
                  // Only redirect if not already on public pages to avoid loops
                  if (!router.url.includes('/login') && !router.url.includes('/signup')) {
                    router.navigate(['/login']);
                  }
                }
                return throwError(() => retryError);
              })
            );
          })
        );
      }),
      catchError((refreshError) => {
        isRefreshing = false;
        refreshTokenSubject.next('failed');
        
        const skipRedirect = request.context.get(SKIP_REDIRECT);

        // For session-related requests, don't redirect immediately
        if (request.url.includes('/sessions/') || skipRedirect) {
          return throwError(() => originalError);
        }
        
        clearAuthData(userProfileService);
        // Only redirect if not already on public pages to avoid loops
        if (!router.url.includes('/login') && !router.url.includes('/signup')) {
          router.navigate(['/login']);
        }
        return throwError(() => originalError);
      })
    );
  } else {
    // If already refreshing, wait for the refresh to complete (success or failure)
    return refreshTokenSubject.pipe(
      filter(status => status === 'succeeded' || status === 'failed'),
      take(1),
      switchMap((status) => {
        if (status === 'failed') {
          return throwError(() => originalError);
        }
        return timer(150).pipe(
          switchMap(() => {
            return next(request.clone({ withCredentials: true }));
          })
        );
      })
    );
  }
}

function clearAuthData(userProfileService: UserProfileService): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('isLoggedIn');
    }
    userProfileService.clearUserProfile();
  } catch (e) {
    Logger.warn('[AuthErrorInterceptor] Unable to clear auth data', e);
  }
}
