export interface Coordinates {
  lat: number;
  lng: number;
}

export const CITY_CENTROIDS: Record<string, Coordinates> = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
};

const DEFAULT_ADDRESSES: Record<string, string> = {
  Bengaluru: "14, Indiranagar 100 Feet Rd, Bengaluru",
  Mumbai: "22, Bandra West, Linking Rd, Mumbai",
  Delhi: "9, Connaught Place, Block B, New Delhi",
  Hyderabad: "45, Banjara Hills Rd No 12, Hyderabad",
  Pune: "18, Koregaon Park, Lane 6, Pune",
  Chennai: "7, T. Nagar, North Usman Rd, Chennai",
};

export function getCityCentroid(city: string): Coordinates {
  const match = Object.entries(CITY_CENTROIDS).find(
    ([name]) => name.toLowerCase() === city.trim().toLowerCase()
  );
  return match ? match[1] : CITY_CENTROIDS.Bengaluru;
}

export function normalizeCity(city: string): string {
  const match = Object.keys(CITY_CENTROIDS).find(
    (name) => name.toLowerCase() === city.trim().toLowerCase()
  );
  return match ?? city.trim();
}

export function getDefaultAddress(city: string): string {
  const normalized = normalizeCity(city);
  return (
    DEFAULT_ADDRESSES[normalized] ??
    `101, Central Avenue, ${normalized || "Bengaluru"}`
  );
}

const EARTH_RADIUS_KM = 6371;

export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Travel time model: 20 km/h average city courier speed + 5 min pickup buffer.
 * Returns at least 5 minutes for same-block orders.
 */
export function estimateTravelMinutes(
  from: Coordinates,
  to: Coordinates
): { distanceKm: number; travelMinutes: number } {
  const distanceKm = Math.round(haversineDistanceKm(from, to) * 100) / 100;
  const rawMinutes = (distanceKm / 20) * 60 + 5;
  const travelMinutes = Math.max(5, Math.min(90, Math.round(rawMinutes)));
  return { distanceKm, travelMinutes };
}

export function estimateEtaMinutes(
  prepMinutes: number,
  from: Coordinates,
  to: Coordinates
): { distanceKm: number; travelMinutes: number; etaMinutes: number } {
  const { distanceKm, travelMinutes } = estimateTravelMinutes(from, to);
  return {
    distanceKm,
    travelMinutes,
    etaMinutes: Math.max(10, Math.round(prepMinutes) + travelMinutes),
  };
}
