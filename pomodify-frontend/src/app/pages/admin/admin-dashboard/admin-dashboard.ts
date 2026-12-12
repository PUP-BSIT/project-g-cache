import { Component, inject, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { DeleteUserModal, DeleteUserData } from '../../../shared/components/delete-user-modal/delete-user-modal';
import { AdminService, AdminUser } from '../../../core/services/admin.service';
import { Subject, Subscription, of, debounceTime, distinctUntilChanged, switchMap, catchError } from 'rxjs';

@Component({
  standalone: true,
  selector: 'app-admin-dashboard',
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-dashboard.html',
  styleUrls: ['./admin-dashboard.scss'],
})
export class AdminDashboard implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly adminService = inject(AdminService);

  searchQuery = '';
  isLoading = false;
  filteredUsers: AdminUser[] = [];
  private searchSubject = new Subject<string>();
  private searchSubscription: Subscription | null = null;

  ngOnInit(): void {
    if (!this.adminService.isLoggedIn()) {
      this.router.navigate(['/admin']);
      return;
    }

    // Setup debounced search with switchMap to cancel stale requests
    this.searchSubscription = this.searchSubject.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(query => {
        if (!query.trim()) {
          this.isLoading = false;
          return of([]);
        }
        this.isLoading = true;
        return this.adminService.searchUsers(query).pipe(
          catchError(() => of([]))
        );
      })
    ).subscribe(users => {
      this.filteredUsers = users;
      this.isLoading = false;
    });
  }

  ngOnDestroy(): void {
    this.searchSubscription?.unsubscribe();
    this.searchSubscription = null;
    this.searchSubject.complete();
  }

  onSearch(): void {
    this.searchSubject.next(this.searchQuery);
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.filteredUsers = [];
  }

  onDeleteUser(user: AdminUser): void {
    const dialogRef = this.dialog.open(DeleteUserModal, {
      width: '480px',
      data: { user } as DeleteUserData,
      panelClass: 'delete-user-dialog'
    });

    dialogRef.afterClosed().subscribe((confirmed: boolean) => {
      if (confirmed) {
        this.adminService.deleteUser(user.id).subscribe({
          next: () => {
            this.filteredUsers = this.filteredUsers.filter(u => u.id !== user.id);
          },
          error: (err) => {
            alert('Failed to delete user: ' + (err.error?.message || 'Unknown error'));
          }
        });
      }
    });
  }

  onOpenMails(): void {
    window.open('https://mail.hostinger.com/v2/auth/login', '_blank', 'noopener,noreferrer');
  }

  onLogout(): void {
    this.adminService.setLoggedIn(false);
    this.router.navigate(['/admin']);
  }
}
