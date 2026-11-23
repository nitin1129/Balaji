import { describe, expect, it } from 'vitest';
import { formatDuration, joinMinutes, splitMinutes, tidyCity, tidyPoint } from '@/lib/domain/routes';

describe('tidyCity', () => {
  it('trims, keeps single spaces and title-cases every word', () => {
    expect(tidyCity('  chennai ')).toBe('Chennai');
    expect(tidyCity('NEW   delhi')).toBe('New Delhi');
    expect(tidyCity('tiruchirappalli (trichy)')).toBe('Tiruchirappalli (Trichy)');
    expect(tidyCity('kanniya-kumari')).toBe('Kanniya-Kumari');
    expect(tidyCity('   ')).toBe('');
  });
});

describe('tidyPoint', () => {
  it('trims and keeps single spaces, but keeps the letters as typed', () => {
    expect(tidyPoint('  Koyambedu   (CMBT) ')).toBe('Koyambedu (CMBT)');
    expect(tidyPoint('KK nagar')).toBe('KK nagar');
  });
});

describe('formatDuration', () => {
  it('reads as hours and minutes, leaving out a zero part', () => {
    expect(formatDuration(0)).toBe('0 min');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(300)).toBe('5 h');
    expect(formatDuration(510)).toBe('8 h 30 min');
  });
});

describe('splitMinutes / joinMinutes', () => {
  it('turns minutes into hours and minutes and back', () => {
    expect(splitMinutes(510)).toEqual({ hours: 8, minutes: 30 });
    expect(joinMinutes('8', '30')).toBe(510);
    expect(joinMinutes('', '45')).toBe(45);
    expect(joinMinutes('2', '')).toBe(120);
  });

  it('is null for anything that is not whole hours and minutes under 60', () => {
    expect(joinMinutes('', '')).toBeNull();
    expect(joinMinutes('1.5', '0')).toBeNull();
    expect(joinMinutes('-1', '0')).toBeNull();
    expect(joinMinutes('1', '60')).toBeNull();
    expect(joinMinutes('a', '5')).toBeNull();
  });
});
