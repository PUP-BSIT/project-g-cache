import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';

import { Auth } from './auth';
import { HistoryService } from './history.service';
import { FcmService } from './fcm.service';
import { UserProfileService } from './user-profile.service';

describe('Auth', () => {
  let service: Auth;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Router,
          useValue: jasmine.createSpyObj('Router', ['navigate'])
        },
        {
          provide: MatDialog,
          useValue: jasmine.createSpyObj('MatDialog', ['open'])
        },
        {
          provide: HistoryService,
          useValue: jasmine.createSpyObj('HistoryService', ['clearHistory'])
        },
        {
          provide: FcmService,
          useValue: jasmine.createSpyObj('FcmService', ['initializeFCM'])
        },
        {
          provide: UserProfileService,
          useValue: jasmine.createSpyObj('UserProfileService', ['clearUserProfile', 'updateUserProfile'])
        }
      ]
    });
    service = TestBed.inject(Auth);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
