// Real Google Maps, with Google's place search (Places API New).
import { GOOGLE_MAPS_KEY } from '../config.js';

export const liveSearch = true; // suggestions as you type

let map, h, pins = [], Pin, sessionToken, lastClickable = null;
let near = null, meDot = null; // where you are, once you've shared your location
const COUNTRY_TAP_MAX_ZOOM = 5; // zoomed in further, taps go to Google's shops and sights instead

let loading = null;
function loadGoogle() {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      window.__usTwoMapsReady = resolve;
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}&v=weekly&language=en&loading=async&callback=__usTwoMapsReady`;
      s.async = true;
      s.onerror = () => { loading = null; reject(new Error('Google Maps did not load. Check your internet and the API key.')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** Get place search ready without showing a map (used by the memory form). */
export async function prepare() {
  await loadGoogle();
  await google.maps.importLibrary('places');
}

export async function init(el, handlers) {
  h = handlers;
  await loadGoogle();
  const { Map, OverlayView } = await google.maps.importLibrary('maps');
  await google.maps.importLibrary('places');

  map = new Map(el, {
    center: handlers.start ? { lat: handlers.start.lat, lng: handlers.start.lng } : { lat: 35, lng: 12 },
    zoom: handlers.start?.zoom ?? 2, minZoom: 2,
    disableDefaultUI: true,
    gestureHandling: 'greedy',   // one finger moves the map on phones
    clickableIcons: true,
  });

  // Our own heart/star pins, drawn as HTML on top of the map.
  Pin = class extends OverlayView {
    constructor(lat, lng, html, onClick) {
      super();
      this.pos = new google.maps.LatLng(lat, lng);
      this.div = document.createElement('div');
      this.div.style.cssText = 'position:absolute;cursor:pointer';
      this.div.innerHTML = html;
      this.div.addEventListener('click', e => { e.stopPropagation(); onClick(); });
      OverlayView.preventMapHitsAndGesturesFrom(this.div);
    }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.div); }
    draw() {
      const p = this.getProjection().fromLatLngToDivPixel(this.pos);
      if (p) { this.div.style.left = `${p.x - 13}px`; this.div.style.top = `${p.y - 30}px`; }
    }
    onRemove() { this.div.remove(); }
  };

  map.data.addListener('click', e => h.onCountry(String(e.feature.getId()), e.feature.getProperty('name')));
  map.addListener('zoom_changed', () => {
    if ((map.getZoom() <= COUNTRY_TAP_MAX_ZOOM) !== lastClickable) restyle();
  });

  // Tapping a shop, restaurant or sight on Google's map opens it in our sheet.
  map.addListener('click', async e => {
    if (!e.placeId) return;
    e.stop();
    try {
      const place = new google.maps.places.Place({ id: e.placeId });
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      h.onPoi({
        name: place.displayName, subtitle: place.formattedAddress,
        lat: place.location.lat(), lng: place.location.lng(), google_place_id: e.placeId,
      });
    } catch (err) { console.error(err); }
  });
}

export function setCountries(geo) {
  map.data.addGeoJson(geo);
  restyle();
}

export function restyle() {
  if (!map) return;
  lastClickable = map.getZoom() <= COUNTRY_TAP_MAX_ZOOM;
  map.data.setStyle(f => {
    const s = h.countryStyle(String(f.getId()));
    const tagged = s.fillOpacity > 0;
    return {
      strokeColor: s.color, strokeWeight: tagged ? s.weight : 0, strokeOpacity: tagged ? 0.9 : 0,
      fillColor: s.fill, fillOpacity: s.fillOpacity, clickable: lastClickable,
    };
  });
}

export function setMarkers(list) {
  pins.forEach(p => p.setMap(null));
  pins = list.map(({ lat, lng, html, onClick }) => {
    const p = new Pin(lat, lng, html, onClick);
    p.setMap(map);
    return p;
  });
}

export function flyTo(lat, lng, zoom) {
  map.panTo({ lat, lng });
  map.setZoom(zoom);
}

/** Your location: search prefers places near you and shows how far they are. */
export function setNear(lat, lng) { near = { lat, lng }; }

/** A blue dot where you are. */
export function showMe(lat, lng) {
  if (!map) return;
  meDot?.setMap(null);
  meDot = new Pin(lat, lng, '<div class="me-dot"></div>', () => {});
  meDot.draw = function () {
    const p = this.getProjection().fromLatLngToDivPixel(this.pos);
    if (p) { this.div.style.left = `${p.x - 9}px`; this.div.style.top = `${p.y - 9}px`; }
  };
  meDot.setMap(map);
}

const km = m => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;

export async function search(text) {
  const { AutocompleteSuggestion, AutocompleteSessionToken } = google.maps.places;
  sessionToken ||= new AutocompleteSessionToken();
  const request = { input: text, sessionToken, language: 'en' };
  // Zoomed in: prefer what's on screen. Zoomed out: prefer what's near you (if we know).
  if (map && map.getZoom() >= 8) request.locationBias = map.getBounds();
  else if (near) request.locationBias = { center: near, radius: 50000 };
  if (near) request.origin = near; // lets Google tell us the distance
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
  return suggestions.filter(s => s.placePrediction).slice(0, 6).map(({ placePrediction: p }) => ({
    title: p.mainText?.text || p.text.text,
    sub: [p.distanceMeters != null ? km(p.distanceMeters) : '', p.secondaryText?.text || ''].filter(Boolean).join(' · '),
    resolve: async () => {
      const place = p.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'types'] });
      sessionToken = null; // one search session ends when a result is picked
      return {
        isCountry: (place.types || []).includes('country'),
        name: place.displayName, subtitle: place.formattedAddress,
        lat: place.location.lat(), lng: place.location.lng(), google_place_id: place.id,
      };
    },
  }));
}

export function destroy() {
  pins.forEach(p => p.setMap(null));
  pins = [];
  meDot?.setMap(null);
  meDot = null;
  map = null;
}
