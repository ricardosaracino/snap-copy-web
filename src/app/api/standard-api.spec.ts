import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from './api-base-url';
import { StandardApi } from './standard-api';

describe('StandardApi', () => {
  it.each(['thumbnail', 'thumbnail/large'])('preserves an encoded %s path', (path) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/custom///' },
      ],
    });
    const api = TestBed.inject(StandardApi);
    expect(api.thumbnailUrl('//' + path + '/group%2Fone/image')).toBe(
      '/custom/' + path + '/group%2Fone/image',
    );
  });
});
