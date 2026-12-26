import {type LatLng, type Map} from 'leaflet';
import {CalmSpot, type CalmSpotPlace} from 'leaflet-calm-spot';

declare const map: Map;
declare const place: LatLng;

const title = new CalmSpot('Europe at night', {position: 'bottomright', inks: ['navy', '#fff'], margin: 20}).addTo(map);
title.setContent(document.createElement('h1')).look().remove();
const element: HTMLElement | undefined = title.getElement();

new CalmSpot('Ionian Sea', {near: [37.8, 18.6], reach: 100, className: 'sea'}).addTo(map);
new CalmSpot('Ionian Sea', {near: place, sheet: false, avoid: '.my-legend'}).addTo(map);
title.on('place', event => console.log((event as unknown as CalmSpotPlace).ink, element));

// @ts-expect-error there is no such corner
new CalmSpot('Nowhere', {position: 'outside'});
