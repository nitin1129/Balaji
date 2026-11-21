import { describe, expect, it } from 'vitest';
import { ROLES, homeFor, isRole, roleAllowed, roleForPath, safeNext } from '@/lib/roles';

describe('safeNext', () => {
  it('keeps a path on this site, with its query', () => {
    expect(safeNext('/admin')).toBe('/admin');
    expect(safeNext('/admin/buses?page=2')).toBe('/admin/buses?page=2');
    expect(safeNext('/book?from=Hyderabad')).toBe('/book?from=Hyderabad');
  });

  it('refuses other sites and tricks that lead off the site', () => {
    expect(safeNext('//evil.com')).toBeNull();
    expect(safeNext('/\\evil.com')).toBeNull();
    expect(safeNext('https://evil.com')).toBeNull();
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'evil.example', 'javascript:alert(1)', '']) {
      expect(safeNext(bad)).toBeNull();
    }
  });

  it('refuses paths that only become another site once dot segments are resolved', () => {
    expect(safeNext('/.//evil.com')).toBeNull();
    expect(safeNext('/a/..//evil.com')).toBeNull();
    expect(safeNext('/x/%2e%2e//evil.com')).toBeNull();
    expect(safeNext('/x/%2E%2E//evil.com/path?q=1')).toBeNull();
    expect(safeNext('/./%2e/..//evil.com')).toBeNull();
  });

  it('still keeps an ordinary path that has dot segments in it', () => {
    expect(safeNext('/admin/./buses')).toBe('/admin/buses');
    expect(safeNext('/admin/x/../buses')).toBe('/admin/buses');
  });

  it('refuses the login, sign-up and auth routes, so signing in never loops', () => {
    expect(safeNext('/login')).toBeNull();
    expect(safeNext('/login?next=/admin')).toBeNull();
    expect(safeNext('/signup')).toBeNull();
    expect(safeNext('/api/auth/signout')).toBeNull();
  });

  it('refuses anything that is not a string', () => {
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(['/admin'])).toBeNull();
  });
});

describe('homeFor', () => {
  it('sends each role to its own start page', () => {
    expect(homeFor('admin')).toBe('/admin');
    expect(homeFor('team')).toBe('/team');
    expect(homeFor('conductor')).toBe('/conductor');
    expect(homeFor('agent')).toBe('/agent');
    expect(homeFor('customer')).toBe('/book');
  });

  it('has a start page for every role', () => {
    for (const role of ROLES) expect(homeFor(role)).toMatch(/^\/[a-z]+$/);
  });
});

describe('isRole', () => {
  it('knows the five roles and nothing else', () => {
    for (const role of ROLES) expect(isRole(role)).toBe(true);
    expect(isRole('owner')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe('roleAllowed (the check requireRole uses)', () => {
  it('lets a role through only where it is listed', () => {
    expect(roleAllowed('admin', ['admin'])).toBe(true);
    expect(roleAllowed('team', ['admin', 'team'])).toBe(true);
    expect(roleAllowed('conductor', ['admin'])).toBe(false);
  });

  it('never lets a customer or an agent into a staff area', () => {
    for (const role of ['customer', 'agent'] as const) {
      expect(roleAllowed(role, ['admin'])).toBe(false);
      expect(roleAllowed(role, ['team'])).toBe(false);
      expect(roleAllowed(role, ['conductor'])).toBe(false);
      expect(roleAllowed(role, ['admin', 'team', 'conductor'])).toBe(false);
    }
  });

  it('refuses a value that is not a role at all', () => {
    expect(roleAllowed('owner' as never, ['admin'])).toBe(false);
    expect(roleAllowed('admin', [])).toBe(false);
  });
});

describe('roleForPath', () => {
  it('names the role a section belongs to', () => {
    expect(roleForPath('/admin')).toBe('admin');
    expect(roleForPath('/admin/buses/3')).toBe('admin');
    expect(roleForPath('/team?x=1')).toBe('team');
    expect(roleForPath('/conductor')).toBe('conductor');
    expect(roleForPath('/agent')).toBe('agent');
    expect(roleForPath('/account')).toBe('customer');
  });

  it('has no role for public pages', () => {
    expect(roleForPath('/')).toBeNull();
    expect(roleForPath('/book')).toBeNull();
    expect(roleForPath('/customer')).toBeNull();
    expect(roleForPath('/administrator')).toBeNull();
  });
});
