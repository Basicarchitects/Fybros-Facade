/**
 * Chennai sun + climate (typical year, indicative).
 * Frame: +x = north, +z = east, +y = up (config.north = [1, 0]).
 */
export const SITE = { lat: 13.08, lon: 80.27, tzMeridian: 82.5, name: 'Chennai' };
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** per month: clearness (beam scale), Tmax, Tmin (°C), RH morning, RH afternoon (%) */
const CLIM: [number, number, number, number, number][] = [
  [0.68, 29.3, 20.4, 85, 60], [0.80, 31.0, 21.5, 85, 55], [0.80, 33.0, 23.4, 83, 58], [0.78, 35.1, 26.0, 80, 62],
  [0.72, 37.8, 27.8, 72, 52], [0.60, 37.0, 27.4, 66, 48], [0.57, 35.3, 26.2, 70, 52], [0.59, 34.7, 25.8, 75, 55],
  [0.62, 34.0, 25.4, 80, 60], [0.52, 31.8, 24.4, 85, 68], [0.45, 29.4, 22.6, 87, 72], [0.50, 28.6, 21.2, 86, 68]];
const D2R = Math.PI / 180;

export interface Sun { alt: number; az: number; dir: [number, number, number] }

/** month 0-11, day 1-31, hour = IST clock (decimal) */
export function sunAt(month: number, day: number, hour: number): Sun {
  const n = DAYS.slice(0, month).reduce((a, b) => a + b, 0) + day;
  const B = 2 * Math.PI * (n - 81) / 364;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const dec = 23.45 * Math.sin(2 * Math.PI * (284 + n) / 365) * D2R;
  const st = hour + (4 * (SITE.lon - SITE.tzMeridian) + eot) / 60;
  const w = 15 * (st - 12) * D2R, p = SITE.lat * D2R;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(w));
  const az = Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) + Math.PI;
  return { alt, az, dir: [Math.cos(alt) * Math.cos(az), Math.sin(alt), Math.cos(alt) * Math.sin(az)] };
}

function diurnal(hour: number) {
  if (hour < 6 || hour > 21) return 0;
  return hour <= 15 ? Math.sin(Math.PI / 2 * (hour - 6) / 9) : (1 + Math.cos(Math.PI * (hour - 15) / 9)) / 2;
}
export const airTemp = (m: number, h: number) => CLIM[m][2] + (CLIM[m][1] - CLIM[m][2]) * diurnal(h);
export const humidity = (m: number, h: number) => CLIM[m][3] - (CLIM[m][3] - CLIM[m][4]) * diurnal(h);
/** heat index (Rothfusz), °C */
export function feelsLike(m: number, h: number) {
  const T = airTemp(m, h), R = humidity(m, h), F = T * 9 / 5 + 32;
  if (F < 80) return T;
  const hi = -42.379 + 2.04901523 * F + 10.14333127 * R - 0.22475541 * F * R - 0.00683783 * F * F - 0.05481717 * R * R
    + 0.00122874 * F * F * R + 0.00085282 * F * R * R - 0.00000199 * F * F * R * R;
  return (hi - 32) * 5 / 9;
}
/** direct normal irradiance W/m² (simple clear-sky × monthly clearness) */
export function dni(m: number, s: Sun) {
  const sy = Math.sin(s.alt);
  return sy <= 0.02 ? 0 : 1080 * Math.exp(-0.19 / sy) * CLIM[m][0];
}
