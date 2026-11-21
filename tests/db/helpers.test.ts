import { describe, expect, it } from 'vitest';
import { assertSafeTestUrl } from './helpers';

describe('test database guard', () => {
  it('accepts a separate database whose name says test', () => {
    expect(() =>
      assertSafeTestUrl('mysql://u:p@localhost:3306/bustickets_test', 'mysql://u:p@localhost:3306/bustickets_dev'),
    ).not.toThrow();
  });

  it('refuses when the test url is the app database url', () => {
    const url = 'mysql://u:p@localhost:3306/bustickets_test';
    expect(() => assertSafeTestUrl(url, url)).toThrow(/same as DATABASE_URL/);
  });

  it('refuses a database whose name does not contain "test"', () => {
    expect(() =>
      assertSafeTestUrl('mysql://u:p@localhost:3306/bustickets_dev', 'mysql://u:p@localhost:3306/other'),
    ).toThrow(/"test"/);
  });

  it('refuses when only the host or user part says test', () => {
    expect(() =>
      assertSafeTestUrl('mysql://test:p@testhost:3306/bustickets', undefined),
    ).toThrow(/"test"/);
  });

  it('refuses a missing url', () => {
    expect(() => assertSafeTestUrl(undefined, undefined)).toThrow(/TEST_DATABASE_URL is not set/);
  });
});
