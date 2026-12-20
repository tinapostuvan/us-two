// Fallback map (no Google key yet): Esri tiles + OpenStreetMap search.
// Each engine offers: init, setCountries, restyle, setMarkers, flyTo, search, setNear, showMe, destroy.

export const liveSearch = false; // OpenStreetMap search must not run on every keystroke

let map, countryLayer, markerLayer, h, near = null, meDot = null;

export async function prepare() {} // search needs nothing extra

export async function init(el, handlers) {
  h = handlers;
  const start = handlers.start;
  map = L.map(el, { zoomControl: false, worldCopyJump: true, minZoom: 2 })
    .setView(start ? [start.lat, start.lng] : [35, 12], start?.zoom ?? 2);
  const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
  L.tileLayer(esri + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors', maxZoom: 16,
  }).addTo(map);
  map.createPane('labels');
  map.getPane('labels').style.zIndex = 450;
  map.getPane('labels').style.pointerEvents = 'none';
  L.tileLayer(esri + 'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { pane: 'labels', maxZoom: 16 }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
}

// Stop countries that cross the date line (Russia, Fiji) from drawing lines across the map.
const fixRing = ring => ring.some((p, i) => i && Math.abs(p[0] - ring[i - 1][0]) > 180)
  ? ring.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : ring;

const leafletStyle = code => {
  const s = h.countryStyle(code);
  return { color: s.color, weight: s.weight, opacity: s.strokeOpacity, dashArray: s.dashed ? '4 3' : null, fillColor: s.fill, fillOpacity: s.fillOpacity };
};

export function setCountries(geo) {
  const fixed = {
    ...geo,
    features: geo.features.map(f => {
      const g = f.geometry;
      if (!g) return f;
      const coordinates = g.type === 'Polygon' ? g.coordinates.map(fixRing) : g.coordinates.map(p => p.map(fixRing));
      return { ...f, geometry: { ...g, coordinates } };
    }),
  };
  countryLayer = L.geoJSON(fixed, {
    style: f => leafletStyle(String(f.id)),
    onEachFeature: (f, layer) => layer.on('click', () => h.onCountry(String(f.id), f.properties.name)),
  }).addTo(map);
  countryLayer.bringToBack();
}

export function restyle() {
  countryLayer?.setStyle(f => leafletStyle(String(f.id)));
}

export function setMarkers(list) {
  markerLayer.clearLayers();
  list.forEach(({ lat, lng, html, onClick }) => {
    L.marker([lat, lng], {
      icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 26], html }),
    }).on('click', onClick).addTo(markerLayer);
  });
}

export const flyTo = (lat, lng, zoom) => map.flyTo([lat, lng], zoom);

export function setNear(lat, lng) { near = { lat, lng }; }

export function showMe(lat, lng) {
  meDot?.remove();
  meDot = L.marker([lat, lng], {
    icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="me-dot"></div>' }),
    interactive: false,
  }).addTo(map);
}

export async function search(text) {
  // Prefer results around you (about 50 km each way), without hiding the rest of the world.
  const box = near ? `&viewbox=${near.lng - 0.7},${near.lat + 0.45},${near.lng + 0.7},${near.lat - 0.45}` : '';
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en${box}&q=${encodeURIComponent(text)}`;
  const results = await fetch(url).then(r => r.json());
  return results.map(r => ({
    title: r.name || r.display_name.split(',')[0],
    sub: r.display_name,
    resolve: async () => ({
      isCountry: r.addresstype === 'country' || r.type === 'country',
      name: r.name || r.display_name.split(',')[0],
      subtitle: r.display_name,
      lat: Number(r.lat), lng: Number(r.lon),
    }),
  }));
}

export function destroy() {
  map?.remove();
  map = countryLayer = markerLayer = meDot = null;
}
