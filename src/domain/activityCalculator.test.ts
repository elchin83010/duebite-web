import { describe, expect, it } from 'vitest';
import {
  effectiveKcalGoal,
  estimateKcal,
  parseBurnedKcal,
  parseDurationMinutes,
  totalBurnedKcal,
} from './activityCalculator';
import { ActivityType } from './types';

describe('activityCalculator', () => {
  it('estimates burned calories with MET * weightKg * hours', () => {
    // Running MET = 9.8, 70 kg, 30 min (0.5 h) => 343 kcal
    expect(estimateKcal(ActivityType.RUNNING, 30, 70)).toBeCloseTo(343, 4);
    // Walking MET = 3.5, 80 kg, 60 min (1 h) => 280 kcal
    expect(estimateKcal(ActivityType.WALKING, 60, 80)).toBeCloseTo(280, 4);
    expect(estimateKcal(ActivityType.GYM, 45, null)).toBeNull();
    expect(estimateKcal(ActivityType.GYM, 0, 70)).toBeNull();
    expect(estimateKcal(ActivityType.GYM, 1500, 70)).toBeNull();
  });

  it('validates duration and manual burned kcal bounds', () => {
    expect(parseDurationMinutes('30')).toBe(30);
    expect(parseDurationMinutes('0')).toBeNull();
    expect(parseDurationMinutes('1441')).toBeNull();
    expect(parseDurationMinutes('30.5')).toBeNull();

    expect(parseBurnedKcal('250.5')).toBe(250.5);
    expect(parseBurnedKcal('0')).toBeNull();
    expect(parseBurnedKcal('60000')).toBeNull();
  });

  it('sums burned calories and computes effective daily calorie goal', () => {
    const burned = totalBurnedKcal([
      {
        dateKey: '2026-11-30',
        activityType: ActivityType.RUNNING,
        durationMinutes: 30,
        kcalBurned: 343,
        isApprox: true,
        createdAt: 1,
      },
      {
        dateKey: '2026-11-30',
        activityType: ActivityType.WALKING,
        durationMinutes: 20,
        kcalBurned: 100.4,
        isApprox: false,
        createdAt: 2,
      },
    ]);
    expect(burned).toBeCloseTo(443.4, 4);
    expect(effectiveKcalGoal(2000, burned, false)).toBe(2000);
    expect(effectiveKcalGoal(2000, burned, true)).toBe(2443);
    expect(effectiveKcalGoal(0, burned, true)).toBe(0);
  });
});
