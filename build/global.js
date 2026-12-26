// For pages that load Leaflet as a script: adds the class to the global L, and on 1.x a factory as well.
import {CalmSpot} from '../src/CalmSpot.js';

const {L} = window;
L.CalmSpot = CalmSpot;
if (L.version.startsWith('1.')) { L.calmSpot = (content, options) => new CalmSpot(content, options); }
