import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from './api-base-url';
import { StandardApi } from './standard-api';
import { fileUuid } from './test/sender';

describe('StandardApi', () => {
  it.each(['thumbnail', 'thumbnail/large'])('builds the %s path from the transfer and file UUIDs', (path) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/custom///' },
      ],
    });
    const api = TestBed.inject(StandardApi);
    expect(api.thumbnailUrl('group/one', fileUuid(1), path === 'thumbnail/large')).toBe(
      '/custom/' + path + '/group%2Fone/' + fileUuid(1),
    );
  });
});
