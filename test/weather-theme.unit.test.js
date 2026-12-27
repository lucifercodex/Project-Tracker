'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WEATHER_CONDITIONS,
  DAY_PHASES,
  mapWmoCodeToCondition,
  describeWmoCode,
  resolveDayPhase,
  inferFallbackWeather,
  normalizeAtmosphereState,
  getAtmospherePalette
} = require('../public/weather-theme');

test('resolveDayPhase maps local 24h hours to dawn, day, dusk, and night', () => {
  assert.equal(resolveDayPhase(5), 'dawn');
  assert.equal(resolveDayPhase(7), 'dawn');
  assert.equal(resolveDayPhase(8), 'day');
  assert.equal(resolveDayPhase(13), 'day');
  assert.equal(resolveDayPhase(16), 'day');
  assert.equal(resolveDayPhase(17), 'dusk');
  assert.equal(resolveDayPhase(19), 'dusk');
  assert.equal(resolveDayPhase(20), 'night');
  assert.equal(resolveDayPhase(0), 'night');
  assert.equal(resolveDayPhase(4), 'night');
});

test('mapWmoCodeToCondition normalizes Open-Meteo WMO codes accurately', () => {
  assert.equal(mapWmoCodeToCondition(0), 'clear');
  assert.equal(mapWmoCodeToCondition(1), 'clear');
  assert.equal(mapWmoCodeToCondition(2), 'cloudy');
  assert.equal(mapWmoCodeToCondition(3), 'cloudy');
  assert.equal(mapWmoCodeToCondition(45), 'fog');
  assert.equal(mapWmoCodeToCondition(48), 'fog');
  assert.equal(mapWmoCodeToCondition(53), 'rain');
  assert.equal(mapWmoCodeToCondition(65), 'rain');
  assert.equal(mapWmoCodeToCondition(81), 'rain');
  assert.equal(mapWmoCodeToCondition(73), 'snow');
  assert.equal(mapWmoCodeToCondition(86), 'snow');
  assert.equal(mapWmoCodeToCondition(95), 'storm');
  assert.equal(mapWmoCodeToCondition(99), 'storm');
  assert.equal(describeWmoCode(63), 'Rain');
});

test('normalizeAtmosphereState supports auto and manual modes with safe defaults', () => {
  const autoDusk = normalizeAtmosphereState({
    mode: 'auto',
    liveCondition: 'rain',
    tempC: 17.6,
    locationLabel: 'Austin, TX'
  }, 18);
  assert.equal(autoDusk.mode, 'auto');
  assert.equal(autoDusk.condition, 'rain');
  assert.equal(autoDusk.dayPhase, 'dusk');
  assert.equal(autoDusk.tempC, 18);
  assert.equal(autoDusk.recommendedBaseTheme, 'light');

  const manualNightStorm = normalizeAtmosphereState({
    mode: 'manual',
    condition: 'storm',
    dayPhase: 'night',
    liveCondition: 'clear'
  }, 12);
  assert.equal(manualNightStorm.condition, 'storm');
  assert.equal(manualNightStorm.dayPhase, 'night');
  assert.equal(manualNightStorm.recommendedBaseTheme, 'dark');
  assert.equal(manualNightStorm.particleType, 'storm');
});

test('getAtmospherePalette preserves uploaded glassmorphism values in clear/dusk and adapts in night', () => {
  const duskClear = getAtmospherePalette('clear', 'dusk', 'light');
  assert.equal(duskClear.loginCardBg, 'rgba(255, 255, 255, 0.30)');
  assert.equal(duskClear.loginHeadingColor, '#7f1d1d');
  assert.equal(duskClear.accent, '#8f2c24');
  assert.equal(duskClear.isDark, false);

  const dayCloudy = getAtmospherePalette('cloudy', 'day', 'light');
  assert.equal(dayCloudy.loginHeadingColor, '#0f172a');
  assert.equal(dayCloudy.loginCardBg, 'rgba(255, 255, 255, 0.52)');

  const nightRain = getAtmospherePalette('rain', 'night', 'dark');
  assert.equal(nightRain.isDark, true);
  assert.ok(nightRain.loginCardBg.includes('rgba(12, 21, 40'));
  assert.ok(nightRain.glassCardBg.includes('rgba(13, 22, 42'));

  // Every condition x dayPhase combination produces a complete palette with >= 4.5:1 white text contrast on CTA accent
  function relativeLuminance(hex) {
    const clean = hex.replace('#', '');
    const nums = [0, 2, 4].map(i => {
      const c = parseInt(clean.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2];
  }
  for (const c of WEATHER_CONDITIONS) {
    for (const p of DAY_PHASES) {
      const pal = getAtmospherePalette(c.id, p.id);
      assert.ok(pal.accent && pal.glassCardBg && pal.bgFilter && pal.skyOverlay);
      const contrast = 1.05 / (relativeLuminance(pal.accent) + 0.05);
      assert.ok(contrast >= 4.5, `${c.id}/${p.id} accent ${pal.accent} contrast ${contrast.toFixed(2)} should be >= 4.5`);
    }
  }
});

test('inferFallbackWeather returns valid deterministic weather profiles', () => {
  const winter = inferFallbackWeather({ hour: 10, month: 0, timeZone: 'America/Toronto' });
  assert.equal(winter.condition, 'snow');
  const monsoon = inferFallbackWeather({ hour: 14, month: 6, timeZone: 'Asia/Kolkata' });
  assert.equal(monsoon.condition, 'rain');
  const defaultClear = inferFallbackWeather({ hour: 18, month: 9, timeZone: 'America/Los_Angeles' });
  assert.equal(defaultClear.condition, 'clear');
});
