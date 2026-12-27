(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FiberOpsWeatherTheme = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WEATHER_CONDITIONS = Object.freeze([
    { id: 'clear', label: 'Clear Sky', icon: 'sun', particleType: 'leaves' },
    { id: 'cloudy', label: 'Cloudy', icon: 'cloud', particleType: 'clouds' },
    { id: 'fog', label: 'Misty Fog', icon: 'cloud-fog', particleType: 'fog' },
    { id: 'rain', label: 'Rainy', icon: 'cloud-rain', particleType: 'rain' },
    { id: 'storm', label: 'Thunderstorm', icon: 'cloud-lightning', particleType: 'storm' },
    { id: 'snow', label: 'Snowy', icon: 'snowflake', particleType: 'snow' }
  ]);

  const DAY_PHASES = Object.freeze([
    { id: 'dawn', label: 'Dawn', baseTheme: 'light', hours: [5, 7] },
    { id: 'day', label: 'Daylight', baseTheme: 'light', hours: [8, 16] },
    { id: 'dusk', label: 'Evening Dusk', baseTheme: 'light', hours: [17, 19] },
    { id: 'night', label: 'Night', baseTheme: 'dark', hours: [20, 4] }
  ]);

  const CONDITION_IDS = new Set(WEATHER_CONDITIONS.map(c => c.id));
  const PHASE_IDS = new Set(DAY_PHASES.map(p => p.id));

  // WMO Weather interpretation codes (Open-Meteo standard)
  function mapWmoCodeToCondition(code, windSpeedKmh = 0) {
    const n = Number(code);
    if (!Number.isFinite(n)) return 'clear';
    if (n === 0 || n === 1) return 'clear';
    if (n === 2 || n === 3) return 'cloudy';
    if (n === 45 || n === 48) return 'fog';
    if ((n >= 51 && n <= 67) || (n >= 80 && n <= 82)) return 'rain';
    if ((n >= 71 && n <= 77) || n === 85 || n === 86) return 'snow';
    if (n >= 95 && n <= 99) return 'storm';
    if (Number(windSpeedKmh) >= 38) return 'cloudy';
    return 'clear';
  }

  function describeWmoCode(code) {
    const n = Number(code);
    if (n === 0) return 'Clear sky';
    if (n === 1) return 'Mainly clear';
    if (n === 2) return 'Partly cloudy';
    if (n === 3) return 'Overcast';
    if (n === 45 || n === 48) return 'Foggy';
    if (n >= 51 && n <= 57) return 'Drizzle';
    if (n >= 61 && n <= 67) return 'Rain';
    if (n >= 71 && n <= 77) return 'Snowfall';
    if (n >= 80 && n <= 82) return 'Rain showers';
    if (n === 85 || n === 86) return 'Snow showers';
    if (n >= 95) return 'Thunderstorm';
    return 'Clear sky';
  }

  function resolveDayPhase(hour) {
    const h = Number.isFinite(Number(hour)) ? ((Math.floor(Number(hour)) % 24) + 24) % 24 : new Date().getHours();
    if (h >= 5 && h <= 7) return 'dawn';
    if (h >= 8 && h <= 16) return 'day';
    if (h >= 17 && h <= 19) return 'dusk';
    return 'night';
  }

  function inferFallbackWeather({ hour, month, timeZone = '' } = {}) {
    const h = Number.isFinite(Number(hour)) ? Number(hour) : new Date().getHours();
    const m = Number.isFinite(Number(month)) ? Number(month) : new Date().getMonth(); // 0-11
    const tz = String(timeZone || '').toLowerCase();
    // Deterministic regional seasonal atmosphere when live weather API is unreachable
    if (tz.includes('reykjavik') || tz.includes('anchorage') || (m === 11 || m === 0 || m === 1) && (tz.includes('toronto') || tz.includes('chicago') || tz.includes('oslo') || tz.includes('moscow'))) {
      return { condition: 'snow', description: 'Crisp winter snow', tempC: -2, source: 'seasonal' };
    }
    if ((m >= 5 && m <= 8) && (tz.includes('kolkata') || tz.includes('mumbai') || tz.includes('bangkok') || tz.includes('singapore'))) {
      return { condition: 'rain', description: 'Seasonal rain', tempC: 27, source: 'seasonal' };
    }
    if (h >= 5 && h <= 7 && (tz.includes('los_angeles') || tz.includes('san_francisco') || tz.includes('london'))) {
      return { condition: 'fog', description: 'Morning coastal mist', tempC: 14, source: 'seasonal' };
    }
    return {
      condition: 'clear',
      description: h >= 17 || h < 5 ? 'Clear evening' : 'Clear autumn sky',
      tempC: h >= 20 || h < 6 ? 14 : 20,
      source: 'seasonal'
    };
  }

  function normalizeAtmosphereState(input = {}, fallbackHour = new Date().getHours()) {
    const mode = input.mode === 'manual' ? 'manual' : 'auto';
    const rawCondition = mode === 'manual' && CONDITION_IDS.has(input.condition)
      ? input.condition
      : (CONDITION_IDS.has(input.liveCondition) ? input.liveCondition : 'clear');
    const rawPhase = mode === 'manual' && PHASE_IDS.has(input.dayPhase)
      ? input.dayPhase
      : (PHASE_IDS.has(input.liveDayPhase) ? input.liveDayPhase : resolveDayPhase(fallbackHour));

    const condMeta = WEATHER_CONDITIONS.find(c => c.id === rawCondition) || WEATHER_CONDITIONS[0];
    const phaseMeta = DAY_PHASES.find(p => p.id === rawPhase) || DAY_PHASES[2];

    const isStormDark = rawCondition === 'storm' && (rawPhase === 'dusk' || rawPhase === 'night');
    const recommendedBaseTheme = (phaseMeta.baseTheme === 'dark' || isStormDark) ? 'dark' : 'light';

    return {
      mode,
      condition: rawCondition,
      conditionLabel: condMeta.label,
      icon: condMeta.icon,
      particleType: condMeta.particleType,
      dayPhase: rawPhase,
      dayPhaseLabel: phaseMeta.label,
      recommendedBaseTheme,
      tempC: Number.isFinite(Number(input.tempC)) ? Math.round(Number(input.tempC)) : null,
      locationLabel: String(input.locationLabel || '').trim() || 'Local Time',
      description: String(input.description || '').trim() || condMeta.label
    };
  }

  // Computes cohesive CSS variables for both the Glassmorphism login card and appwide surfaces.
  function getAtmospherePalette(condition, dayPhase, activeBaseTheme = null) {
    const cond = CONDITION_IDS.has(condition) ? condition : 'clear';
    const phase = PHASE_IDS.has(dayPhase) ? dayPhase : 'dusk';
    const isDark = activeBaseTheme ? activeBaseTheme === 'dark' : (phase === 'night' || (cond === 'storm' && phase === 'dusk'));

    // Scene background filter & sky tinting over /assets/glass-theme/autumn-bg.jpg
    const bgFilters = {
      clear: {
        dawn: 'brightness(1.02) saturate(1.08) contrast(1.02) hue-rotate(-8deg)',
        day: 'brightness(1.06) saturate(1.08) contrast(1.02)',
        dusk: 'brightness(0.98) saturate(1.12) contrast(1.03)',
        night: 'brightness(0.38) saturate(0.75) contrast(1.14) hue-rotate(195deg)'
      },
      cloudy: {
        dawn: 'brightness(0.9) saturate(0.68) contrast(0.98) hue-rotate(14deg)',
        day: 'brightness(0.92) saturate(0.62) contrast(0.96)',
        dusk: 'brightness(0.8) saturate(0.68) contrast(1.02) hue-rotate(18deg)',
        night: 'brightness(0.32) saturate(0.52) contrast(1.12) hue-rotate(198deg)'
      },
      fog: {
        dawn: 'brightness(1.0) saturate(0.5) blur(2px) contrast(0.92)',
        day: 'brightness(1.02) saturate(0.45) blur(2px) contrast(0.9)',
        dusk: 'brightness(0.86) saturate(0.5) blur(2px) contrast(0.94)',
        night: 'brightness(0.34) saturate(0.42) blur(2px) contrast(1.04) hue-rotate(185deg)'
      },
      rain: {
        dawn: 'brightness(0.8) saturate(0.58) contrast(1.05) hue-rotate(175deg)',
        day: 'brightness(0.82) saturate(0.56) contrast(1.06) hue-rotate(182deg)',
        dusk: 'brightness(0.72) saturate(0.62) contrast(1.08) hue-rotate(190deg)',
        night: 'brightness(0.3) saturate(0.58) contrast(1.16) hue-rotate(200deg)'
      },
      storm: {
        dawn: 'brightness(0.55) saturate(0.55) contrast(1.16) hue-rotate(195deg)',
        day: 'brightness(0.56) saturate(0.55) contrast(1.18) hue-rotate(198deg)',
        dusk: 'brightness(0.45) saturate(0.62) contrast(1.2) hue-rotate(205deg)',
        night: 'brightness(0.24) saturate(0.56) contrast(1.22) hue-rotate(210deg)'
      },
      snow: {
        dawn: 'brightness(1.08) saturate(0.42) contrast(0.98) hue-rotate(168deg)',
        day: 'brightness(1.12) saturate(0.38) contrast(0.98) hue-rotate(175deg)',
        dusk: 'brightness(0.92) saturate(0.48) contrast(1.02) hue-rotate(186deg)',
        night: 'brightness(0.4) saturate(0.5) contrast(1.1) hue-rotate(198deg)'
      }
    };

    const skyOverlays = {
      clear: {
        dawn: 'linear-gradient(155deg, rgba(251, 146, 60, 0.24) 0%, rgba(244, 114, 182, 0.14) 48%, rgba(58, 11, 9, 0.24) 100%)',
        day: 'linear-gradient(155deg, rgba(254, 243, 199, 0.16) 0%, rgba(251, 191, 36, 0.08) 45%, rgba(45, 9, 5, 0.22) 100%)',
        dusk: 'radial-gradient(ellipse at center, transparent 45%, rgba(45, 9, 5, 0.36) 100%)',
        night: 'linear-gradient(160deg, rgba(7, 14, 34, 0.68) 0%, rgba(15, 23, 42, 0.56) 55%, rgba(30, 27, 75, 0.62) 100%)'
      },
      cloudy: {
        dawn: 'linear-gradient(160deg, rgba(148, 163, 184, 0.32) 0%, rgba(226, 232, 240, 0.18) 50%, rgba(51, 65, 85, 0.28) 100%)',
        day: 'linear-gradient(160deg, rgba(203, 213, 225, 0.30) 0%, rgba(148, 163, 184, 0.22) 100%)',
        dusk: 'linear-gradient(160deg, rgba(71, 85, 105, 0.36) 0%, rgba(100, 116, 139, 0.26) 55%, rgba(30, 41, 59, 0.44) 100%)',
        night: 'linear-gradient(160deg, rgba(15, 23, 42, 0.72) 0%, rgba(30, 41, 59, 0.66) 100%)'
      },
      fog: {
        dawn: 'linear-gradient(180deg, rgba(241, 245, 249, 0.52) 0%, rgba(226, 232, 240, 0.36) 55%, rgba(203, 213, 225, 0.42) 100%)',
        day: 'linear-gradient(180deg, rgba(248, 250, 252, 0.55) 0%, rgba(226, 232, 240, 0.42) 100%)',
        dusk: 'linear-gradient(180deg, rgba(203, 213, 225, 0.46) 0%, rgba(148, 163, 184, 0.38) 100%)',
        night: 'linear-gradient(180deg, rgba(15, 23, 42, 0.74) 0%, rgba(30, 41, 59, 0.66) 100%)'
      },
      rain: {
        dawn: 'linear-gradient(170deg, rgba(30, 58, 95, 0.40) 0%, rgba(15, 42, 74, 0.36) 100%)',
        day: 'linear-gradient(170deg, rgba(56, 103, 148, 0.38) 0%, rgba(15, 42, 74, 0.34) 100%)',
        dusk: 'linear-gradient(170deg, rgba(30, 41, 75, 0.48) 0%, rgba(12, 28, 56, 0.46) 100%)',
        night: 'linear-gradient(170deg, rgba(8, 18, 38, 0.76) 0%, rgba(15, 32, 62, 0.68) 100%)'
      },
      storm: {
        dawn: 'linear-gradient(170deg, rgba(30, 27, 75, 0.58) 0%, rgba(15, 23, 42, 0.64) 100%)',
        day: 'linear-gradient(170deg, rgba(30, 41, 82, 0.56) 0%, rgba(15, 23, 42, 0.62) 100%)',
        dusk: 'linear-gradient(170deg, rgba(24, 24, 58, 0.68) 0%, rgba(10, 16, 34, 0.74) 100%)',
        night: 'linear-gradient(170deg, rgba(6, 10, 26, 0.82) 0%, rgba(17, 24, 48, 0.78) 100%)'
      },
      snow: {
        dawn: 'linear-gradient(170deg, rgba(224, 242, 254, 0.42) 0%, rgba(186, 230, 253, 0.28) 100%)',
        day: 'linear-gradient(170deg, rgba(240, 249, 255, 0.48) 0%, rgba(224, 242, 254, 0.32) 100%)',
        dusk: 'linear-gradient(170deg, rgba(186, 230, 253, 0.34) 0%, rgba(148, 163, 184, 0.36) 100%)',
        night: 'linear-gradient(170deg, rgba(12, 25, 48, 0.72) 0%, rgba(23, 42, 74, 0.64) 100%)'
      }
    };

    const accents = {
      clear: {
        dawn: { accent: '#b45309', hover: '#92400e', soft: '#fffbeb', border: '#fde68a', text: '#92400e', darkText: '#fcd34d', grad: 'linear-gradient(135deg, #9a3412, #d97706, #f59e0b)' },
        day: { accent: '#8f2c24', hover: '#d64c42', soft: '#fef2f2', border: '#fecaca', text: '#8f2c24', darkText: '#fca5a5', grad: 'linear-gradient(135deg, #8f2c24, #b91c1c, #ea580c)' },
        dusk: { accent: '#8f2c24', hover: '#d64c42', soft: '#fef2f2', border: '#fecaca', text: '#8f2c24', darkText: '#fda4af', grad: 'linear-gradient(135deg, #7f1d1d, #8f2c24, #d64c42)' },
        night: { accent: '#2563eb', hover: '#1d4ed8', soft: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', darkText: '#93c5fd', grad: 'linear-gradient(135deg, #1e3a8a, #2563eb, #38bdf8)' }
      },
      cloudy: {
        dawn: { accent: '#475569', hover: '#334155', soft: '#f1f5f9', border: '#cbd5e1', text: '#334155', darkText: '#cbd5e1', grad: 'linear-gradient(135deg, #334155, #475569, #64748b)' },
        day: { accent: '#2563eb', hover: '#1d4ed8', soft: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', darkText: '#93c5fd', grad: 'linear-gradient(135deg, #1e40af, #2563eb, #60a5fa)' },
        dusk: { accent: '#334155', hover: '#1e293b', soft: '#f1f5f9', border: '#cbd5e1', text: '#1e293b', darkText: '#cbd5e1', grad: 'linear-gradient(135deg, #1e293b, #475569, #64748b)' },
        night: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #0c4a6e, #0284c7, #38bdf8)' }
      },
      fog: {
        dawn: { accent: '#0f766e', hover: '#115e59', soft: '#f0fdfa', border: '#99f6e4', text: '#0f766e', darkText: '#5eead4', grad: 'linear-gradient(135deg, #115e59, #0d9488, #2dd4bf)' },
        day: { accent: '#0f766e', hover: '#115e59', soft: '#f0fdfa', border: '#99f6e4', text: '#0f766e', darkText: '#5eead4', grad: 'linear-gradient(135deg, #115e59, #0d9488, #14b8a6)' },
        dusk: { accent: '#0f766e', hover: '#115e59', soft: '#f0fdfa', border: '#99f6e4', text: '#0f766e', darkText: '#5eead4', grad: 'linear-gradient(135deg, #134e4a, #0f766e, #2dd4bf)' },
        night: { accent: '#0f766e', hover: '#115e59', soft: '#f0fdfa', border: '#99f6e4', text: '#0f766e', darkText: '#5eead4', grad: 'linear-gradient(135deg, #134e4a, #0d9488, #5eead4)' }
      },
      rain: {
        dawn: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #0c4a6e, #0369a1, #0ea5e9)' },
        day: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #0c4a6e, #0284c7, #38bdf8)' },
        dusk: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #082f49, #0369a1, #0ea5e9)' },
        night: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #082f49, #0284c7, #38bdf8)' }
      },
      storm: {
        dawn: { accent: '#4338ca', hover: '#3730a3', soft: '#eef2ff', border: '#c7d2fe', text: '#3730a3', darkText: '#a5b4fc', grad: 'linear-gradient(135deg, #1e1b4b, #4338ca, #6366f1)' },
        day: { accent: '#4f46e5', hover: '#4338ca', soft: '#eef2ff', border: '#c7d2fe', text: '#4338ca', darkText: '#a5b4fc', grad: 'linear-gradient(135deg, #312e81, #4f46e5, #818cf8)' },
        dusk: { accent: '#4f46e5', hover: '#4338ca', soft: '#eef2ff', border: '#c7d2fe', text: '#4338ca', darkText: '#a5b4fc', grad: 'linear-gradient(135deg, #1e1b4b, #4f46e5, #818cf8)' },
        night: { accent: '#4338ca', hover: '#3730a3', soft: '#eef2ff', border: '#c7d2fe', text: '#4338ca', darkText: '#a5b4fc', grad: 'linear-gradient(135deg, #0f172a, #4338ca, #818cf8)' }
      },
      snow: {
        dawn: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #075985, #0284c7, #7dd3fc)' },
        day: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#7dd3fc', grad: 'linear-gradient(135deg, #0369a1, #0ea5e9, #bae6fd)' },
        dusk: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#93c5fd', grad: 'linear-gradient(135deg, #1e3a8a, #0284c7, #7dd3fc)' },
        night: { accent: '#0369a1', hover: '#075985', soft: '#f0f9ff', border: '#bae6fd', text: '#0369a1', darkText: '#bae6fd', grad: 'linear-gradient(135deg, #0f172a, #0284c7, #7dd3fc)' }
      }
    };

    const a = accents[cond][phase];
    const isWarmClearLight = !isDark && cond === 'clear' && (phase === 'day' || phase === 'dusk');
    const loginHeadingColor = isDark ? '#f8fafc' : (isWarmClearLight ? '#7f1d1d' : '#0f172a');
    const loginInkColor = isDark ? '#f1f5f9' : (isWarmClearLight ? '#3b0a07' : '#0f172a');
    const loginSubColor = isDark ? 'rgba(226, 232, 240, 0.90)' : (isWarmClearLight ? '#5c1410' : '#1e293b');
    const loginLinkColor = isDark ? '#e2e8f0' : loginHeadingColor;
    const loginInputInk = isDark ? '#f1f5f9' : (isWarmClearLight ? '#7f1d1d' : '#0f172a');
    const loginInputPlaceholder = isDark ? '#94a3b8' : (isWarmClearLight ? '#8f2c24' : '#475569');

    return {
      isDark,
      bgFilter: bgFilters[cond][phase],
      skyOverlay: skyOverlays[cond][phase],
      baseCanvas: isDark ? '#081020' : (cond === 'clear' ? '#3a0b09' : '#1e293b'),
      // Login glass card: warm translucent glass on sunny autumn clear skies; higher-contrast frosted glass on overcast/misty/rainy light skies
      loginCardBg: isDark ? 'rgba(12, 21, 40, 0.56)' : (isWarmClearLight ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.52)'),
      loginCardBorder: isDark ? 'rgba(255, 255, 255, 0.34)' : '#ffffff',
      loginCardBorderSoft: isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.58)',
      loginCardShadow: isDark ? '0 25px 55px rgba(0, 0, 0, 0.45)' : '0 25px 50px rgba(0, 0, 0, 0.14)',
      loginInputBg: isDark ? 'rgba(15, 26, 48, 0.84)' : 'rgba(255, 255, 255, 0.94)',
      loginInputInk,
      loginInputPlaceholder,
      loginHeadingColor,
      loginInkColor,
      loginSubColor,
      loginLinkColor,
      loginItemBg: isDark ? 'rgba(15, 26, 48, 0.58)' : 'rgba(255, 255, 255, 0.68)',
      // Appwide frosted glass surfaces (balanced opacity so dense SaaS tables, sidebar labels & charts stay crisp over live scenery)
      glassHeaderBg: isDark ? 'rgba(11, 20, 38, 0.74)' : 'rgba(255, 255, 255, 0.76)',
      glassSidebarBg: isDark ? 'rgba(11, 20, 38, 0.72)' : 'rgba(255, 255, 255, 0.76)',
      glassCardBg: isDark ? 'rgba(13, 22, 42, 0.74)' : 'rgba(255, 255, 255, 0.78)',
      glassCardSoftBg: isDark ? 'rgba(20, 33, 58, 0.68)' : 'rgba(255, 255, 255, 0.68)',
      glassModalBg: isDark ? 'rgba(13, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.90)',
      glassBorder: isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.88)',
      glassBorderSoft: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.56)',
      glassShadow: isDark ? '0 18px 42px rgba(0, 0, 0, 0.36)' : '0 16px 38px rgba(15, 23, 42, 0.12)',
      glassInputBg: isDark ? 'rgba(10, 18, 34, 0.76)' : 'rgba(255, 255, 255, 0.88)',
      accent: a.accent,
      accentHover: a.hover,
      accentSoft: a.soft,
      accentBorder: a.border,
      accentText: a.text,
      accentTextDark: a.darkText,
      accentGrad: a.grad
    };
  }

  return {
    WEATHER_CONDITIONS,
    DAY_PHASES,
    mapWmoCodeToCondition,
    describeWmoCode,
    resolveDayPhase,
    inferFallbackWeather,
    normalizeAtmosphereState,
    getAtmospherePalette
  };
});
