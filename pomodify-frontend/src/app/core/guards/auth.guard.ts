import { Injectable, inject } from '@angular/core';
import { Router, CanActivateFn, ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { Auth } from '../services/auth';
import { AdminService } from '../services/admin.service';

@Injectable({
  providedIn: 'root',
})
export class AuthGuardService {
  private router = inject(Router);
  private auth = inject(Auth);
  private profileCheckPromise: Promise<boolean> | null = null;

  private checkAuth(): Promise<boolean> {
    if (!this.profileCheckPromise) {
      this.profileCheckPromise = this.auth.fetchAndStoreUserProfile()
        .then(() => true)
        .catch(() => false)
        .finally(() => {
          this.profileCheckPromise = null;
        });
    }
    return this.profileCheckPromise;
  }

  async canActivate(): Promise<boolean> {
    const isAuthenticated = await this.checkAuth();
    if (isAuthenticated) {
      return true;
    }
    // Redirect to login page if not authenticated
    this.router.navigate(['/login']);
    return false;
  }

  async canActivatePublic(state: RouterStateSnapshot): Promise<boolean> {
    // Avoid firing unauthenticated /users/me + /refresh 401 network errors for first-time anonymous visitors
    const hasLoggedInBefore = typeof localStorage !== 'undefined' && localStorage.getItem('has_logged_in_before') === 'true';
    const hasStoredProfile = typeof localStorage !== 'undefined' && !!localStorage.getItem('user_profile');
    const isAuthenticated = (hasLoggedInBefore || hasStoredProfile) ? await this.checkAuth() : false;
    if (isAuthenticated) {
      this.router.navigate(['/dashboard']);
      return false;
    }

    // User is not logged in
    // "The Permanent Flag" Logic
    const targetUrl = state.url;
    const navigation = this.router.getCurrentNavigation();
    const skipRedirect = navigation?.extras?.state?.['skipRedirect'] === true;

    // If user has logged in before, and is visiting Landing ('/')
    // Redirect to Login instead of showing Landing
    // UNLESS we explicitly skipped the redirect (e.g. clicking "Back" from Login)
    if (hasLoggedInBefore && targetUrl === '/' && !skipRedirect) {
      this.router.navigate(['/login']);
      return false;
    }

    return true;
  }
}

/**
 * Protects authenticated routes - requires valid auth token
 */
export const authGuard: CanActivateFn = async (route, state) => {
  return await inject(AuthGuardService).canActivate();
};

/**
 * Prevents authenticated users from accessing public pages (login, signup)
 * Redirects them to dashboard instead
 */
export const publicPageGuard: CanActivateFn = async (route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
  return await inject(AuthGuardService).canActivatePublic(state);
};

/**
 * Protects admin dashboard route - requires active admin session
 */
export const adminAuthGuard: CanActivateFn = () => {
  const adminService = inject(AdminService);
  const router = inject(Router);
  if (adminService.isLoggedIn()) {
    return true;
  }
  router.navigate(['/admin']);
  return false;
};
