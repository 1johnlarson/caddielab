import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
(globalThis as unknown as { L: typeof L }).L = L;
export default L;
