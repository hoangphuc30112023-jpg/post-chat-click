import type { LocationTag } from '../types';

export async function getCurrentLocationTag(): Promise<LocationTag> {
  if (!navigator.geolocation) {
    throw new Error('Trình duyệt không hỗ trợ định vị GPS.');
  }

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 30000,
    });
  });

  const lat = Number(pos.coords.latitude.toFixed(5));
  const lng = Number(pos.coords.longitude.toFixed(5));
  let label = `Vị trí hiện tại (${lat}, ${lng})`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=vi`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const addr = data?.address;
      const parts = [
        addr?.road || addr?.suburb || addr?.quarter,
        addr?.city_district || addr?.district || addr?.town,
        addr?.city || addr?.state,
      ].filter(Boolean);
      if (parts.length > 0) {
        label = `${parts.join(', ')} (${lat}, ${lng})`;
      } else if (data?.display_name) {
        label = `${String(data.display_name).split(',').slice(0, 3).join(',')} (${lat}, ${lng})`;
      }
    }
  } catch {
    // Fallback to raw coordinates if offline or Nominatim times out
  }

  return { label, lat, lng };
}
