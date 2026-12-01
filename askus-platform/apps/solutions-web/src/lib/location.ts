import type { Fix } from '../api/attendance';

/** One location reading from the browser, with an error message a person can act on. */
export function getFix(timeoutMs = 15000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser cannot share location.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      (err) => reject(new Error(
        err.code === err.PERMISSION_DENIED
          ? 'Location is blocked. Allow location for this site in your browser settings (the padlock next to the address), then try again.'
          : err.code === err.TIMEOUT
            ? 'Could not get your location in time. Check that location is turned on and try again.'
            : 'Your device could not find its location. Turn on location for this browser in your device settings (on a Mac: System Settings > Privacy & Security > Location Services), keep Wi-Fi on, then quit and reopen the browser.',
      )),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10000 },
    );
  });
}

/** Sent by the attendance screen after check-in, check-out or accepting the notice, so tracking reacts at once. */
export const ATTENDANCE_CHANGED = 'askus:attendance-changed';
